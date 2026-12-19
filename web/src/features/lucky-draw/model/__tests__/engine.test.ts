import { describe, expect, it } from "vitest";
import {
	buildRollSequence,
	createDefaultSettings,
	createFlipDeck,
	generatePairingPlan,
	resolveSingleDrawWinner,
	revealFlipSlot,
	sanitizeRigConfig,
} from "../engine";
import { applyUrlPreset, buildPresetShareUrl } from "../storage";

/** 线性同余伪随机源，用于可重复测试。 */
function createSeededRng(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (1664525 * state + 1013904223) >>> 0;
		return state / 0x100000000;
	};
}

describe("lucky-draw engine", () => {
	it("single mode: 暗箱开启且触发条件满足时必中目标成员", () => {
		const settings = createDefaultSettings();
		const ids = settings.participants.map((p) => p.id);
		const rng = createSeededRng(42);

		const rigAlways = {
			...settings.rig,
			enabled: true,
			singleTargetId: "p-5",
			singleTrigger: "always" as const,
		};
		for (let round = 1; round <= 20; round++) {
			expect(resolveSingleDrawWinner(ids, round, rigAlways, rng)).toBe("p-5");
		}

		// 指定仅在第 2 轮触发
		const rigRound2 = {
			...rigAlways,
			singleTrigger: "round" as const,
			singleTriggerRound: 2,
		};
		expect(resolveSingleDrawWinner(ids, 2, rigRound2, rng)).toBe("p-5");

		// 目标已不在候选池时安全回退到剩余候选人
		const withoutTarget = ids.filter((id) => id !== "p-5");
		const fallbackWinner = resolveSingleDrawWinner(withoutTarget, 1, rigAlways, rng);
		expect(withoutTarget).toContain(fallbackWinner);
	});

	it("single mode: buildRollSequence 最后一步精确落点在目标成员", () => {
		const ids = ["p-1", "p-2", "p-3", "p-4", "p-5", "p-6", "p-7", "p-8"];
		for (let start = 0; start < ids.length; start++) {
			for (let targetIdx = 0; targetIdx < ids.length; targetIdx++) {
				const seq = buildRollSequence(ids, ids[targetIdx], start, 24);
				expect(seq.length).toBeGreaterThanOrEqual(24);
				expect(seq[seq.length - 1]).toBe(targetIdx);
				// 相邻每步都严格按顺时针递进 1 格，避免跳格穿帮
				for (let i = 1; i < seq.length; i++) {
					expect(seq[i]).toBe((seq[i - 1] + 1) % ids.length);
				}
			}
		}
	});

	it("pairing mode: 指定 A 必抽到 B 且其余 7 人始终构成合法无自环双射", () => {
		const settings = createDefaultSettings();
		const ids = settings.participants.map((p) => p.id);
		const rig = {
			...settings.rig,
			enabled: true,
			pairFromId: "p-3",
			pairToId: "p-7",
		};
		const rng = createSeededRng(2026);

		for (let trial = 0; trial < 200; trial++) {
			const plan = generatePairingPlan(ids, rig, {}, rng);
			expect(Object.keys(plan)).toHaveLength(8);
			expect(plan["p-3"]).toBe("p-7");

			const values = Object.values(plan);
			expect(new Set(values).size).toBe(8);
			for (const id of ids) {
				expect(plan[id]).not.toBe(id);
			}
		}
	});

	it("pairing mode: 保留中途已揭晓记录后仍能合法完成剩余配对", () => {
		const settings = createDefaultSettings();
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

	it("flip mode: 无论翻牌顺序和点击位置如何，指定人必中目标签且签池严格 1:1 守恒", () => {
		const settings = createDefaultSettings();
		const ids = settings.participants.map((p) => p.id);
		const lotIds = settings.lots.map((l) => l.id).sort();
		const rig = {
			...settings.rig,
			enabled: true,
			flipPersonId: "p-4",
			flipLotId: "lot-1",
		};
		const rng = createSeededRng(777);

		for (let trial = 0; trial < 100; trial++) {
			let deck = createFlipDeck(settings.lots, rng);
			// 每次用不同的人员顺序与任意点击卡槽
			const order = [...ids].sort(() => rng() - 0.5);
			for (const personId of order) {
				const unrevealed = deck
					.filter((slot) => slot.revealedById === null)
					.map((slot) => slot.slotIndex);
				const pick = unrevealed[Math.floor(rng() * unrevealed.length)];
				deck = revealFlipSlot(deck, pick, personId, rig, rng);
			}

			const targetSlot = deck.find((slot) => slot.revealedById === "p-4");
			expect(targetSlot?.lotId).toBe("lot-1");
			// 8 张签文全量守恒，无重复无丢失
			expect(deck.map((slot) => slot.lotId).sort()).toEqual(lotIds);
			expect(new Set(deck.map((slot) => slot.revealedById)).size).toBe(8);
		}
	});

	it("sanitizeRigConfig 自动修正互抽同人或越界 ID", () => {
		const settings = createDefaultSettings();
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
		expect(sanitized.singleTriggerRound).toBe(8);
	});

	it("applyUrlPreset 与 buildPresetShareUrl 互逆并支持按名字/序号解析", () => {
		const base = createDefaultSettings();
		const { settings, applied } = applyUrlPreset(
			base,
			"?mode=pairing&names=小明,小红,小刚,小美,阿强,阿珍,大伟,小芳&from=阿强&to=小红",
		);
		expect(applied).toBe(true);
		expect(settings.mode).toBe("pairing");
		expect(settings.participants[4].name).toBe("阿强");
		expect(settings.participants[1].name).toBe("小红");
		expect(settings.rig.enabled).toBe(true);
		expect(settings.rig.pairFromId).toBe("p-5");
		expect(settings.rig.pairToId).toBe("p-2");

		const shareUrl = buildPresetShareUrl("https://blog.example.com", settings);
		const parsedUrl = new URL(shareUrl);
		const roundTrip = applyUrlPreset(createDefaultSettings(), parsedUrl.search);
		expect(roundTrip.settings.mode).toBe("pairing");
		expect(roundTrip.settings.rig.enabled).toBe(true);
		expect(roundTrip.settings.rig.pairFromId).toBe("p-5");
		expect(roundTrip.settings.rig.pairToId).toBe("p-2");
	});
});
