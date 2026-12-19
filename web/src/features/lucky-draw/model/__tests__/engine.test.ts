import { describe, expect, it } from "vitest";
import {
	BUILTIN_ARTWORK_PACKS,
	DEFAULT_PACK_COVER_IMAGE,
	isVideoUrl,
	resolveCardBundle,
	resolveCardImageUrl,
	resolvePackCoverUrl,
} from "../../lib/card-scenes";
import {
	buildRollSequence,
	buildSinglePackCards,
	clampParticipantCount,
	createDefaultSettings,
	createFlipDeck,
	generatePairingPlan,
	resizeDrawSettings,
	resolveSingleDrawWinner,
	revealFlipSlot,
	sanitizeRigConfig,
} from "../engine";
import { applyUrlPreset, buildPresetShareUrl, resolveShortCodeFromLocation } from "../storage";

/** 线性同余伪随机源，用于可重复测试。 */
function createSeededRng(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (1664525 * state + 1013904223) >>> 0;
		return state / 0x100000000;
	};
}

describe("lucky-draw engine", () => {
	it("resizeDrawSettings 支持 2..24 人动态扩缩容并保留既有名字与有效暗箱引用", () => {
		const initial = createDefaultSettings(8);
		initial.participants[0].name = "张三";
		initial.participants[1].name = "李四";
		initial.rig.enabled = true;
		initial.rig.singleTargetId = "p-8";

		// 扩容至 12 人：前两位姓名保留，签文同步扩展至 12 条
		const grown = resizeDrawSettings(initial, 12);
		expect(grown.participants).toHaveLength(12);
		expect(grown.lots).toHaveLength(12);
		expect(grown.participants[0].name).toBe("张三");
		expect(grown.participants[1].name).toBe("李四");
		expect(grown.rig.singleTargetId).toBe("p-8");

		// 缩容至 4 人：越界的 p-8 自动安全回落至合法成员 ID
		const shrunk = resizeDrawSettings(grown, 4);
		expect(shrunk.participants).toHaveLength(4);
		expect(shrunk.lots).toHaveLength(4);
		expect(shrunk.participants[0].name).toBe("张三");
		expect(shrunk.rig.singleTargetId).toBe("p-1");

		// 上下限钳制
		expect(clampParticipantCount(1)).toBe(2);
		expect(clampParticipantCount(100)).toBe(24);
	});

	it("single mode: 暗箱开启且触发条件满足时必中目标成员", () => {
		const settings = createDefaultSettings(10);
		const ids = settings.participants.map((p) => p.id);
		const rng = createSeededRng(42);

		const rigAlways = {
			...settings.rig,
			enabled: true,
			singleTargetId: "p-9",
			singleTrigger: "always" as const,
		};
		for (let round = 1; round <= 20; round++) {
			expect(resolveSingleDrawWinner(ids, round, rigAlways, rng)).toBe("p-9");
		}

		// 指定仅在第 2 轮触发
		const rigRound2 = {
			...rigAlways,
			singleTrigger: "round" as const,
			singleTriggerRound: 2,
		};
		expect(resolveSingleDrawWinner(ids, 2, rigRound2, rng)).toBe("p-9");

		// 目标已不在候选池时安全回退到剩余候选人
		const withoutTarget = ids.filter((id) => id !== "p-9");
		const fallbackWinner = resolveSingleDrawWinner(withoutTarget, 1, rigAlways, rng);
		expect(withoutTarget).toContain(fallbackWinner);
	});

	it("single mode: buildRollSequence 对不同人数均精确落点且无跳格", () => {
		for (const count of [2, 5, 8, 16]) {
			const ids = Array.from({ length: count }, (_, i) => `p-${i + 1}`);
			for (let start = 0; start < count; start++) {
				const targetIdx = (start + 1) % count;
				const seq = buildRollSequence(ids, ids[targetIdx], start, 20);
				expect(seq.length).toBeGreaterThanOrEqual(Math.max(20, count * 2));
				expect(seq[seq.length - 1]).toBe(targetIdx);
				for (let i = 1; i < seq.length; i++) {
					expect(seq[i]).toBe((seq[i - 1] + 1) % count);
				}
			}
		}
	});

	it("pairing mode: 在 2..24 任意人数下指定 A 必抽到 B 且全员无自环双射", () => {
		const rng = createSeededRng(2026);

		for (const count of [2, 3, 5, 8, 12, 20, 24]) {
			const settings = createDefaultSettings(count);
			const ids = settings.participants.map((p) => p.id);
			const fromId = ids[0];
			const toId = ids[count - 1];
			const rig = {
				...settings.rig,
				enabled: true,
				pairFromId: fromId,
				pairToId: toId,
			};

			for (let trial = 0; trial < 30; trial++) {
				const plan = generatePairingPlan(ids, rig, {}, rng);
				expect(Object.keys(plan)).toHaveLength(count);
				expect(plan[fromId]).toBe(toId);
				expect(new Set(Object.values(plan)).size).toBe(count);
				for (const id of ids) {
					expect(plan[id]).not.toBe(id);
				}
			}
		}
	});

	it("pairing mode: 保留中途已揭晓记录后仍能合法完成剩余配对", () => {
		const settings = createDefaultSettings(8);
		const ids = settings.participants.map((p) => p.id);
		const rig = {
			...settings.rig,
			enabled: true,
			pairFromId: "p-6",
			pairToId: "p-2",
		};
		const locked = { "p-1": "p-4", "p-2": "p-8" };
		const plan = generatePairingPlan(ids, rig, locked, createSeededRng(99));

		expect(plan["p-1"]).toBe("p-4");
		expect(plan["p-2"]).toBe("p-8");
		expect(plan["p-6"]).toBe("p-2");
		expect(new Set(Object.values(plan)).size).toBe(8);
		for (const id of ids) {
			expect(plan[id]).not.toBe(id);
		}
	});

	it("flip mode: 任意人数下指定人必中目标签且签池严格 1:1 守恒", () => {
		const rng = createSeededRng(777);

		for (const count of [4, 8, 12]) {
			const settings = createDefaultSettings(count);
			const ids = settings.participants.map((p) => p.id);
			const lotIds = settings.lots.map((l) => l.id).sort();
			const rig = {
				...settings.rig,
				enabled: true,
				flipPersonId: ids[Math.floor(count / 2)],
				flipLotId: "lot-1",
			};

			for (let trial = 0; trial < 30; trial++) {
				let deck = createFlipDeck(settings.lots, rng);
				const order = [...ids].sort(() => rng() - 0.5);
				for (const personId of order) {
					const unrevealed = deck
						.filter((slot) => slot.revealedById === null)
						.map((slot) => slot.slotIndex);
					const pick = unrevealed[Math.floor(rng() * unrevealed.length)];
					deck = revealFlipSlot(deck, pick, personId, rig, rng);
				}

				const targetSlot = deck.find((slot) => slot.revealedById === rig.flipPersonId);
				expect(targetSlot?.lotId).toBe("lot-1");
				expect(deck.map((slot) => slot.lotId).sort()).toEqual(lotIds);
				expect(new Set(deck.map((slot) => slot.revealedById)).size).toBe(count);
			}
		}
	});

	it("sanitizeRigConfig 自动修正互抽同人或越界 ID", () => {
		const settings = createDefaultSettings(6);
		const sanitized = sanitizeRigConfig(
			{
				enabled: true,
				singleTargetId: "invalid",
				pairFromId: "p-2",
				pairToId: "p-2",
				singleTriggerRound: 99,
			},
			settings.participants,
			settings.lots,
		);
		expect(sanitized.singleTargetId).toBe("p-1");
		expect(sanitized.pairFromId).toBe("p-2");
		expect(sanitized.pairToId).not.toBe("p-2");
		expect(sanitized.singleTriggerRound).toBe(6);
	});

	it("applyUrlPreset 与 buildPresetShareUrl 支持动态人数并互逆还原", () => {
		const base = createDefaultSettings(8);
		const { settings, applied } = applyUrlPreset(
			base,
			"?mode=pairing&names=小明,小红,小刚,小美,阿强,阿珍&from=阿强&to=小红",
		);
		expect(applied).toBe(true);
		expect(settings.mode).toBe("pairing");
		expect(settings.participants).toHaveLength(6);
		expect(settings.lots).toHaveLength(6);
		expect(settings.participants[4].name).toBe("阿强");
		expect(settings.rig.enabled).toBe(true);
		expect(settings.rig.pairFromId).toBe("p-5");
		expect(settings.rig.pairToId).toBe("p-2");

		const shareUrl = buildPresetShareUrl("https://blog.example.com", settings);
		const parsedUrl = new URL(shareUrl);
		const roundTrip = applyUrlPreset(createDefaultSettings(8), parsedUrl.search);
		expect(roundTrip.settings.participants).toHaveLength(6);
		expect(roundTrip.settings.mode).toBe("pairing");
		expect(roundTrip.settings.rig.enabled).toBe(true);
		expect(roundTrip.settings.rig.pairFromId).toBe("p-5");
		expect(roundTrip.settings.rig.pairToId).toBe("p-2");
	});

	it("buildSinglePackCards 生成不含胜出者的陪跑卡并将胜出者压轴放于最后", () => {
		const settings = createDefaultSettings(8);
		const rng = createSeededRng(123);
		const cards = buildSinglePackCards(settings.participants, "p-6", 4, rng);

		expect(cards).toHaveLength(4);
		expect(cards[cards.length - 1].id).toBe("p-6");
		const decoys = cards.slice(0, -1).map((c) => c.id);
		expect(decoys).not.toContain("p-6");
		expect(new Set(decoys).size).toBe(3);
	});

	it("卡面图片解析严格遵循：成员专属图 > 后台自定义图池 > 内置图包", () => {
		const defaults = createDefaultSettings(8);
		expect(resolvePackCoverUrl(defaults)).toBe(DEFAULT_PACK_COVER_IMAGE);
		expect(resolvePackCoverUrl({ packCoverUrl: "https://cdn.example.com/cover.webp" })).toBe(
			"https://cdn.example.com/cover.webp",
		);

		// 默认内置大模型 AI 娘
		expect(resolveCardImageUrl(0, defaults)).toBe(BUILTIN_ARTWORK_PACKS["ai-girls"][0].url);
		// 切换内置图包
		expect(resolveCardImageUrl(0, { artworkPack: "cyber-world", customArtworks: [] })).toBe(
			BUILTIN_ARTWORK_PACKS["cyber-world"][0].url,
		);
		// 上传自定义图池后优先轮播自定义图池
		expect(
			resolveCardImageUrl(1, {
				artworkPack: "ai-girls",
				customArtworks: ["/uploads/a.png", "/uploads/b.png"],
			}),
		).toBe("/uploads/b.png");
		// 单人专属卡面优先级最高
		expect(
			resolveCardImageUrl(
				1,
				{
					artworkPack: "ai-girls",
					customArtworks: ["/uploads/a.png"],
				},
				"/uploads/member-special.png",
			),
		).toBe("/uploads/member-special.png");

		// 内置大模型 AI 娘应包含真分层贴图与角色收藏档案，且正确识别视频素材
		const bundle = resolveCardBundle(0, defaults);
		expect(bundle.zonesUrl).toContain(".zones.png");
		expect(bundle.distantUrl).toContain(".distant.webp");
		expect(bundle.personaLabel).toBe("DeepSeek 娘");
		expect(bundle.lore).toBeTruthy();
		expect(isVideoUrl("/uploads/live-card.mp4")).toBe(true);
		expect(isVideoUrl("/uploads/live-card.webm?v=1")).toBe(true);
		expect(isVideoUrl("/assets/lucky-draw/ai-deepseek.webp")).toBe(false);

		// 离线不透明 URL 预设支持 flow=manual 与 singleTrigger=round，不在链接中暴露 rig/target 明文
		const manualPreset = applyUrlPreset(
			defaults,
			"?style=pack&flow=manual&names=董俊智,沈小龙,施欣,王金霞,唐家兴,谢丽薇,赵家豪&target=1&trigger=round&round=1&repeat=0",
		);
		expect(manualPreset.applied).toBe(true);
		expect(manualPreset.settings.drawFlow).toBe("manual");
		expect(manualPreset.settings.allowRepeatSingle).toBe(false);
		expect(manualPreset.settings.rig.singleTrigger).toBe("round");
		expect(manualPreset.settings.rig.singleTriggerRound).toBe(1);
		const shareManual = buildPresetShareUrl("https://blog.example.com", manualPreset.settings);
		expect(shareManual).not.toContain("rig=");
		expect(shareManual).not.toContain("target=");
		const restoredManual = applyUrlPreset(defaults, new URL(shareManual).search);
		expect(restoredManual.applied).toBe(true);
		expect(restoredManual.settings.drawFlow).toBe("manual");
		expect(restoredManual.settings.allowRepeatSingle).toBe(false);
		expect(restoredManual.settings.rig.singleTrigger).toBe("round");
		expect(restoredManual.settings.rig.singleTriggerRound).toBe(1);
		expect(restoredManual.settings.participants[0].name).toBe("董俊智");

		// 短链码解析支持 /draw/{code} 与 ?s={code}
		expect(resolveShortCodeFromLocation("/draw/K8m2x9", "")).toBe("k8m2x9");
		expect(resolveShortCodeFromLocation("/draw", "?s=aB92kQ")).toBe("ab92kq");
		expect(resolveShortCodeFromLocation("/draw", "", "z7x4m2")).toBe("z7x4m2");
		expect(resolveShortCodeFromLocation("/draw", "?mode=single")).toBeNull();
	});
});
