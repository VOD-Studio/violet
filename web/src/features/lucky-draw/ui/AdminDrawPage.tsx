import { PageShell } from "@features/admin-layout/ui/PageShell";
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
	Switch,
	Textarea,
} from "@violet/ui";
import {
	ArrowRight,
	Check,
	Copy,
	ExternalLink,
	Minus,
	Plus,
	RotateCcw,
	ShieldCheck,
	ShieldOff,
	Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
	clampParticipantCount,
	createDefaultSettings,
	generatePairingPlan,
	normalizeLots,
	normalizeParticipants,
	resizeDrawSettings,
	sanitizeRigConfig,
} from "../model/engine";
import {
	buildPresetShareUrl,
	loadDrawSettings,
	saveDrawSettings,
	subscribeDrawSettings,
} from "../model/storage";
import {
	type DrawLot,
	type DrawMode,
	type DrawSettings,
	type DrawStyle,
	MAX_PARTICIPANT_COUNT,
	MIN_PARTICIPANT_COUNT,
	type RigConfig,
	type SingleRigTrigger,
} from "../model/types";

const MODE_SEGMENTS: { value: DrawMode; label: string }[] = [
	{ value: "single", label: "抽选 1 人" },
	{ value: "pairing", label: "互抽配对" },
	{ value: "flip", label: "翻牌抽签" },
];

const STYLE_SEGMENTS: { value: DrawStyle; label: string }[] = [
	{ value: "minimal", label: "极简风格" },
	{ value: "pack", label: "拆卡包（3D 视差）" },
];

const TRIGGER_SEGMENTS: { value: SingleRigTrigger; label: string }[] = [
	{ value: "always", label: "每次必中" },
	{ value: "round", label: "指定轮次" },
];

const PRESET_COUNTS = [4, 6, 8, 10, 12, 16] as const;

/**
 * 博客后台抽签管理页（/admin/draw）：集中配置抽签玩法、人数、名单、签文与必中规则，
 * 变更自动保存并实时同步到同浏览器的 /draw 页面，也支持一键复制跨设备预设短链。
 */
