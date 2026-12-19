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
import { ArrowRight, Check, Copy, ShieldCheck, ShieldOff } from "lucide-react";
import { useMemo, useState } from "react";
import { sanitizeRigConfig } from "../model/engine";
import { buildPresetShareUrl } from "../model/storage";
import {
	type DrawLot,
	type DrawMode,
	type DrawSettings,
	PARTICIPANT_COUNT,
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

const TRIGGER_SEGMENTS: { value: SingleRigTrigger; label: string }[] = [
	{ value: "always", label: "每次必中" },
	{ value: "round", label: "指定轮次" },
];

/**
 * 隐蔽后台规则面板：由连点标题 5 次或快捷键 Shift+Alt+D 唤起，前端常规界面无任何入口。
 */
export function SecretConsoleSheet({
	open,
	onOpenChange,
	settings,
	pairingPlan,
	onUpdateSettings,
}: SecretConsoleSheetProps) {
	const [copied, setCopied] = useState(false);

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
		if (typeof window === "undefined") return;
		const url = buildPresetShareUrl(window.location.origin, settings);
		try {
			await navigator.clipboard.writeText(url);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			// 剪贴板不可用时静默忽略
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
						仅通过连点标题 5 次或 Shift + Alt + D 打开，页面不会展示任何入口。
					</SheetDescription>
				</SheetHeader>

				<SheetBody className="flex flex-col gap-5 px-1 py-1">
					{/* 抽签模式选择 */}
					<section className="flex flex-col gap-2">
						<span className="font-medium text-foreground text-sm">当前抽签模式</span>
						<Segmented
							value={settings.mode}
							onValueChange={handleModeChange}
							segments={MODE_SEGMENTS}
							block
						/>
						<p className="text-muted-foreground text-xs">
							{settings.mode === "single"
								? "从 8 位成员中随机抽取 1 人，跑马灯减速精准停在目标位。"
								: settings.mode === "pairing"
									? "8 人轮流抽取另一人且保证不抽自己，后台自动维持无自环错排。"
									: "8 张扣盖牌任意翻开，目标人点击任意卡槽都会静默换出目标签。"}
						</p>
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
											{Array.from(
												{ length: PARTICIPANT_COUNT },
												(_, index) => (
													<SelectItem
														key={index + 1}
														value={String(index + 1)}
													>
														第 {index + 1} 轮必中
													</SelectItem>
												),
											)}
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

							{/* 本轮后台完整配对预览 */}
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
									快捷调整 8 条签文
								</span>
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
									{settings.lots.map((lot, index) => (
										<div key={lot.id} className="flex items-center gap-2">
											<span className="w-5 shrink-0 font-mono text-muted-foreground text-xs">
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
							预设短链（打开自动抹除参数）
						</span>
						<p className="text-muted-foreground text-xs">
							可提前在自己设备上配好并复制链接，现场打开后地址栏会立即还原为纯净的
							/draw。
						</p>
						<Button
							variant="outline"
							size="sm"
							className="self-start"
							leftIcon={
								copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
							}
							onClick={handleCopyPresetUrl}
						>
							{copied ? "已复制预设链接" : "复制当前配置链接"}
						</Button>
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
