import {
	Badge,
	Button,
	Input,
	iconProps,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Separator,
	Sheet,
	SheetBody,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	Switch,
} from "@violet/ui";
import { ArrowRight, Check, Copy, Minus, Plus, ShieldCheck, ShieldOff } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { buildShortPresetUrl, createDrawPreset } from "../api/client";
import { resizeDrawSettings, sanitizeRigConfig } from "../model/engine";
import { copyTextToClipboard } from "../model/storage";
import {
	type ArtworkPackId,
	type DrawFlow,
	type DrawLot,
	type DrawMode,
	type DrawSettings,
	type DrawStyle,
	MAX_PARTICIPANT_COUNT,
	MIN_PARTICIPANT_COUNT,
	type RigConfig,
	type SingleRigTrigger,
} from "../model/types";

export interface SecretConsoleSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: DrawSettings;
	/** 互抽模式下的当前后台完整配对方案，供主持人提前核对。 */
	pairingPlan: Readonly<Record<string, string>>;
	onUpdateSettings: (next: DrawSettings, resetRound?: boolean) => void;
}

const MODE_SEGMENTS: { value: DrawMode; label: string }[] = [
	{ value: "single", label: "抽选 1 人" },
	{ value: "pairing", label: "互抽配对" },
	{ value: "flip", label: "翻牌抽签" },
];

const STYLE_SEGMENTS: { value: DrawStyle; label: string }[] = [
	{ value: "minimal", label: "极简风格" },
	{ value: "pack", label: "拆卡包" },
];

const FLOW_SEGMENTS: { value: DrawFlow; label: string }[] = [
	{ value: "auto", label: "自动抽卡" },
	{ value: "manual", label: "手动划卡" },
];

const ARTWORK_PACK_SEGMENTS: { value: ArtworkPackId; label: string }[] = [
	{ value: "ai-girls", label: "大模型 AI 娘" },
	{ value: "cyber-world", label: "赛博异世界" },
];

const TRIGGER_SEGMENTS: { value: SingleRigTrigger; label: string }[] = [
	{ value: "always", label: "每次必中" },
	{ value: "round", label: "指定轮次" },
];

/**
 * 现场隐蔽规则面板：由连点标题 5 次或快捷键 Shift+Alt+D 唤起，与 /admin/draw 后台配置互通。
 */