export function AdminDrawPage() {
	const [settings, setSettings] = useState<DrawSettings>(() => loadDrawSettings());
	const [bulkText, setBulkText] = useState("");
	const [showBulkEditor, setShowBulkEditor] = useState(false);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		return subscribeDrawSettings((incoming) => {
			setSettings(incoming);
		});
	}, []);

	const commitSettings = (next: DrawSettings) => {
		setSettings(next);
		saveDrawSettings(next);
	};

	const patchRig = (partial: Partial<RigConfig>) => {
		const nextRig = sanitizeRigConfig(
			{ ...settings.rig, ...partial },
			settings.participants,
			settings.lots,
		);
		commitSettings({ ...settings, rig: nextRig });
	};

	const handleResizeCount = (nextCount: number) => {
		commitSettings(resizeDrawSettings(settings, nextCount));
	};

	const handleUpdateName = (index: number, name: string) => {
		const nextParticipants = settings.participants.map((p, idx) =>
			idx === index ? { ...p, name } : p,
		);
		commitSettings({
			...settings,
			participants: nextParticipants,
			rig: sanitizeRigConfig(settings.rig, nextParticipants, settings.lots),
		});
	};

	const handleNormalizeNameBlur = () => {
		const normalized = normalizeParticipants(
			settings.participants,
			settings.participants.length,
		);
		commitSettings({
			...settings,
			participants: normalized,
			rig: sanitizeRigConfig(settings.rig, normalized, settings.lots),
		});
	};

	const handleUpdateLot = (index: number, patch: Partial<DrawLot>) => {
		const nextLots = settings.lots.map((lot, idx) =>
			idx === index ? { ...lot, ...patch } : lot,
		);
		commitSettings({
			...settings,
			lots: nextLots,
			rig: sanitizeRigConfig(settings.rig, settings.participants, nextLots),
		});
	};

	const handleApplyBulk = () => {
		const lines = bulkText
			.split(/[\n,，]/)
			.map((item) => item.trim())
			.filter(Boolean);
		if (lines.length === 0) return;
		const nextCount =
			lines.length >= MIN_PARTICIPANT_COUNT
				? clampParticipantCount(lines.length)
				: settings.participants.length;
		const nextParticipants = normalizeParticipants(
			Array.from({ length: nextCount }, (_, index) => ({
				id: `p-${index + 1}`,
				name: lines[index] ?? settings.participants[index]?.name ?? `${index + 1} 号成员`,
			})),
			nextCount,
		);
		const nextLots = normalizeLots(settings.lots, nextCount);
		commitSettings({
			...settings,
			participants: nextParticipants,
			lots: nextLots,
			rig: sanitizeRigConfig(settings.rig, nextParticipants, nextLots),
		});
		setShowBulkEditor(false);
	};

	const handleCopyPresetUrl = async () => {
		if (typeof window === "undefined") return;
		const url = buildPresetShareUrl(window.location.origin, settings);
		try {
			await navigator.clipboard.writeText(url);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			// 剪贴板受限时静默忽略
		}
	};

	const handleResetDefaults = () => {
		commitSettings(createDefaultSettings());
	};

	const participantMap = useMemo(
		() => new Map(settings.participants.map((p) => [p.id, p])),
		[settings.participants],
	);

	// 互抽模式下的实时无自环错排示例，方便主持人核对规则有效性
	const pairingPreview = useMemo(
		() =>
			generatePairingPlan(
				settings.participants.map((p) => p.id),
				settings.rig,
			),
		[settings.participants, settings.rig],
	);

	const pairTargetOptions = settings.participants.filter((p) => p.id !== settings.rig.pairFromId);

	return (
		<PageShell
			title="抽签管理"
			description="配置抽签玩法、参与人数与必中规则；修改后自动同步到独立抽签页 /draw。"
			action={
				<div className="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						leftIcon={
							copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
						}
						onClick={handleCopyPresetUrl}
					>
						{copied ? "已复制预设链接" : "复制预设链接"}
					</Button>
					<Button variant="primary" size="sm" asChild>
						<a href="/draw" target="_blank" rel="noreferrer">
							<ExternalLink {...iconProps(14)} />
							打开抽签页
						</a>
					</Button>
				</div>
			}
		>
			<div className="mx-auto flex w-full max-w-4xl flex-col gap-6 pb-8">
				{/* 卡片一：玩法与人数 */}
				<section className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<Sparkles {...iconProps(16, "text-primary")} />
							<h2 className="font-semibold text-base text-foreground">玩法与人数</h2>
						</div>
						<Badge tone={settings.rig.enabled ? "ok" : "neutral"}>
							{settings.rig.enabled ? "必中规则已开启" : "当前纯随机"}
						</Badge>
					</div>

					<div className="flex flex-col gap-2">
						<span className="font-medium text-foreground text-sm">当前抽签模式</span>
						<Segmented
							value={settings.mode}
							onValueChange={(nextMode) =>
								commitSettings({ ...settings, mode: nextMode })
							}
							segments={MODE_SEGMENTS}
							block
						/>
						<p className="text-muted-foreground text-xs">
							{settings.mode === "single"
								? "从参与名单中随机抽取 1 位成员，支持设置每次必中或指定轮次必中。"
								: settings.mode === "pairing"
									? "所有人轮流抽取另一位成员且不抽到自己，支持指定某人必抽到另一人并自动补全无自环错排。"
									: "所有人轮流翻开扣盖签牌，支持指定某人无论点哪张牌都必翻出特定签文。"}
						</p>
					</div>

					<div className="flex flex-col gap-2">
						<span className="font-medium text-foreground text-sm">界面视觉风格</span>
						<Segmented
							value={settings.style}
							onValueChange={(nextStyle) =>
								commitSettings({ ...settings, style: nextStyle })
							}
							segments={STYLE_SEGMENTS}
							block
						/>
						<p className="text-muted-foreground text-xs">
							{settings.style === "pack"
								? "潮玩铝箔撕卡包 + 3D 视差全息卡堆 + 收藏级评级壳展示，支持鼠标/手势倾斜反光。"
								: "清爽极简的网格与卡片抽签体验，信息直观一目了然。"}
						</p>
					</div>

					<Separator />

					<div className="flex flex-wrap items-center justify-between gap-4">
						<div className="flex flex-col gap-0.5">
							<span className="font-medium text-foreground text-sm">参与人数</span>
							<span className="text-muted-foreground text-xs">
								支持 {MIN_PARTICIPANT_COUNT} ~ {MAX_PARTICIPANT_COUNT}{" "}
								人，增减时保留已有姓名与签文
							</span>
						</div>
						<div className="flex flex-wrap items-center gap-3">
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
								<span className="w-10 text-center font-mono font-semibold text-base text-foreground tabular-nums">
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
							<div className="flex flex-wrap items-center gap-1">
								{PRESET_COUNTS.map((preset) => (
									<Button
										key={preset}
										variant={
											settings.participants.length === preset
												? "primary"
												: "ghost"
										}
										size="sm"
										onClick={() => handleResizeCount(preset)}
									>
										{preset}人
									</Button>
								))}
							</div>
						</div>
					</div>
				</section>

				{/* 卡片二：必中规则 */}
				<section className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5">
					<div className="flex items-center justify-between gap-4">
						<div className="flex flex-col gap-0.5">
							<span className="flex items-center gap-1.5 font-semibold text-base text-foreground">
								{settings.rig.enabled ? (
									<ShieldCheck {...iconProps(16, "text-primary")} />
								) : (
									<ShieldOff {...iconProps(16, "text-muted-foreground")} />
								)}
								必中规则控制
							</span>
							<span className="text-muted-foreground text-xs">
								仅在后台可见；独立页面 /draw 上不显示任何规则提示。
							</span>
						</div>
						<Switch
							checked={settings.rig.enabled}
							aria-label="启用必中规则"
							onCheckedChange={(checked) => patchRig({ enabled: checked })}
						/>
					</div>

					<Separator />

					{settings.mode === "single" ? (
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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

							<div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-4 py-3 sm:col-span-2">
								<div className="flex flex-col">
									<span className="font-medium text-foreground text-sm">
										允许重复中奖
									</span>
									<span className="text-muted-foreground text-xs">
										关闭后，已被抽中的成员将从后续轮次的候选池中移出
									</span>
								</div>
								<Switch
									checked={settings.allowRepeatSingle}
									aria-label="允许重复中奖"
									onCheckedChange={(checked) =>
										commitSettings({ ...settings, allowRepeatSingle: checked })
									}
								/>
							</div>
						</div>
					) : settings.mode === "pairing" ? (
						<div className="flex flex-col gap-4">
							<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
								<div className="flex flex-col gap-2">
									<span className="font-medium text-foreground text-sm">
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
											{settings.participants.map((person, index) => (
												<SelectItem key={person.id} value={person.id}>
													{String(index + 1).padStart(2, "0")} ·{" "}
													{person.name}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="flex flex-col gap-2">
									<span className="font-medium text-foreground text-sm">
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

							<div className="rounded-xl border border-border/70 bg-muted/30 p-4">
								<p className="mb-3 font-medium text-muted-foreground text-xs">
									无自环错排校验预览（每次开局自动重新随机其余成员）
								</p>
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
									{settings.participants.map((person) => {
										const targetId = pairingPreview[person.id];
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
												className="flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-1.5 text-xs"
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
						</div>
					) : (
						<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div className="flex flex-col gap-2">
								<span className="font-medium text-foreground text-sm">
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
					)}
				</section>

				{/* 卡片三：参与名单与签文 */}
				<section className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 className="font-semibold text-base text-foreground">
								参与名单（{settings.participants.length} 人）
							</h2>
							<p className="text-muted-foreground text-xs">
								可直接逐项修改，或批量粘贴名字自动同步人数。
							</p>
						</div>
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									setBulkText(
										settings.participants.map((p) => p.name).join("\n"),
									);
									setShowBulkEditor((prev) => !prev);
								}}
							>
								{showBulkEditor ? "收起批量粘贴" : "批量粘贴名单"}
							</Button>
							<Button
								variant="ghost"
								size="sm"
								leftIcon={<RotateCcw {...iconProps(14)} />}
								onClick={handleResetDefaults}
							>
								恢复默认
							</Button>
						</div>
					</div>

					{showBulkEditor ? (
						<div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/25 p-4">
							<Textarea
								value={bulkText}
								rows={6}
								aria-label="批量输入参与名单"
								placeholder="每行一个名字或逗号分隔，应用时自动将人数调整为对应数量（2~24 人）"
								onChange={(event) => setBulkText(event.target.value)}
							/>
							<div className="flex items-center justify-end gap-2">
								<Button
									variant="ghost"
									size="sm"
									onClick={() => setShowBulkEditor(false)}
								>
									取消
								</Button>
								<Button variant="primary" size="sm" onClick={handleApplyBulk}>
									应用名单并同步人数
								</Button>
							</div>
						</div>
					) : null}

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
						{settings.participants.map((person, index) => (
							<div key={person.id} className="flex items-center gap-2">
								<span className="w-6 shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
									{String(index + 1).padStart(2, "0")}
								</span>
								<Input
									value={person.name}
									maxLength={24}
									aria-label={`成员 ${index + 1}`}
									placeholder={`${index + 1} 号成员`}
									onChange={(event) =>
										handleUpdateName(index, event.target.value)
									}
									onBlur={handleNormalizeNameBlur}
								/>
							</div>
						))}
					</div>

					{settings.mode === "flip" ? (
						<>
							<Separator />
							<div className="flex flex-col gap-3">
								<div>
									<h3 className="font-semibold text-foreground text-sm">
										翻牌签文（{settings.lots.length} 条）
									</h3>
									<p className="text-muted-foreground text-xs">
										签文数量与参与人数严格一致，第 1 条默认带焦点签高亮。
									</p>
								</div>
								<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
									{settings.lots.map((lot, index) => (
										<div key={lot.id} className="flex items-center gap-2">
											<span className="w-6 shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
												#{index + 1}
											</span>
											<Input
												value={lot.label}
												maxLength={32}
												aria-label={`签文 ${index + 1}`}
												placeholder={`签文 ${index + 1}`}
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
						</>
					) : null}
				</section>
			</div>
		</PageShell>
	);
}
