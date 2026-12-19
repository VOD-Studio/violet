import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import type { MediaFile } from "@entities/media/model/types";
import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import { MediaPicker } from "@entities/media/ui/MediaPicker";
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
	Film,
	Images,
	Minus,
	Music,
	Plus,
	RotateCcw,
	ShieldCheck,
	ShieldOff,
	Sparkles,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { buildShortPresetUrl, createDrawPreset } from "../api/client";
import { BUILTIN_ARTWORK_PACKS, isVideoUrl, resolvePackCoverUrl } from "../lib/card-scenes";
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
	copyTextToClipboard,
	loadDrawSettings,
	saveDrawSettings,
	subscribeDrawSettings,
} from "../model/storage";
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

const MODE_SEGMENTS: { value: DrawMode; label: string }[] = [
	{ value: "single", label: "抽选 1 人" },
	{ value: "pairing", label: "互抽配对" },
	{ value: "flip", label: "翻牌抽签" },
];

const STYLE_SEGMENTS: { value: DrawStyle; label: string }[] = [
	{ value: "minimal", label: "极简风格" },
	{ value: "pack", label: "拆卡包（3D 视差）" },
];

const FLOW_SEGMENTS: { value: DrawFlow; label: string }[] = [
	{ value: "auto", label: "自动抽卡演绎" },
	{ value: "manual", label: "手动划卡抽取" },
];

const ARTWORK_PACK_SEGMENTS: { value: ArtworkPackId; label: string }[] = [
	{ value: "ai-girls", label: "大模型 AI 娘" },
	{ value: "cyber-world", label: "赛博异世界" },
];

const TRIGGER_SEGMENTS: { value: SingleRigTrigger; label: string }[] = [
	{ value: "always", label: "每次必中" },
	{ value: "round", label: "指定轮次" },
];

const PRESET_COUNTS = [4, 6, 8, 10, 12, 16] as const;

/**
 * 博客后台抽签管理页（/admin/draw）：集中配置抽签玩法、参与人数、必中规则、
 * 卡包封面与自定义卡面图库（支持本地直接上传到博客媒体库或从素材库多选），
 * 变更自动保存并实时同步到 /draw 页面。
 */