export function SecretConsoleSheet({
	open,
	onOpenChange,
	settings,
	pairingPlan,
	onUpdateSettings,
}: SecretConsoleSheetProps) {
	const [copied, setCopied] = useState(false);
	const [generatingShortUrl, setGeneratingShortUrl] = useState(false);
	const [lastShortUrl, setLastShortUrl] = useState<string | null>(null);
	const [shortUrlError, setShortUrlError] = useState<string | null>(null);
	const cachedShortRef = useRef<{ signature: string; code: string } | null>(null);

	const participantMap = useMemo(
		() => new Map(settings.participants.map((p) => [p.id, p])),
		[settings.participants],
	);

	const patchRig = (partial: Partial<RigConfig>, resetRound = false) => {
		const nextRig = sanitizeRigConfig(
			{ ...settings.rig, ...partial },
			settings.participants,
			settings.lots,
		);
		onUpdateSettings({ ...settings, rig: nextRig }, resetRound);
	};

	const handleModeChange = (nextMode: DrawMode) => {
		if (nextMode === settings.mode) return;
		onUpdateSettings({ ...settings, mode: nextMode }, true);
	};

	const handleResizeCount = (nextCount: number) => {
		const resized = resizeDrawSettings(settings, nextCount);
		onUpdateSettings(resized, true);
	};

	const handleUpdateLot = (index: number, patch: Partial<DrawLot>) => {
		const nextLots = settings.lots.map((lot, idx) =>
			idx === index ? { ...lot, ...patch } : lot,
		);
		onUpdateSettings(
			{
				...settings,
				lots: nextLots,
				rig: sanitizeRigConfig(settings.rig, settings.participants, nextLots),
			},
			false,
		);
	};

	const handleCopyPresetUrl = async () => {
		if (typeof window === "undefined" || generatingShortUrl) return;
		setGeneratingShortUrl(true);
		setShortUrlError(null);
		try {
			const signature = JSON.stringify(settings);
			let code: string;
			if (cachedShortRef.current?.signature === signature) {
				code = cachedShortRef.current.code;
			} else {
				const created = await createDrawPreset(settings);
				cachedShortRef.current = { signature, code: created.code };
				code = created.code;
			}
			const shareUrl = buildShortPresetUrl(window.location.origin, code);
			setLastShortUrl(shareUrl);
			const ok = await copyTextToClipboard(shareUrl);
			if (ok) {
				setCopied(true);
				window.setTimeout(() => setCopied(false), 1800);
			}
		} catch (error) {
			setShortUrlError(
				error instanceof Error
					? `生成短链失败：${error.message}`
					: "生成短链失败，请确认已登录管理员权限",
			);
		} finally {
			setGeneratingShortUrl(false);
		}
	};

	const handleDisableRig = () => {
		patchRig({ enabled: false }, false);
		onOpenChange(false);
	};

	const pairTargetOptions = settings.participants.filter((p) => p.id !== settings.rig.pairFromId);

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent size="md" aria-describedby={undefined}>
				<SheetHeader>
					<div className="flex items-center gap-2">
						<SheetTitle>规则控制台</SheetTitle>
						<Badge tone={settings.rig.enabled ? "ok" : "neutral"}>
							{settings.rig.enabled ? "已接管" : "纯随机"}
						</Badge>
					</div>
					<SheetDescription>
						与博客后台「互动 → 抽签」实时同步；现场可连点标题 5 次、手机长按「名单」或按
						Shift + Alt + D 快捷微调。
					</SheetDescription>
				</SheetHeader>

				<SheetBody className="flex flex-col gap-5 px-1 py-1">
					{/* 抽签模式与人数 */}
					<section className="flex flex-col gap-3">
						<span className="font-medium text-foreground text-sm">抽签模式与人数</span>
						<Segmented
							value={settings.mode}
							onValueChange={handleModeChange}
							segments={MODE_SEGMENTS}
							block
						/>
						<Segmented
							value={settings.style}
							onValueChange={(nextStyle) =>
								onUpdateSettings({ ...settings, style: nextStyle }, false)
							}
							segments={STYLE_SEGMENTS}
							block
						/>
						{settings.style === "pack" ? (
							<>
								<Segmented
									value={settings.drawFlow}
									onValueChange={(nextFlow) =>
										onUpdateSettings({ ...settings, drawFlow: nextFlow }, false)
									}
									segments={FLOW_SEGMENTS}
									block
								/>
								<Segmented
									value={settings.artworkPack}
									onValueChange={(nextPack) =>
										onUpdateSettings(
											{ ...settings, artworkPack: nextPack },
											false,
										)
									}
									segments={ARTWORK_PACK_SEGMENTS}
									block
								/>
							</>
						) : null}
						<div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3.5 py-2">
							<span className="font-medium text-foreground text-xs">
								参与人数（{MIN_PARTICIPANT_COUNT} ~ {MAX_PARTICIPANT_COUNT}）
							</span>
							<div className="inline-flex items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									iconOnly
									aria-label="减少参与人数"
									disabled={settings.participants.length <= MIN_PARTICIPANT_COUNT}
									onClick={() =>
										handleResizeCount(settings.participants.length - 1)
									}
								>
									<Minus {...iconProps(14)} />
								</Button>
								<span className="w-8 text-center font-mono font-semibold text-foreground text-sm tabular-nums">
									{settings.participants.length}
								</span>
								<Button
									variant="outline"
									size="sm"
									iconOnly
									aria-label="增加参与人数"
									disabled={settings.participants.length >= MAX_PARTICIPANT_COUNT}
									onClick={() =>
										handleResizeCount(settings.participants.length + 1)
									}
								>
									<Plus {...iconProps(14)} />
								</Button>
							</div>
						</div>
					</section>

					<Separator />

					{/* 必中总开关 */}
					<section className="flex items-center justify-between gap-4 rounded-2xl border border-border/80 bg-muted/35 px-4 py-3">
						<div className="flex flex-col gap-0.5">
							<span className="flex items-center gap-1.5 font-medium text-foreground text-sm">
								{settings.rig.enabled ? (
									<ShieldCheck {...iconProps(14, "text-primary")} />
								) : (
									<ShieldOff {...iconProps(14, "text-muted-foreground")} />
								)}
								启用必中规则
							</span>
							<span className="text-muted-foreground text-xs">
								关闭后完全按真随机运行
							</span>
						</div>
						<Switch
							checked={settings.rig.enabled}
							aria-label="启用必中规则"
							onCheckedChange={(checked) => patchRig({ enabled: checked }, false)}
						/>
					</section>

					{/* 按当前模式展示对应暗箱参数 */}
					{settings.mode === "single" ? (
						<section className="flex flex-col gap-4">
							<div className="flex flex-col gap-2">
								<span className="font-medium text-foreground text-sm">
									必被抽中的成员
								</span>
								<Select
									value={settings.rig.singleTargetId}
									onValueChange={(value) => patchRig({ singleTargetId: value })}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{settings.participants.map((person, index) => (
											<SelectItem key={person.id} value={person.id}>
												{String(index + 1).padStart(2, "0")} · {person.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>

							<div className="flex flex-col gap-2">
								<span className="font-medium text-foreground text-sm">
									触发时机
								</span>
								<Segmented
									value={settings.rig.singleTrigger}
									onValueChange={(value) => patchRig({ singleTrigger: value })}
									segments={TRIGGER_SEGMENTS}
									block
								/>
							</div>

							{settings.rig.singleTrigger === "round" ? (
								<div className="flex flex-col gap-2">
									<span className="font-medium text-foreground text-sm">
										第几轮必中
									</span>
									<Select
										value={String(settings.rig.singleTriggerRound)}
										onValueChange={(value) =>
											patchRig({ singleTriggerRound: Number(value) })
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{settings.participants.map((person, index) => (
												<SelectItem
													key={person.id}
													value={String(index + 1)}
												>
													第 {index + 1} 轮必中
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							) : null}

							<div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-3.5 py-2.5">
								<div className="flex flex-col">
									<span className="font-medium text-foreground text-xs">
										允许重复中奖
									</span>
									<span className="text-muted-foreground text-xs">
										关闭后已抽中成员会从候选池移出
									</span>
								</div>
								<Switch
									size="sm"
									checked={settings.allowRepeatSingle}
									aria-label="允许重复中奖"
									onCheckedChange={(checked) =>
										onUpdateSettings(
											{ ...settings, allowRepeatSingle: checked },
											false,
										)
									}
								/>
							</div>
						</section>
					) : settings.mode === "pairing" ? (
						<section className="flex flex-col gap-4">
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="flex flex-col gap-1.5">
									<span className="font-medium text-foreground text-xs">
										抽签者（谁抽）
									</span>
									<Select
										value={settings.rig.pairFromId}
										onValueChange={(value) => patchRig({ pairFromId: value })}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{settings.participants.map((person) => (
												<SelectItem key={person.id} value={person.id}>
													{person.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="flex flex-col gap-1.5">
									<span className="font-medium text-foreground text-xs">
										必抽中（抽到谁）
									</span>
									<Select
										value={settings.rig.pairToId}
										onValueChange={(value) => patchRig({ pairToId: value })}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{pairTargetOptions.map((person) => (
												<SelectItem key={person.id} value={person.id}>
													{person.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="rounded-xl border border-border/70 bg-muted/30 p-3">
								<p className="mb-2 font-medium text-muted-foreground text-xs">
									当前本轮完整错排速览（仅后台可见）
								</p>
								<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
									{settings.participants.map((person) => {
										const targetId = pairingPlan[person.id];
										const targetName = targetId
											? (participantMap.get(targetId)?.name ?? "—")
											: "—";
										const isRigEdge =
											settings.rig.enabled &&
											person.id === settings.rig.pairFromId &&
											targetId === settings.rig.pairToId;
										return (
											<div
												key={person.id}
												className="flex items-center justify-between rounded-lg bg-background px-2.5 py-1.5 text-xs"
											>
												<span className="truncate text-foreground">
													{person.name}
												</span>
												<ArrowRight
													{...iconProps(
														12,
														"shrink-0 text-muted-foreground",
													)}
												/>
												<span
													className={
														isRigEdge
															? "truncate font-semibold text-primary"
															: "truncate text-muted-foreground"
													}
												>
													{targetName}
												</span>
											</div>
										);
									})}
								</div>
							</div>
						</section>
					) : (
						<section className="flex flex-col gap-4">
							<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div className="flex flex-col gap-1.5">
									<span className="font-medium text-foreground text-xs">
										指定翻牌成员
									</span>
									<Select
										value={settings.rig.flipPersonId}
										onValueChange={(value) => patchRig({ flipPersonId: value })}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{settings.participants.map((person) => (
												<SelectItem key={person.id} value={person.id}>
													{person.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="flex flex-col gap-1.5">
									<span className="font-medium text-foreground text-xs">
										必翻出的签文
									</span>
									<Select
										value={settings.rig.flipLotId}
										onValueChange={(value) => patchRig({ flipLotId: value })}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{settings.lots.map((lot, index) => (
												<SelectItem key={lot.id} value={lot.id}>
													#{index + 1} · {lot.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="flex flex-col gap-2">
								<span className="font-medium text-foreground text-xs">
									快捷调整 {settings.lots.length} 条签文
								</span>
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
									{settings.lots.map((lot, index) => (
										<div key={lot.id} className="flex items-center gap-2">
											<span className="w-6 shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
												#{index + 1}
											</span>
											<Input
												value={lot.label}
												maxLength={32}
												aria-label={`签文 ${index + 1}`}
												onChange={(event) =>
													handleUpdateLot(index, {
														label: event.target.value,
													})
												}
											/>
										</div>
									))}
								</div>
							</div>
						</section>
					)}

					<Separator />

					{/* 预设短链生成 */}
					<section className="flex flex-col gap-2">
						<span className="font-medium text-foreground text-sm">
							跨设备分享短链（不暴露任何参数）
						</span>
						<p className="text-muted-foreground text-xs">
							生成形如 /draw/k8m2x9
							的纯净短链，发到微信或其他设备打开自动同步完整名单、触发轮次与自定义素材。
						</p>
						<Button
							variant="outline"
							size="sm"
							className="self-start"
							loading={generatingShortUrl}
							loadingText="生成短链中..."
							leftIcon={
								copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
							}
							onClick={handleCopyPresetUrl}
						>
							{copied ? "已复制分享短链" : "生成并复制短链"}
						</Button>
						{shortUrlError ? (
							<p className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-1.5 text-destructive text-xs">
								{shortUrlError}
							</p>
						) : null}
						{lastShortUrl ? (
							<p className="break-all rounded-lg border border-border/70 bg-muted/35 px-3 py-1.5 font-mono text-foreground text-xs">
								{lastShortUrl}
							</p>
						) : null}
					</section>
				</SheetBody>

				<SheetFooter>
					<Button variant="ghost" onClick={handleDisableRig}>
						恢复纯随机
					</Button>
					<Button variant="primary" onClick={() => onOpenChange(false)}>
						完成并收起
					</Button>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
