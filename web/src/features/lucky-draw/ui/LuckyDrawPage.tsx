import { Button, iconProps, Segmented } from "@violet/ui";
import { RotateCcw, Users, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	createDefaultSettings,
	createFlipDeck,
	generatePairingPlan,
	revealFlipSlot,
	sanitizeRigConfig,
} from "../model/engine";
import {
	applyUrlPreset,
	loadDrawSettings,
	saveDrawSettings,
	subscribeDrawSettings,
} from "../model/storage";
import type {
	DrawLot,
	DrawMode,
	DrawSettings,
	DrawStyle,
	FlipSlot,
	PairingRevealRecord,
	Participant,
	SingleDrawRecord,
} from "../model/types";
import { FlipDrawStage } from "./FlipDrawStage";
import { PackDrawStage } from "./PackDrawStage";
import { PairingDrawStage } from "./PairingDrawStage";
import { RosterDialog } from "./RosterDialog";
import { SecretConsoleSheet } from "./SecretConsoleSheet";
import { SingleDrawStage } from "./SingleDrawStage";

/** 连点主标题触发隐蔽后台的次数与时间窗口。 */
const SECRET_TAP_COUNT = 5;
const SECRET_TAP_WINDOW_MS = 2200;

const STYLE_SEGMENTS: { value: DrawStyle; label: string }[] = [
	{ value: "minimal", label: "极简" },
	{ value: "pack", label: "拆卡包" },
];

function getModeSubtitle(mode: DrawMode, count: number): string {
	if (mode === "single") return `${count} 人随机抽选`;
	if (mode === "pairing") return `${count} 人互抽配对`;
	return `${count} 张签轮流翻牌`;
}

/**
 * 独立纯净的抽签页面（无博客导航栏、页脚与站点装饰）。
 *
 * 规则可在博客后台「互动 -> 抽签」（/admin/draw）配置并实时同步，也可连点标题 5 次或按 Shift+Alt+D 现场微调。
 */
