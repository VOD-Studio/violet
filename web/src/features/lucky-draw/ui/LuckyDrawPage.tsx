import { Button, iconProps, Segmented } from "@violet/ui";
import { RotateCcw, Users, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchDrawPreset } from "../api/client";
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
	normalizeDrawSettings,
	resolveShortCodeFromLocation,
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

/** 连点主标题触发隐蔽后台的次数与时间窗口，以及移动端长按「名单」触发阈值。 */
const SECRET_TAP_COUNT = 5;
const SECRET_TAP_WINDOW_MS = 2200;
const SECRET_LONG_PRESS_MS = 750;

const STYLE_SEGMENTS: { value: DrawStyle; label: string }[] = [
	{ value: "minimal", label: "极简" },
	{ value: "pack", label: "拆卡包" },
];

function getModeSubtitle(mode: DrawMode, count: number): string {
	if (mode === "single") return `${count} 人随机抽选`;
	if (mode === "pairing") return `${count} 人互抽配对`;
	return `${count} 张签轮流翻牌`;
}

export interface LuckyDrawPageProps {
	/** 通过 `/draw/{code}` 路由传入的服务端短链预设码。 */
	presetCode?: string;
}

/**
 * 独立纯净的抽签页面（无博客导航栏、页脚与站点装饰）。
 *
 * 规则可在博客后台「互动 -> 抽签」（/admin/draw）配置并实时同步，也可连点标题 5 次或按 Shift+Alt+D 现场微调。
 */
export function LuckyDrawPage({ presetCode }: LuckyDrawPageProps = {}) {
	const [settings, setSettings] = useState<DrawSettings>(() => createDefaultSettings());
	const [hydrated, setHydrated] = useState(false);
	const [presetLoadError, setPresetLoadError] = useState<string | null>(null);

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
	const longPressTimerRef = useRef<number | null>(null);
	const suppressRosterClickRef = useRef(false);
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

	// 客户端挂载后一次性完成 localStorage / 服务端短链 / URL 预设水合，再挂载 3D 舞台以避免刷新多次闪烁
	useEffect(() => {
		let cancelled = false;
		const controller = new AbortController();

		const applyHydrated = (merged: DrawSettings) => {
			if (cancelled) return;
			setSettings(merged);
			setPairingPlan(
				generatePairingPlan(
					merged.participants.map((p) => p.id),
					merged.rig,
				),
			);
			setFlipDeck(createFlipDeck(merged.lots));
			setHydrated(true);
		};

		const stored = loadDrawSettings();
		const shortCode = resolveShortCodeFromLocation(
			window.location.pathname,
			window.location.search,
			presetCode,
		);

		if (shortCode) {
			setPresetLoadError(null);
			const hasQueryCode = new URLSearchParams(window.location.search).has("s");
			if (hasQueryCode) {
				window.history.replaceState(null, "", window.location.pathname);
			}
			fetchDrawPreset(shortCode, controller.signal)
				.then((preset) => {
					const merged = normalizeDrawSettings(preset.payload, stored);
					saveDrawSettings(merged);
					applyHydrated(merged);
				})
				.catch((error: unknown) => {
					if (cancelled) return;
					const status =
						typeof error === "object" && error !== null && "status" in error
							? Number((error as { status?: unknown }).status)
							: 0;
					setPresetLoadError(
						status === 404
							? "该抽签短链不存在或已过期，未能加载分享配置。"
							: "加载分享抽签配置失败，请检查网络后刷新重试。",
					);
					setHydrated(true);
				});
			return () => {
				cancelled = true;
				controller.abort();
			};
		}

		const { settings: merged, applied } = applyUrlPreset(stored, window.location.search);
		if (applied) {
			saveDrawSettings(merged);
			window.history.replaceState(null, "", window.location.pathname);
		}
		applyHydrated(merged);

		return () => {
			cancelled = true;
			controller.abort();
		};
	}, [presetCode]);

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

	const clearRosterLongPress = useCallback(() => {
		if (longPressTimerRef.current !== null) {
			window.clearTimeout(longPressTimerRef.current);
			longPressTimerRef.current = null;
		}
	}, []);

	useEffect(() => clearRosterLongPress, [clearRosterLongPress]);

	const handleRosterPointerDown = () => {
		clearRosterLongPress();
		suppressRosterClickRef.current = false;
		longPressTimerRef.current = window.setTimeout(() => {
			longPressTimerRef.current = null;
			suppressRosterClickRef.current = true;
			setConsoleOpen(true);
		}, SECRET_LONG_PRESS_MS);
	};

	const handleRosterClick = () => {
		if (suppressRosterClickRef.current) {
			suppressRosterClickRef.current = false;
			return;
		}
		setRosterOpen(true);
	};

	const handleContinueWithLocalSettings = () => {
		const stored = loadDrawSettings();
		if (typeof window !== "undefined" && window.location.pathname !== "/draw") {
			window.history.replaceState(null, "", "/draw");
		}
		setPresetLoadError(null);
		setSettings(stored);
		resetAllStages(stored);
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
				<header className="mx-auto flex w-full max-w-5xl shrink-0 flex-wrap items-end justify-between gap-3 sm:gap-4">
					<div className="hidden flex-col gap-1 sm:flex">
						{/* biome-ignore lint/a11y/useKeyWithClickEvents: 隐蔽快捷入口刻意不纳入 Tab 序，键盘入口由全局 Shift+Alt+D 提供 */}
						<h1
							onClick={handleSecretTitleTap}
							className="select-none font-semibold text-2xl text-foreground tracking-tight sm:text-3xl"
						>
							幸运抽签
						</h1>
						<p className="text-muted-foreground text-sm">
							{hydrated
								? getModeSubtitle(settings.mode, settings.participants.length)
								: "\u00A0"}
						</p>
					</div>

					<div className="flex w-full items-center justify-between gap-1.5 sm:w-auto sm:justify-end sm:gap-2">
						<div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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
								className="px-2.5 sm:px-3"
								leftIcon={<Users {...iconProps(14)} />}
								onPointerDown={handleRosterPointerDown}
								onPointerUp={clearRosterLongPress}
								onPointerLeave={clearRosterLongPress}
								onPointerCancel={clearRosterLongPress}
								onClick={handleRosterClick}
							>
								名单
							</Button>
						</div>
						<div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
							{settings.style === "pack" ? (
								<Button
									variant="ghost"
									size="sm"
									className="px-2 sm:px-2.5"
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
							<Button
								variant="ghost"
								size="sm"
								className="px-2 sm:px-2.5"
								leftIcon={<RotateCcw {...iconProps(14)} />}
								onClick={handleResetCurrentStage}
							>
								重置
							</Button>
						</div>
					</div>
				</header>

				{!hydrated ? (
					<div className="flex min-h-132 flex-1" aria-hidden="true" />
				) : presetLoadError ? (
					<div className="mx-auto flex min-h-132 w-full max-w-md flex-1 flex-col items-center justify-center gap-4 text-center">
						<p className="font-medium text-base text-foreground">{presetLoadError}</p>
						<p className="text-muted-foreground text-xs">
							为避免误用本机旧名单抽签，已暂停载入抽签舞台。你可以刷新重试，或切换到本地抽签页重新配置。
						</p>
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								onClick={() => window.location.reload()}
							>
								刷新重试
							</Button>
							<Button
								variant="primary"
								size="sm"
								onClick={handleContinueWithLocalSettings}
							>
								进入本地抽签页
							</Button>
						</div>
					</div>
				) : settings.style === "pack" ? (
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
