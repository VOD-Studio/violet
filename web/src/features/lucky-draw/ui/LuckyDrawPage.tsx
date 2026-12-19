import { Button, iconProps } from "@violet/ui";
import { RotateCcw, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	createDefaultSettings,
	createFlipDeck,
	generatePairingPlan,
	revealFlipSlot,
	sanitizeRigConfig,
} from "../model/engine";
import { applyUrlPreset, loadDrawSettings, saveDrawSettings } from "../model/storage";
import type {
	DrawLot,
	DrawMode,
	DrawSettings,
	FlipSlot,
	PairingRevealRecord,
	Participant,
	SingleDrawRecord,
} from "../model/types";
import { FlipDrawStage } from "./FlipDrawStage";
import { PairingDrawStage } from "./PairingDrawStage";
import { RosterDialog } from "./RosterDialog";
import { SecretConsoleSheet } from "./SecretConsoleSheet";
import { SingleDrawStage } from "./SingleDrawStage";

/** 连点主标题触发隐蔽后台的次数与时间窗口。 */
const SECRET_TAP_COUNT = 5;
const SECRET_TAP_WINDOW_MS = 2200;

const MODE_SUBTITLES: Record<DrawMode, string> = {
	single: "8 人随机抽选",
	pairing: "8 人互抽配对",
	flip: "8 张签轮流翻牌",
};

/**
 * 独立纯净的 8 人抽签页面（无博客导航栏、页脚与站点装饰）。
 *
 * 隐蔽后台入口：2.2 秒内连续点击主标题 5 次，或桌面端按 Shift + Alt + D。
 */
export function LuckyDrawPage() {
	// 首帧使用确定性默认值保证 SSR 与客户端 hydration 一致，挂载后再读取本地与 URL 预设
	const [settings, setSettings] = useState<DrawSettings>(createDefaultSettings);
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
	const tapTimestampsRef = useRef<number[]>([]);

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

	// 桌面端隐蔽快捷键 Shift + Alt + D 打开/关闭后台控制台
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
			// 互抽模式中途调整暗箱时，在保留已揭晓配对的前提下动态重算剩余无自环方案
			const locked: Record<string, string> = {};
			for (const item of pairingRevealed) {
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
		[hydrated, pairingRevealed, resetAllStages],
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
		<div className="flex min-h-dvh flex-col bg-background text-foreground">
			<main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-8 px-4 py-8 sm:px-6 sm:py-12">
				{/* 极简轻标题栏：不含博客头部，不暴露任何后台暗示 */}
				<header className="flex flex-wrap items-end justify-between gap-4">
					<div className="flex flex-col gap-1">
						{/* biome-ignore lint/a11y/useKeyWithClickEvents: 隐蔽彩蛋入口刻意不纳入 Tab 序，键盘入口由全局 Shift+Alt+D 提供 */}
						<h1
							onClick={handleSecretTitleTap}
							className="select-none font-semibold text-2xl text-foreground tracking-tight sm:text-3xl"
						>
							幸运抽签
						</h1>
						<p className="text-muted-foreground text-sm">
							{MODE_SUBTITLES[settings.mode]}
						</p>
					</div>

					<div className="flex items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							leftIcon={<Users {...iconProps(14)} />}
							onClick={() => setRosterOpen(true)}
						>
							编辑名单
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

				{/* 抽签主舞台 */}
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
			</main>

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