export function LuckyDrawPage() {
	const [settings, setSettings] = useState<DrawSettings>(() => createDefaultSettings());
	const [hydrated, setHydrated] = useState(false);

	const [singleHistory, setSingleHistory] = useState<SingleDrawRecord[]>([]);
	const [pairingRevealed, setPairingRevealed] = useState<PairingRevealRecord[]>([]);
	const [pairingPlan, setPairingPlan] = useState<Record<string, string>>(() => {
		const initial = createDefaultSettings();
		return generatePairingPlan(
			initial.participants.map((p) => p.id),
			initial.rig,
		);
	});
	const [flipDeck, setFlipDeck] = useState<FlipSlot[]>(() =>
		createFlipDeck(createDefaultSettings().lots),
	);

	const [rosterOpen, setRosterOpen] = useState(false);
	const [consoleOpen, setConsoleOpen] = useState(false);
	const [soundEnabled, setSoundEnabled] = useState(true);
	const bgmAudioRef = useRef<HTMLAudioElement>(null);
	const bgmUnlockedRef = useRef(false);
	const tapTimestampsRef = useRef<number[]>([]);
	const pairingRevealedRef = useRef<PairingRevealRecord[]>([]);
	pairingRevealedRef.current = pairingRevealed;

	const resetAllStages = useCallback((nextSettings: DrawSettings) => {
		setSingleHistory([]);
		setPairingRevealed([]);
		setPairingPlan(
			generatePairingPlan(
				nextSettings.participants.map((p) => p.id),
				nextSettings.rig,
			),
		);
		setFlipDeck(createFlipDeck(nextSettings.lots));
	}, []);

	// 客户端挂载后读取 localStorage 并静默消费 URL 预设，随即洗白地址栏
	useEffect(() => {
		const stored = loadDrawSettings();
		const { settings: merged, applied } = applyUrlPreset(stored, window.location.search);
		if (applied) {
			saveDrawSettings(merged);
			window.history.replaceState(null, "", window.location.pathname);
		}
		setSettings(merged);
		setPairingPlan(
			generatePairingPlan(
				merged.participants.map((p) => p.id),
				merged.rig,
			),
		);
		setFlipDeck(createFlipDeck(merged.lots));
		setHydrated(true);
	}, []);

	// 实时监听来自 /admin/draw 后台的配置变更，无需刷新页面即可静默生效
	useEffect(() => {
		return subscribeDrawSettings((incoming) => {
			setSettings((prev) => {
				const structureChanged =
					prev.mode !== incoming.mode ||
					prev.participants.length !== incoming.participants.length ||
					prev.lots.length !== incoming.lots.length;
				if (structureChanged) {
					resetAllStages(incoming);
				} else {
					const locked: Record<string, string> = {};
					for (const item of pairingRevealedRef.current) {
						locked[item.fromId] = item.toId;
					}
					setPairingPlan(
						generatePairingPlan(
							incoming.participants.map((p) => p.id),
							incoming.rig,
							locked,
						),
					);
				}
				return incoming;
			});
		});
	}, [resetAllStages]);

	// 桌面端隐蔽快捷键 Shift + Alt + D 打开/关闭现场微调面板
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.shiftKey && event.altKey && event.code === "KeyD") {
				event.preventDefault();
				setConsoleOpen((prev) => !prev);
			}
		};
		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, []);

	const handleUpdateSettings = useCallback(
		(next: DrawSettings, resetRound = false) => {
			setSettings(next);
			if (hydrated) {
				saveDrawSettings(next);
			}
			if (resetRound) {
				resetAllStages(next);
				return;
			}
			const locked: Record<string, string> = {};
			for (const item of pairingRevealedRef.current) {
				locked[item.fromId] = item.toId;
			}
			setPairingPlan(
				generatePairingPlan(
					next.participants.map((p) => p.id),
					next.rig,
					locked,
				),
			);
		},
		[hydrated, resetAllStages],
	);

	const handleSaveRoster = (participants: Participant[], lots: DrawLot[]) => {
		const next: DrawSettings = {
			...settings,
			participants,
			lots,
			rig: sanitizeRigConfig(settings.rig, participants, lots),
		};
		handleUpdateSettings(next, true);
	};

	const handleSecretTitleTap = () => {
		const now = Date.now();
		const recent = tapTimestampsRef.current.filter((t) => now - t <= SECRET_TAP_WINDOW_MS);
		recent.push(now);
		if (recent.length >= SECRET_TAP_COUNT) {
			tapTimestampsRef.current = [];
			setConsoleOpen(true);
			return;
		}
		tapTimestampsRef.current = recent;
	};

	const participantMap = useMemo(
		() => new Map(settings.participants.map((p) => [p.id, p])),
		[settings.participants],
	);

	const handleRecordSingleWinner = (record: SingleDrawRecord) => {
		setSingleHistory((prev) => [...prev, record]);
	};

	const handleRevealPairing = (fromId: string, toId: string) => {
		const fromName = participantMap.get(fromId)?.name ?? fromId;
		const toName = participantMap.get(toId)?.name ?? toId;
		setPairingRevealed((prev) => [
			...prev,
			{
				order: prev.length + 1,
				fromId,
				fromName,
				toId,
				toName,
			},
		]);
	};

	const handleFlipCard = (slotIndex: number, personId: string) => {
		setFlipDeck((prev) => revealFlipSlot(prev, slotIndex, personId, settings.rig));
	};

	// 根据静音开关与后台 BGM 配置联动背景音乐启停（严格在用户首次交互后播放）
	useEffect(() => {
		const audio = bgmAudioRef.current;
		if (!audio) return;
		audio.volume = 0.36;
		if (!soundEnabled || !settings.bgmUrl || settings.style !== "pack") {
			audio.pause();
			return;
		}
		if (bgmUnlockedRef.current) {
			audio.play().catch(() => {});
		}
	}, [settings.bgmUrl, settings.style, soundEnabled]);

	const handleUserAudioGesture = useCallback(() => {
		bgmUnlockedRef.current = true;
		const audio = bgmAudioRef.current;
		if (audio && soundEnabled && settings.bgmUrl && settings.style === "pack") {
			audio.volume = 0.36;
			audio.play().catch(() => {});
		}
	}, [settings.bgmUrl, settings.style, soundEnabled]);

	const handleResetCurrentStage = () => {
		if (settings.mode === "single") {
			setSingleHistory([]);
		} else if (settings.mode === "pairing") {
			setPairingRevealed([]);
			setPairingPlan(
				generatePairingPlan(
					settings.participants.map((p) => p.id),
					settings.rig,
				),
			);
		} else {
			setFlipDeck(createFlipDeck(settings.lots));
		}
	};

	return (
		<div className="flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
			{/* 全视口画廊布局：顶栏精炼、中央 3D 拆卡剧场自适应居中呼吸、底部记录区稳固贴底 */}
			<main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 pt-5 pb-6 sm:px-8 sm:pt-7 sm:pb-8">
				<header className="mx-auto flex w-full max-w-5xl shrink-0 flex-wrap items-end justify-between gap-4">
					<div className="flex flex-col gap-1">
						{/* biome-ignore lint/a11y/useKeyWithClickEvents: 隐蔽快捷入口刻意不纳入 Tab 序，键盘入口由全局 Shift+Alt+D 提供 */}
						<h1
							onClick={handleSecretTitleTap}
							className="select-none font-semibold text-2xl text-foreground tracking-tight sm:text-3xl"
						>
							幸运抽签
						</h1>
						<p className="text-muted-foreground text-sm">
							{getModeSubtitle(settings.mode, settings.participants.length)}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{settings.style === "pack" ? (
							<Button
								variant="ghost"
								size="sm"
								leftIcon={
									soundEnabled ? (
										<Volume2 {...iconProps(14)} />
									) : (
										<VolumeX {...iconProps(14)} />
									)
								}
								onClick={() => setSoundEnabled((prev) => !prev)}
							>
								{soundEnabled ? "音效" : "静音"}
							</Button>
						) : null}
						<Segmented
							value={settings.style}
							onValueChange={(nextStyle) =>
								handleUpdateSettings({ ...settings, style: nextStyle }, false)
							}
							segments={STYLE_SEGMENTS}
							size="sm"
						/>
						<Button
							variant="outline"
							size="sm"
							leftIcon={<Users {...iconProps(14)} />}
							onClick={() => setRosterOpen(true)}
						>
							人数与名单
						</Button>
						<Button
							variant="ghost"
							size="sm"
							leftIcon={<RotateCcw {...iconProps(14)} />}
							onClick={handleResetCurrentStage}
						>
							重置
						</Button>
					</div>
				</header>

				{settings.style === "pack" ? (
					<PackDrawStage
						mode={settings.mode}
						drawFlow={settings.drawFlow}
						artworkPack={settings.artworkPack}
						packCoverUrl={settings.packCoverUrl}
						customArtworks={settings.customArtworks}
						defaultBackMediaUrl={settings.defaultBackMediaUrl}
						soundEnabled={soundEnabled}
						participants={settings.participants}
						lots={settings.lots}
						allowRepeatSingle={settings.allowRepeatSingle}
						rig={settings.rig}
						singleHistory={singleHistory}
						pairingPlan={pairingPlan}
						pairingRevealed={pairingRevealed}
						flipDeck={flipDeck}
						onUserAudioGesture={handleUserAudioGesture}
						onRecordSingleWinner={handleRecordSingleWinner}
						onRevealPairing={handleRevealPairing}
						onFlipCard={handleFlipCard}
						onReset={handleResetCurrentStage}
					/>
				) : (
					<div className="mx-auto w-full max-w-4xl">
						{settings.mode === "single" ? (
							<SingleDrawStage
								participants={settings.participants}
								allowRepeat={settings.allowRepeatSingle}
								rig={settings.rig}
								history={singleHistory}
								onRecordWinner={handleRecordSingleWinner}
								onReset={handleResetCurrentStage}
							/>
						) : settings.mode === "pairing" ? (
							<PairingDrawStage
								participants={settings.participants}
								pairingPlan={pairingPlan}
								revealed={pairingRevealed}
								onReveal={handleRevealPairing}
								onReset={handleResetCurrentStage}
							/>
						) : (
							<FlipDrawStage
								participants={settings.participants}
								lots={settings.lots}
								deck={flipDeck}
								onFlip={handleFlipCard}
								onReset={handleResetCurrentStage}
							/>
						)}
					</div>
				)}
			</main>

			{settings.bgmUrl ? (
				// biome-ignore lint/a11y/useMediaCaption: 纯背景氛围配乐（BGM），不含人声对白
				<audio ref={bgmAudioRef} src={settings.bgmUrl} loop preload="none" />
			) : null}

			<RosterDialog
				open={rosterOpen}
				onOpenChange={setRosterOpen}
				mode={settings.mode}
				participants={settings.participants}
				lots={settings.lots}
				onSave={handleSaveRoster}
			/>

			<SecretConsoleSheet
				open={consoleOpen}
				onOpenChange={setConsoleOpen}
				settings={settings}
				pairingPlan={pairingPlan}
				onUpdateSettings={handleUpdateSettings}
			/>
		</div>
	);
}