export function AdminDrawPage() {
	const [settings, setSettings] = useState<DrawSettings>(() => loadDrawSettings());
	const [bulkText, setBulkText] = useState("");
	const [showBulkEditor, setShowBulkEditor] = useState(false);
	const [copied, setCopied] = useState(false);
	const [generatingShortUrl, setGeneratingShortUrl] = useState(false);
	const [lastShortUrl, setLastShortUrl] = useState<string | null>(null);
	const [shortUrlError, setShortUrlError] = useState<string | null>(null);
	const cachedShortRef = useRef<{ signature: string; code: string } | null>(null);
	const [cardPickerOpen, setCardPickerOpen] = useState(false);
	const [uploadingTarget, setUploadingTarget] = useState<
		"cover" | "cards" | "back" | "bgm" | null
	>(null);
	const [uploadError, setUploadError] = useState<string | null>(null);

	const coverFileInputRef = useRef<HTMLInputElement>(null);
	const cardsFileInputRef = useRef<HTMLInputElement>(null);
	const backMediaInputRef = useRef<HTMLInputElement>(null);
	const bgmFileInputRef = useRef<HTMLInputElement>(null);
	const { uploadFile } = useChunkedUpload({ purpose: "material" });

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

	const handleUpdateParticipantCard = (index: number, cardImageUrl: string | undefined) => {
		const nextParticipants = settings.participants.map((p, idx) =>
			idx === index ? { ...p, cardImageUrl } : p,
		);
		commitSettings({
			...settings,
			participants: nextParticipants,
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
				cardImageUrl: settings.participants[index]?.cardImageUrl,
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

	/** 本地上传单张图片并设为卡包封面。 */
	const handleUploadCoverFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setUploadError(null);
		setUploadingTarget("cover");
		try {
			const uploaded = await uploadFile(file);
			commitSettings({ ...settings, packCoverUrl: uploaded.url });
		} catch (error) {
			setUploadError(
				error instanceof Error ? error.message : "上传封面失败，请检查登录状态或重试",
			);
		} finally {
			setUploadingTarget(null);
		}
	};

	/** 本地批量上传图片或 MP4/WebM 动态视频并追加到自定义公共卡面素材池。 */
	const handleUploadCardFiles = async (event: ChangeEvent<HTMLInputElement>) => {
		const files = Array.from(event.target.files ?? []).filter(
			(f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
		);
		event.target.value = "";
		if (files.length === 0) return;
		setUploadError(null);
		setUploadingTarget("cards");
		try {
			const urls: string[] = [];
			for (const file of files) {
				const uploaded = await uploadFile(file);
				if (uploaded.url) urls.push(uploaded.url);
			}
			if (urls.length > 0) {
				const merged = Array.from(new Set([...settings.customArtworks, ...urls]));
				commitSettings({ ...settings, customArtworks: merged });
			}
		} catch (error) {
			setUploadError(
				error instanceof Error ? error.message : "上传卡面素材失败，请检查登录状态或重试",
			);
		} finally {
			setUploadingTarget(null);
		}
	};

	/** 本地上传卡片背面翻转素材（图片或 MP4/WebM 循环视频）。 */
	const handleUploadBackMedia = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setUploadError(null);
		setUploadingTarget("back");
		try {
			const uploaded = await uploadFile(file);
			commitSettings({ ...settings, defaultBackMediaUrl: uploaded.url });
		} catch (error) {
			setUploadError(
				error instanceof Error ? error.message : "上传卡背素材失败，请检查登录状态或重试",
			);
		} finally {
			setUploadingTarget(null);
		}
	};

	/** 本地上传抽卡剧场背景音乐（MP3 / OGG / WAV）。 */
	const handleUploadBgmFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		setUploadError(null);
		setUploadingTarget("bgm");
		try {
			const uploaded = await uploadFile(file);
			commitSettings({ ...settings, bgmUrl: uploaded.url });
		} catch (error) {
			setUploadError(
				error instanceof Error ? error.message : "上传背景音乐失败，请检查登录状态或重试",
			);
		} finally {
			setUploadingTarget(null);
		}
	};

	/** 从博客素材库多选图片追加到自定义公共卡面图池。 */
	const handlePickMediaCards = (files: MediaFile[]) => {
		const urls = files
			.filter((f) => f.mime_type.startsWith("image/") && f.url)
			.map((f) => f.url);
		if (urls.length > 0) {
			const merged = Array.from(new Set([...settings.customArtworks, ...urls]));
			commitSettings({ ...settings, customArtworks: merged });
		}
		setCardPickerOpen(false);
	};

	const handleRemoveCustomCard = (urlToRemove: string) => {
		commitSettings({
			...settings,
			customArtworks: settings.customArtworks.filter((url) => url !== urlToRemove),
		});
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
					: "生成短链失败，请确认已登录管理员且后端服务已启动",
			);
		} finally {
			setGeneratingShortUrl(false);
		}
	};

	const handleResetDefaults = () => {
		commitSettings(createDefaultSettings());
	};

	const participantMap = useMemo(
		() => new Map(settings.participants.map((p) => [p.id, p])),
		[settings.participants],
	);

	const pairingPreview = useMemo(
		() =>
			generatePairingPlan(
				settings.participants.map((p) => p.id),
				settings.rig,
			),
		[settings.participants, settings.rig],
	);

	const pairTargetOptions = settings.participants.filter((p) => p.id !== settings.rig.pairFromId);
	const effectiveCoverPreview = resolvePackCoverUrl(settings);
	const builtinItems = BUILTIN_ARTWORK_PACKS[settings.artworkPack];

	return (
		<PageShell
			title="抽签管理"
			description="配置抽签玩法、参与人数、必中规则与抽卡素材；修改后自动同步到独立抽签页 /draw。"
			action={
				<div className="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						loading={generatingShortUrl}
						loadingText="生成短链中..."
						leftIcon={
							copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
						}
						onClick={handleCopyPresetUrl}
					>
						{copied ? "已复制短链" : "复制分享短链"}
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
				{shortUrlError ? (
					<p className="rounded-xl border border-destructive/30 bg-destructive/8 px-4 py-2.5 text-destructive text-xs">
						{shortUrlError}
					</p>
				) : null}
				{lastShortUrl ? (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/35 px-4 py-2.5 text-xs">
						<span className="truncate font-mono text-foreground">{lastShortUrl}</span>
						<Button
							variant="ghost"
							size="sm"
							leftIcon={
								copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
							}
							onClick={handleCopyPresetUrl}
						>
							{copied ? "已复制" : "再次复制"}
						</Button>
					</div>
				) : null}
				{/* 卡片一：玩法、视觉风格与人数 */}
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
								? "潮玩铝箔撕卡包 + WebGL2 真分层 3D 视差卡 + 双面立体亚克力评级壳，支持自定义图片/视频与 BGM。"
								: "清爽极简的网格与卡片抽签体验，信息直观一目了然。"}
						</p>
					</div>

					{settings.style === "pack" ? (
						<div className="flex flex-col gap-2">
							<span className="font-medium text-foreground text-sm">
								拆卡包交互方式
							</span>
							<Segmented
								value={settings.drawFlow}
								onValueChange={(nextFlow) =>
									commitSettings({ ...settings, drawFlow: nextFlow })
								}
								segments={FLOW_SEGMENTS}
								block
							/>
							<p className="text-muted-foreground text-xs">
								{settings.drawFlow === "auto"
									? "自动抽卡：点击「开始抽签」或撕包后，自动以 3D 弧线依次翻过卡堆并定格最终评级卡。"
									: "手动抽卡：撕开盲包后停留在 3D 扇形卡堆，由参与者亲手左右划动或轻点翻切每一张卡。"}
							</p>
						</div>
					) : null}

					<Separator />

					<div className="flex flex-wrap items-center justify-between gap-4">
						<div className="flex flex-col gap-0.5">
							<span className="font-medium text-foreground text-sm">参与人数</span>
							<span className="text-muted-foreground text-xs">
								支持 {MIN_PARTICIPANT_COUNT} ~ {MAX_PARTICIPANT_COUNT}{" "}
								人，增减时保留已有姓名、专属卡面与签文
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

				{/* 卡片二：卡包封面与卡面素材管理（支持本地上传与博客素材库选择，不写死） */}
				<section className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<Images {...iconProps(16, "text-primary")} />
							<h2 className="font-semibold text-base text-foreground">
								卡包封面与卡面素材
							</h2>
						</div>
						<Badge tone={settings.customArtworks.length > 0 ? "accent" : "neutral"}>
							{settings.customArtworks.length > 0
								? `已启用 ${settings.customArtworks.length} 张自定义卡面`
								: `内置 · ${settings.artworkPack === "ai-girls" ? "大模型 AI 娘" : "赛博异世界"}`}
						</Badge>
					</div>

					{uploadError ? (
						<p className="rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2 text-destructive text-xs">
							{uploadError}
						</p>
					) : null}

					{/* 卡包封面上传与选择 */}
					<div className="flex flex-col gap-4 sm:flex-row sm:items-start">
						<AvatarPicker
							shape="square"
							sizeClassName="h-36 w-24"
							alt="卡包封面预览"
							pickerTitle="从素材库选择卡包封面"
							value={effectiveCoverPreview}
							onChange={(file) =>
								commitSettings({ ...settings, packCoverUrl: file?.url ?? "" })
							}
						/>
						<div className="flex flex-1 flex-col gap-2.5">
							<div className="flex flex-col gap-0.5">
								<span className="font-medium text-foreground text-sm">
									铝箔盲包封面图（推荐 2:3 竖图）
								</span>
								<span className="text-muted-foreground text-xs">
									点击左侧预览可从博客素材库挑选，也可直接本地上传新图或填入图片地址。
								</span>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<input
									ref={coverFileInputRef}
									type="file"
									accept="image/*"
									className="hidden"
									onChange={handleUploadCoverFile}
								/>
								<Button
									variant="outline"
									size="sm"
									loading={uploadingTarget === "cover"}
									loadingText="上传中..."
									leftIcon={<Upload {...iconProps(14)} />}
									onClick={() => coverFileInputRef.current?.click()}
								>
									本地上传封面
								</Button>
								{settings.packCoverUrl ? (
									<Button
										variant="ghost"
										size="sm"
										leftIcon={<RotateCcw {...iconProps(14)} />}
										onClick={() =>
											commitSettings({ ...settings, packCoverUrl: "" })
										}
									>
										恢复默认封面
									</Button>
								) : null}
							</div>
							<Input
								value={settings.packCoverUrl}
								placeholder="或粘贴封面图片 URL（留空则使用默认封面）"
								aria-label="自定义卡包封面 URL"
								onChange={(event) =>
									commitSettings({
										...settings,
										packCoverUrl: event.target.value,
									})
								}
							/>
						</div>
					</div>

					<Separator />

					{/* 自定义公共卡面图池（自由上传） */}
					<div className="flex flex-col gap-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex flex-col gap-0.5">
								<span className="font-medium text-foreground text-sm">
									自定义卡面素材池（支持图片与 MP4/WebM 动态活卡）
								</span>
								<span className="text-muted-foreground text-xs">
									上传自己的图片或短视频后，抽卡将优先从此处轮播；为空时自动使用下方内置真分层图包。
								</span>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								<input
									ref={cardsFileInputRef}
									type="file"
									accept="image/*,video/mp4,video/webm"
									multiple
									className="hidden"
									onChange={handleUploadCardFiles}
								/>
								<Button
									variant="outline"
									size="sm"
									loading={uploadingTarget === "cards"}
									loadingText="上传中..."
									leftIcon={<Upload {...iconProps(14)} />}
									onClick={() => cardsFileInputRef.current?.click()}
								>
									本地批量上传
								</Button>
								<Button
									variant="secondary"
									size="sm"
									leftIcon={<Images {...iconProps(14)} />}
									onClick={() => setCardPickerOpen(true)}
								>
									从素材库多选
								</Button>
								{settings.customArtworks.length > 0 ? (
									<Button
										variant="ghost"
										size="sm"
										leftIcon={<Trash2 {...iconProps(14)} />}
										onClick={() =>
											commitSettings({ ...settings, customArtworks: [] })
										}
									>
										清空自定义
									</Button>
								) : null}
							</div>
						</div>

						{settings.customArtworks.length > 0 ? (
							<div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
								{settings.customArtworks.map((url, index) => (
									<div
										key={url}
										className="group relative aspect-2/3 overflow-hidden rounded-xl border border-border/80 bg-muted/40"
									>
										{isVideoUrl(url) ? (
											<video
												src={url}
												muted
												loop
												autoPlay
												playsInline
												className="size-full object-cover"
											/>
										) : (
											<img
												src={url}
												alt={`自定义卡面 ${index + 1}`}
												className="size-full object-cover"
											/>
										)}
										<button
											type="button"
											aria-label={`移除自定义卡面 ${index + 1}`}
											onClick={() => handleRemoveCustomCard(url)}
											className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground/80 text-background opacity-90 transition-opacity hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
										>
											<X {...iconProps(12)} />
										</button>
									</div>
								))}
							</div>
						) : (
							<p className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-3 text-muted-foreground text-xs">
								暂未上传自定义卡面，当前使用下方内置图包（也可在底部「参与名单」中给单人绑定专属立绘）。
							</p>
						)}
					</div>

					<Separator />

					{/* 卡片翻转背面媒体与抽卡背景音乐（BGM） */}
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/20 p-4">
							<div className="flex items-center justify-between gap-2">
								<span className="flex items-center gap-1.5 font-medium text-foreground text-sm">
									<Film {...iconProps(14, "text-primary")} />
									背面翻转素材（视频 / 图片）
								</span>
								{settings.defaultBackMediaUrl ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() =>
											commitSettings({
												...settings,
												defaultBackMediaUrl: "",
											})
										}
									>
										恢复角色档案
									</Button>
								) : null}
							</div>
							<p className="text-muted-foreground text-xs">
								卡片翻转 180°
								后自动播放循环视频或显示自定义卡背；留空默认展示精致角色档案卡背。
							</p>
							<div className="flex items-center gap-2">
								<input
									ref={backMediaInputRef}
									type="file"
									accept="image/*,video/mp4,video/webm"
									className="hidden"
									onChange={handleUploadBackMedia}
								/>
								<Button
									variant="outline"
									size="sm"
									loading={uploadingTarget === "back"}
									loadingText="上传中..."
									leftIcon={<Upload {...iconProps(14)} />}
									onClick={() => backMediaInputRef.current?.click()}
								>
									上传背面图/视频
								</Button>
							</div>
							<Input
								value={settings.defaultBackMediaUrl}
								placeholder="或粘贴背面图片 / MP4 / WebM 地址"
								aria-label="背面翻转素材 URL"
								onChange={(event) =>
									commitSettings({
										...settings,
										defaultBackMediaUrl: event.target.value,
									})
								}
							/>
						</div>

						<div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/20 p-4">
							<div className="flex items-center justify-between gap-2">
								<span className="flex items-center gap-1.5 font-medium text-foreground text-sm">
									<Music {...iconProps(14, "text-primary")} />
									抽卡背景音乐（BGM）
								</span>
								{settings.bgmUrl ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => commitSettings({ ...settings, bgmUrl: "" })}
									>
										清除 BGM
									</Button>
								) : null}
							</div>
							<p className="text-muted-foreground text-xs">
								首次拆包时自动循环播放，并与抽签页顶栏「音效/静音」按钮联动控制。
							</p>
							<div className="flex items-center gap-2">
								<input
									ref={bgmFileInputRef}
									type="file"
									accept="audio/*"
									className="hidden"
									onChange={handleUploadBgmFile}
								/>
								<Button
									variant="outline"
									size="sm"
									loading={uploadingTarget === "bgm"}
									loadingText="上传中..."
									leftIcon={<Upload {...iconProps(14)} />}
									onClick={() => bgmFileInputRef.current?.click()}
								>
									本地上传音频
								</Button>
							</div>
							<Input
								value={settings.bgmUrl}
								placeholder="或粘贴 MP3 / OGG 背景音乐 URL（留空仅播音效）"
								aria-label="抽卡背景音乐 URL"
								onChange={(event) =>
									commitSettings({
										...settings,
										bgmUrl: event.target.value,
									})
								}
							/>
						</div>
					</div>

					<Separator />

					{/* 内置精选图包切换与缩略图预览 */}
					<div className="flex flex-col gap-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="font-medium text-foreground text-sm">
								内置精选卡面图包
							</span>
							<Segmented
								value={settings.artworkPack}
								onValueChange={(nextPack) =>
									commitSettings({ ...settings, artworkPack: nextPack })
								}
								segments={ARTWORK_PACK_SEGMENTS}
								size="sm"
							/>
						</div>
						<div className="grid grid-cols-4 gap-2.5 sm:grid-cols-8">
							{builtinItems.map((item) => (
								<div key={item.url} className="flex flex-col gap-1">
									<div className="aspect-2/3 overflow-hidden rounded-xl border border-border/70 bg-muted/40">
										<img
											src={item.url}
											alt={item.label}
											className="size-full object-cover"
										/>
									</div>
									<span className="truncate text-center text-[11px] text-muted-foreground">
										{item.label}
									</span>
								</div>
							))}
						</div>
					</div>
				</section>

				{/* 卡片三：必中规则控制 */}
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

				{/* 卡片四：参与名单（支持给单人绑定专属卡面）与签文 */}
				<section className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 className="font-semibold text-base text-foreground">
								参与名单与专属卡面（{settings.participants.length} 人）
							</h2>
							<p className="text-muted-foreground text-xs">
								点击每位成员左侧缩略框可为其绑定专属抽卡立绘；留空则按图池自动分配。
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
								<AvatarPicker
									shape="square"
									compact
									sizeClassName="h-10 w-7"
									alt={`${person.name} 的专属卡面`}
									pickerTitle={`为「${person.name}」选择专属卡面`}
									value={person.cardImageUrl ?? ""}
									onChange={(file) =>
										handleUpdateParticipantCard(index, file?.url || undefined)
									}
								/>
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

			<MediaPicker
				open={cardPickerOpen}
				onOpenChange={setCardPickerOpen}
				onConfirm={handlePickMediaCards}
				multiple
				mediaType="image"
				title="从素材库多选卡面图片"
			/>
		</PageShell>
	);
}
