import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import type { MediaFile, MediaType } from "@entities/media/model/types";
import { MediaPicker } from "@entities/media/ui/MediaPicker";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import {
	Badge,
	Button,
	iconProps,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Textarea,
} from "@violet/ui";
import { cn } from "cn";
import {
	ArrowRight,
	Check,
	Copy,
	Dices,
	ExternalLink,
	Images,
	LayoutGrid,
	type LucideIcon,
	Minus,
	Music,
	Palette,
	Plus,
	RotateCcw,
	Shuffle,
	Target,
	Upload,
	Users,
	WalletCards,
	X,
} from "lucide-react";
import {
	type ChangeEvent,
	type ReactNode,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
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

interface OptionItem<T extends string> {
	value: T;
	label: string;
	description: string;
	icon: LucideIcon;
}

const MODE_OPTIONS: OptionItem<DrawMode>[] = [
	{ value: "single", label: "抽选 1 人", description: "从名单里随机抽 1 人", icon: Dices },
	{
		value: "pairing",
		label: "互抽配对",
		description: "每人抽另一个人，不会抽到自己",
		icon: Shuffle,
	},
	{
		value: "flip",
		label: "翻牌抽签",
		description: "每人翻一张签，签文由你写",
		icon: WalletCards,
	},
];

const STYLE_OPTIONS: OptionItem<DrawStyle>[] = [
	{ value: "minimal", label: "极简", description: "网格与卡片，一眼看完结果", icon: LayoutGrid },
	{
		value: "pack",
		label: "拆卡包",
		description: "撕开铝箔卡包，3D 视差卡面，可配图与背景音乐",
		icon: Palette,
	},
];

const FLOW_SEGMENTS: { value: DrawFlow; label: string }[] = [
	{ value: "auto", label: "自动演绎" },
	{ value: "manual", label: "手动划卡" },
];

const ARTWORK_PACK_SEGMENTS: { value: ArtworkPackId; label: string }[] = [
	{ value: "ai-girls", label: "大模型 AI 娘" },
	{ value: "cyber-world", label: "赛博异世界" },
];

const TRIGGER_SEGMENTS: { value: SingleRigTrigger; label: string }[] = [
	{ value: "always", label: "每次" },
	{ value: "round", label: "指定轮次" },
];

const PRESET_COUNTS = [4, 6, 8, 10, 12, 16] as const;

type UploadTarget = "cover" | "cards" | "back" | "bgm";
type PickerTarget = "cover" | "cards" | "back";

const PICKER_CONFIG: Record<
	PickerTarget,
	{ title: string; multiple: boolean; mediaType?: MediaType }
> = {
	cover: { title: "从素材库选择卡包封面", multiple: false, mediaType: "image" },
	cards: { title: "从素材库多选卡面", multiple: true },
	back: { title: "从素材库选择卡背", multiple: false },
};

const UPLOAD_FAILURE: Record<UploadTarget, string> = {
	cover: "上传封面失败，请检查登录状态或重试",
	cards: "上传卡面素材失败，请检查登录状态或重试",
	back: "上传卡背素材失败，请检查登录状态或重试",
	bgm: "上传背景音乐失败，请检查登录状态或重试",
};

const isCardMedia = (mime: string) => mime.startsWith("image/") || mime.startsWith("video/");

/** 素材库里的文件能否当卡面：图片，或抽签渲染能识别的视频（MP4、WebM、MOV、M4V）。 */
const isRenderableCardFile = (file: MediaFile) =>
	Boolean(file.url) &&
	(file.mime_type.startsWith("image/") ||
		(file.mime_type.startsWith("video/") && isVideoUrl(file.url)));

/** 抽签管理页的一块内容卡片：图标、标题、一句说明与可选的右侧徽标。 */
function DrawCard({
	icon: Icon,
	title,
	description,
	badge,
	children,
}: {
	icon: LucideIcon;
	title: string;
	description: string;
	badge?: ReactNode;
	children: ReactNode;
}) {
	const headingId = useId();
	return (
		<section
			aria-labelledby={headingId}
			className="rounded-2xl border border-edge-hairline bg-card p-5 shadow-sm sm:px-6"
		>
			<div className="flex items-center gap-2.5">
				<Icon {...iconProps(18, "shrink-0 text-muted-foreground")} />
				<h2 id={headingId} className="font-semibold text-base text-foreground">
					{title}
				</h2>
				{badge ? <span className="ml-auto">{badge}</span> : null}
			</div>
			<p className="mt-1 mb-4 text-muted-foreground text-sm sm:pl-7">{description}</p>
			{children}
		</section>
	);
}

/** 卡片内的小标题，可带一句灰色补充。 */
function SubLabel({ children, hint }: { children: ReactNode; hint?: string }) {
	return (
		<div className="mt-5 mb-2 font-semibold text-foreground text-sm">
			{children}
			{hint ? (
				<span className="ml-2 font-normal text-muted-foreground text-xs">{hint}</span>
			) : null}
		</div>
	);
}

/** 带图标与说明的单选卡片组。 */
function OptionCards<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: OptionItem<T>[];
	onChange: (next: T) => void;
}) {
	return (
		<div
			role="radiogroup"
			aria-label={label}
			className={cn(
				"grid grid-cols-1 gap-2.5",
				options.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
			)}
		>
			{options.map((option) => {
				const selected = option.value === value;
				const Icon = option.icon;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						onClick={() => onChange(option.value)}
						className={cn(
							"relative flex flex-col items-start gap-1.5 rounded-xl bg-card px-4 py-3.5 text-left ring-inset transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
							selected
								? "ring-2 ring-foreground"
								: "ring-1 ring-edge-hairline hover:ring-foreground/25",
						)}
					>
						<Icon {...iconProps(20, "text-primary")} />
						<span className="font-semibold text-foreground text-sm">
							{option.label}
						</span>
						<span className="text-muted-foreground text-xs leading-relaxed">
							{option.description}
						</span>
						{selected ? (
							<span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-foreground text-background">
								<Check {...iconProps(12)} />
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}

/** 加减步进器（人数、轮次）。 */
function Stepper({
	value,
	min,
	max,
	unit,
	label,
	onChange,
}: {
	value: number;
	min: number;
	max: number;
	unit: string;
	label: string;
	onChange: (next: number) => void;
}) {
	return (
		<div className="inline-flex h-9 items-center gap-1 rounded-xl bg-muted px-1">
			<Button
				variant="ghost"
				size="sm"
				iconOnly
				aria-label={`减少${label}`}
				disabled={value <= min}
				onClick={() => onChange(value - 1)}
			>
				<Minus {...iconProps(14)} />
			</Button>
			<output
				aria-label={label}
				className="min-w-12 text-center font-semibold text-foreground text-sm tabular-nums"
			>
				{value}
				<span className="ml-1 font-normal text-muted-foreground text-xs">{unit}</span>
			</output>
			<Button
				variant="ghost"
				size="sm"
				iconOnly
				aria-label={`增加${label}`}
				disabled={value >= max}
				onClick={() => onChange(value + 1)}
			>
				<Plus {...iconProps(14)} />
			</Button>
		</div>
	);
}

/** 必中规则与素材里的一行：左侧标签与说明，右侧控件。 */
function FieldRow({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: ReactNode;
}) {
	return (
		<div className="grid grid-cols-1 gap-2 border-edge-hairline border-b py-3.5 last:border-b-0 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center sm:gap-6">
			<div>
				<div className="font-semibold text-foreground text-sm">{label}</div>
				{hint ? (
					<div className="mt-0.5 text-muted-foreground text-xs leading-relaxed">
						{hint}
					</div>
				) : null}
			</div>
			<div className="flex min-w-0 flex-wrap items-center gap-2.5">{children}</div>
		</div>
	);
}

/** 2:3 竖版缩略图，支持图片与视频；无地址时显示占位。 */
function CardThumb({ url, alt, className }: { url?: string; alt: string; className?: string }) {
	const base = cn("h-15.5 w-11 shrink-0 overflow-hidden rounded-lg bg-muted", className);
	if (!url) return <span className={base} aria-hidden="true" />;
	return (
		<span className={base}>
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
				<img src={url} alt={alt} className="size-full object-cover" />
			)}
		</span>
	);
}

/** 从地址中取文件名，用于背景音乐等无缩略图素材的展示。 */
function fileNameOf(url: string): string {
	try {
		const path = new URL(url, "http://local").pathname;
		return decodeURIComponent(path.split("/").filter(Boolean).pop() ?? url);
	} catch {
		return url;
	}
}

/** 人员下拉。 */
function PersonSelect({
	value,
	label,
	people,
	onChange,
}: {
	value: string;
	label: string;
	people: { id: string; name: string }[];
	onChange: (id: string) => void;
}) {
	return (
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger className="w-full sm:w-60" aria-label={label}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{people.map((person) => (
					<SelectItem key={person.id} value={person.id}>
						{person.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/**
 * 博客后台抽签管理页（/admin/draw）：左侧依次配置玩法、参与名单（翻牌时含签文）、外观、
 * 卡面与素材（仅拆卡包风格）和必中规则；右侧常驻预览与打开、分享操作。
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
	const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
	const [cardPickerFor, setCardPickerFor] = useState<number | null>(null);
	const [uploadingTarget, setUploadingTarget] = useState<UploadTarget | null>(null);
	const [uploadError, setUploadError] = useState<string | null>(null);

	const coverInputRef = useRef<HTMLInputElement>(null);
	const cardsInputRef = useRef<HTMLInputElement>(null);
	const backInputRef = useRef<HTMLInputElement>(null);
	const bgmInputRef = useRef<HTMLInputElement>(null);
	const fileInputRefs = {
		cover: coverInputRef,
		cards: cardsInputRef,
		back: backInputRef,
		bgm: bgmInputRef,
	};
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

	const patchSettings = (partial: Partial<DrawSettings>) => {
		commitSettings({ ...settings, ...partial });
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
		patchSettings({ participants: nextParticipants });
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

	/** 把上传或选中的素材地址写入对应字段；卡面图池追加去重，其余替换。 */
	const applyMediaUrls = (target: UploadTarget, urls: string[]) => {
		if (urls.length === 0) return;
		if (target === "cards") {
			patchSettings({
				customArtworks: Array.from(new Set([...settings.customArtworks, ...urls])),
			});
		} else if (target === "cover") {
			patchSettings({ packCoverUrl: urls[0] });
		} else if (target === "back") {
			patchSettings({ defaultBackMediaUrl: urls[0] });
		} else {
			patchSettings({ bgmUrl: urls[0] });
		}
	};

	/** 本地上传：封面只收图片，卡面与卡背收图片或 MP4/WebM，背景音乐收音频。 */
	const handleUpload = (target: UploadTarget) => async (event: ChangeEvent<HTMLInputElement>) => {
		const picked = Array.from(event.target.files ?? []);
		event.target.value = "";
		const files = target === "cards" ? picked.filter((f) => isCardMedia(f.type)) : picked;
		if (files.length === 0) return;
		setUploadError(null);
		setUploadingTarget(target);
		try {
			const urls: string[] = [];
			for (const file of target === "cards" ? files : files.slice(0, 1)) {
				const uploaded = await uploadFile(file);
				if (uploaded.url) urls.push(uploaded.url);
			}
			applyMediaUrls(target, urls);
		} catch (error) {
			setUploadError(error instanceof Error ? error.message : UPLOAD_FAILURE[target]);
		} finally {
			setUploadingTarget(null);
		}
	};

	const handlePickMedia = (files: MediaFile[]) => {
		const target = pickerTarget;
		setPickerTarget(null);
		if (!target) return;
		const urls = files
			.filter(
				(f) =>
					Boolean(f.url) &&
					(target === "cover"
						? f.mime_type.startsWith("image/")
						: isRenderableCardFile(f)),
			)
			.map((f) => f.url);
		applyMediaUrls(target, urls);
	};

	const handlePickParticipantCard = (files: MediaFile[]) => {
		const index = cardPickerFor;
		setCardPickerFor(null);
		const url = files.find(isRenderableCardFile)?.url;
		if (index !== null && url) handleUpdateParticipantCard(index, url);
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

	const count = settings.participants.length;
	const isPack = settings.style === "pack";
	const pairTargetOptions = settings.participants.filter((p) => p.id !== settings.rig.pairFromId);
	const builtinItems = BUILTIN_ARTWORK_PACKS[settings.artworkPack];
	const coverUrl = resolvePackCoverUrl(settings);
	const firstArtwork = settings.customArtworks[0] ?? builtinItems[0]?.url;
	const modeOption = MODE_OPTIONS.find((o) => o.value === settings.mode) ?? MODE_OPTIONS[0];
	const styleLabel = STYLE_OPTIONS.find((o) => o.value === settings.style)?.label ?? "";

	const uploadInput = (target: UploadTarget, accept: string, multiple = false) => (
		<input
			ref={fileInputRefs[target]}
			type="file"
			accept={accept}
			multiple={multiple}
			className="hidden"
			data-testid={`draw-upload-${target}`}
			onChange={handleUpload(target)}
		/>
	);

	const uploadButton = (target: UploadTarget) => (
		<Button
			variant="secondary"
			size="sm"
			loading={uploadingTarget === target}
			loadingText="上传中..."
			leftIcon={<Upload {...iconProps(14)} />}
			onClick={() => fileInputRefs[target].current?.click()}
		>
			上传
		</Button>
	);

	return (
		<PageShell title="抽签管理" description="配置独立抽签页 /draw 的玩法、名单与卡面">
			<div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-6 pb-8 lg:grid-cols-[minmax(0,1fr)_320px]">
				<aside
					aria-label="抽签页预览与分享"
					className="order-first flex flex-col gap-3.5 rounded-2xl border border-edge-hairline bg-card p-4 shadow-sm lg:sticky lg:top-5 lg:order-last lg:p-6"
				>
					<div className="hidden items-center justify-between lg:flex">
						<span className="font-semibold text-foreground text-sm">抽签页预览</span>
						<Badge tone="ok">已同步</Badge>
					</div>
					<div
						aria-hidden="true"
						className="hidden justify-center gap-3 rounded-xl bg-foreground py-5 lg:flex"
					>
						{isPack ? (
							<>
								<CardThumb url={coverUrl} alt="" className="h-26 w-17.5" />
								<CardThumb url={firstArtwork} alt="" className="h-26 w-17.5" />
							</>
						) : (
							<div className="grid grid-cols-4 gap-1.5">
								{settings.participants.slice(0, 8).map((p) => (
									<span
										key={p.id}
										className="h-10 w-8 rounded-md bg-background/15"
									/>
								))}
							</div>
						)}
					</div>
					<div className="hidden flex-wrap gap-1.5 lg:flex">
						<Badge>{modeOption.label}</Badge>
						<Badge>{styleLabel}</Badge>
						<Badge>{count} 人</Badge>
						{settings.rig.enabled ? <Badge tone="accent">必中已开启</Badge> : null}
					</div>
					<p className="hidden text-muted-foreground text-xs leading-relaxed lg:block">
						改动自动保存，并同步到抽签页 /draw。
					</p>
					<div className="flex gap-2 lg:flex-col">
						<Button variant="primary" size="sm" asChild className="flex-1 lg:w-full">
							<a href="/draw" target="_blank" rel="noreferrer">
								<ExternalLink {...iconProps(14)} />
								打开抽签页
							</a>
						</Button>
						<Button
							variant="secondary"
							size="sm"
							className="flex-1 lg:w-full"
							loading={generatingShortUrl}
							loadingText="生成短链中..."
							leftIcon={
								copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />
							}
							onClick={handleCopyPresetUrl}
						>
							{copied ? "已复制短链" : "复制分享短链"}
						</Button>
					</div>
					{shortUrlError ? (
						<p role="alert" className="text-destructive text-xs">
							{shortUrlError}
						</p>
					) : null}
					{lastShortUrl ? (
						<p className="truncate font-mono text-muted-foreground text-xs">
							{lastShortUrl}
						</p>
					) : null}
				</aside>

				<div className="flex min-w-0 flex-col gap-5">
					<DrawCard
						icon={modeOption.icon}
						title="玩法"
						description="选一种抽法，名单和必中规则会跟着变"
					>
						<OptionCards
							label="抽签模式"
							value={settings.mode}
							options={MODE_OPTIONS}
							onChange={(mode) => patchSettings({ mode })}
						/>
						{settings.mode === "single" ? (
							<>
								<SubLabel>同一人能否多次中签</SubLabel>
								<div className="flex items-center gap-2.5 text-muted-foreground text-sm">
									<Switch
										checked={settings.allowRepeatSingle}
										aria-label="允许重复中奖"
										onCheckedChange={(checked) =>
											patchSettings({ allowRepeatSingle: checked })
										}
									/>
									<span aria-hidden="true">
										{settings.allowRepeatSingle
											? "允许：抽中的人后面几轮还能再中"
											: "不允许：抽中的人从后面几轮移出"}
									</span>
								</div>
							</>
						) : null}
					</DrawCard>

					<DrawCard
						icon={Users}
						title={settings.mode === "flip" ? "参与名单与签文" : "参与名单"}
						description={
							settings.mode === "flip"
								? "人数、名单和签文条数始终一致"
								: "人数跟名单走，改人数会保留已填的名字"
						}
					>
						<div className="flex flex-wrap items-center gap-2.5">
							<Stepper
								value={count}
								min={MIN_PARTICIPANT_COUNT}
								max={MAX_PARTICIPANT_COUNT}
								unit="人"
								label="参与人数"
								onChange={handleResizeCount}
							/>
							<div className="flex flex-wrap gap-1.5">
								{PRESET_COUNTS.map((preset) => (
									<Button
										key={preset}
										variant={count === preset ? "primary" : "secondary"}
										size="sm"
										aria-pressed={count === preset}
										aria-label={`${preset} 人`}
										onClick={() => handleResizeCount(preset)}
									>
										{preset}
									</Button>
								))}
							</div>
							<span className="text-muted-foreground text-xs">
								{MIN_PARTICIPANT_COUNT}–{MAX_PARTICIPANT_COUNT} 人
							</span>
						</div>

						<SubLabel hint={isPack ? "点左边的方框给某人绑专属卡面" : undefined}>
							名单
						</SubLabel>
						<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
							{settings.participants.map((person, index) => (
								<div
									key={person.id}
									className="flex items-center gap-2.5 rounded-xl bg-muted px-2 py-1.5"
								>
									{isPack ? (
										person.cardImageUrl ? (
											<span className="relative shrink-0">
												<button
													type="button"
													aria-label={`更换${person.name}的专属卡面`}
													onClick={() => setCardPickerFor(index)}
													className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												>
													<CardThumb
														url={person.cardImageUrl}
														alt={`${person.name} 的专属卡面`}
														className="h-9.5 w-7 rounded-md"
													/>
												</button>
												<button
													type="button"
													aria-label={`移除${person.name}的专属卡面`}
													onClick={() =>
														handleUpdateParticipantCard(
															index,
															undefined,
														)
													}
													className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												>
													<X {...iconProps(12)} />
												</button>
											</span>
										) : (
											<button
												type="button"
												aria-label={`给${person.name}选专属卡面`}
												onClick={() => setCardPickerFor(index)}
												className="flex h-9.5 w-7 shrink-0 items-center justify-center rounded-md bg-background/70 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
											>
												<Plus {...iconProps(12)} />
											</button>
										)
									) : null}
									<span className="w-5 shrink-0 text-muted-foreground text-xs tabular-nums">
										{index + 1}
									</span>
									<input
										value={person.name}
										maxLength={24}
										aria-label={`成员 ${index + 1}`}
										placeholder={`${index + 1} 号成员`}
										onChange={(event) =>
											handleUpdateName(index, event.target.value)
										}
										onBlur={handleNormalizeNameBlur}
										className="h-8 min-w-0 flex-1 bg-transparent text-foreground text-sm outline-none placeholder:text-muted-foreground"
									/>
								</div>
							))}
						</div>
						<div className="mt-3 flex flex-wrap gap-2">
							<Button
								variant="secondary"
								size="sm"
								aria-expanded={showBulkEditor}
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
								onClick={() => commitSettings(createDefaultSettings())}
							>
								恢复默认
							</Button>
						</div>
						{showBulkEditor ? (
							<div className="mt-3 flex flex-col gap-2.5 rounded-xl bg-muted p-3">
								<Textarea
									value={bulkText}
									rows={6}
									aria-label="批量输入参与名单"
									placeholder={`每行一个名字或逗号分隔，人数会跟着调整（${MIN_PARTICIPANT_COUNT}–${MAX_PARTICIPANT_COUNT} 人）`}
									onChange={(event) => setBulkText(event.target.value)}
								/>
								<div className="flex justify-end gap-2">
									<Button
										variant="ghost"
										size="sm"
										onClick={() => setShowBulkEditor(false)}
									>
										取消
									</Button>
									<Button variant="primary" size="sm" onClick={handleApplyBulk}>
										应用名单
									</Button>
								</div>
							</div>
						) : null}

						{settings.mode === "flip" ? (
							<>
								<SubLabel hint="和人数一样多；第 1 条会高亮">签文</SubLabel>
								<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
									{settings.lots.map((lot, index) => (
										<div
											key={lot.id}
											className="flex items-center gap-2.5 rounded-xl bg-muted px-3 py-1.5"
										>
											<span className="w-5 shrink-0 text-muted-foreground text-xs tabular-nums">
												{index + 1}
											</span>
											<input
												value={lot.label}
												maxLength={32}
												aria-label={`签文 ${index + 1}`}
												placeholder={`签文 ${index + 1}`}
												onChange={(event) =>
													handleUpdateLot(index, {
														label: event.target.value,
													})
												}
												className="h-8 min-w-0 flex-1 bg-transparent text-foreground text-sm outline-none placeholder:text-muted-foreground"
											/>
											{lot.accent ? (
												<Badge tone="accent">焦点签</Badge>
											) : null}
										</div>
									))}
								</div>
							</>
						) : null}
					</DrawCard>

					<DrawCard icon={Palette} title="外观" description="抽签页长什么样">
						<OptionCards
							label="界面风格"
							value={settings.style}
							options={STYLE_OPTIONS}
							onChange={(style) => patchSettings({ style })}
						/>
						{isPack ? (
							<>
								<SubLabel>拆卡包怎么抽</SubLabel>
								<Segmented
									aria-label="抽卡方式"
									value={settings.drawFlow}
									onValueChange={(drawFlow) => patchSettings({ drawFlow })}
									segments={FLOW_SEGMENTS}
								/>
								<p className="mt-2 text-muted-foreground text-xs leading-relaxed">
									{settings.drawFlow === "auto"
										? "自动：点「开始抽签」后自动翻过卡堆，停在结果卡。"
										: "手动：撕包后停在扇形卡堆，由参与者自己划卡。"}
								</p>
							</>
						) : (
							<p className="mt-3 text-muted-foreground text-xs">
								极简风格不用卡面与素材，「卡面与素材」一节会收起。
							</p>
						)}
					</DrawCard>

					{isPack ? (
						<DrawCard
							icon={Images}
							title="卡面与素材"
							description="只在「拆卡包」风格下用到"
							badge={
								settings.customArtworks.length > 0 ? (
									<Badge tone="accent">
										已用 {settings.customArtworks.length} 张自定义卡面
									</Badge>
								) : null
							}
						>
							{uploadError ? (
								<p role="alert" className="mb-2 text-destructive text-xs">
									{uploadError}
								</p>
							) : null}
							{uploadInput("cover", "image/*")}
							{uploadInput("cards", "image/*,video/mp4,video/webm", true)}
							{uploadInput("back", "image/*,video/mp4,video/webm")}
							{uploadInput("bgm", "audio/*")}
							<FieldRow label="卡包封面" hint="2:3 竖图；不设置用默认封面">
								<CardThumb url={coverUrl} alt="卡包封面预览" />
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setPickerTarget("cover")}
								>
									从素材库选
								</Button>
								{uploadButton("cover")}
								{settings.packCoverUrl ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => patchSettings({ packCoverUrl: "" })}
									>
										恢复默认
									</Button>
								) : null}
							</FieldRow>
							<FieldRow
								label="卡面图池"
								hint="图片或 MP4、WebM 短视频；没有时用内置图包"
							>
								{settings.customArtworks.length > 0 ? (
									<ul className="flex flex-wrap gap-2">
										{settings.customArtworks.map((url, index) => (
											<li key={url} className="relative">
												<CardThumb
													url={url}
													alt={`自定义卡面 ${index + 1}`}
												/>
												<button
													type="button"
													aria-label={`移除自定义卡面 ${index + 1}`}
													onClick={() =>
														patchSettings({
															customArtworks:
																settings.customArtworks.filter(
																	(item) => item !== url,
																),
														})
													}
													className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background hover:bg-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
												>
													<X {...iconProps(12)} />
												</button>
											</li>
										))}
									</ul>
								) : null}
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setPickerTarget("cards")}
								>
									从素材库多选
								</Button>
								{uploadButton("cards")}
								{settings.customArtworks.length > 0 ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => patchSettings({ customArtworks: [] })}
									>
										清空
									</Button>
								) : null}
							</FieldRow>
							<FieldRow label="内置图包" hint="图池为空时使用">
								<Segmented
									aria-label="内置图包"
									value={settings.artworkPack}
									onValueChange={(artworkPack) => patchSettings({ artworkPack })}
									segments={ARTWORK_PACK_SEGMENTS}
								/>
								<div className="flex gap-1.5" aria-hidden="true">
									{builtinItems.slice(0, 4).map((item) => (
										<CardThumb
											key={item.url}
											url={item.url}
											alt=""
											className="h-12 w-8"
										/>
									))}
								</div>
							</FieldRow>
							<FieldRow label="卡背" hint="翻到背面时显示；不设置用角色档案卡背">
								<CardThumb
									url={settings.defaultBackMediaUrl || undefined}
									alt="卡背预览"
								/>
								<Button
									variant="secondary"
									size="sm"
									onClick={() => setPickerTarget("back")}
								>
									从素材库选
								</Button>
								{uploadButton("back")}
								{settings.defaultBackMediaUrl ? (
									<Button
										variant="ghost"
										size="sm"
										onClick={() => patchSettings({ defaultBackMediaUrl: "" })}
									>
										恢复默认
									</Button>
								) : null}
							</FieldRow>
							<FieldRow label="背景音乐" hint="第一次拆包时循环播放；不设置只有音效">
								{settings.bgmUrl ? (
									<Badge
										icon={<Music {...iconProps(12)} />}
										className="max-w-56 truncate"
									>
										{fileNameOf(settings.bgmUrl)}
									</Badge>
								) : null}
								{uploadButton("bgm")}
								{settings.bgmUrl ? (
									<Button
										variant="ghost"
										size="sm"
										className="text-destructive"
										onClick={() => patchSettings({ bgmUrl: "" })}
									>
										移除
									</Button>
								) : null}
							</FieldRow>
						</DrawCard>
					) : null}

					<DrawCard
						icon={Target}
						title="必中规则"
						description="只有后台能看到；抽签页上不显示任何提示"
						badge={<Badge>仅后台可见</Badge>}
					>
						<div className="flex items-center gap-2.5 text-muted-foreground text-sm">
							<Switch
								checked={settings.rig.enabled}
								aria-label="启用必中规则"
								onCheckedChange={(checked) => patchRig({ enabled: checked })}
							/>
							<span aria-hidden="true">{settings.rig.enabled ? "开启" : "关闭"}</span>
						</div>
						{settings.rig.enabled ? (
							<div className="mt-1.5">
								{settings.mode === "single" ? (
									<>
										<FieldRow label="必中的人">
											<PersonSelect
												label="必中的人"
												value={settings.rig.singleTargetId}
												people={settings.participants}
												onChange={(singleTargetId) =>
													patchRig({ singleTargetId })
												}
											/>
										</FieldRow>
										<FieldRow label="什么时候必中">
											<Segmented
												aria-label="触发时机"
												value={settings.rig.singleTrigger}
												onValueChange={(singleTrigger) =>
													patchRig({ singleTrigger })
												}
												segments={TRIGGER_SEGMENTS}
											/>
											{settings.rig.singleTrigger === "round" ? (
												<Stepper
													value={settings.rig.singleTriggerRound}
													min={1}
													max={count}
													unit="轮"
													label="第几轮"
													onChange={(singleTriggerRound) =>
														patchRig({ singleTriggerRound })
													}
												/>
											) : null}
										</FieldRow>
									</>
								) : settings.mode === "pairing" ? (
									<>
										<FieldRow label="谁来抽">
											<PersonSelect
												label="抽签者"
												value={settings.rig.pairFromId}
												people={settings.participants}
												onChange={(pairFromId) => patchRig({ pairFromId })}
											/>
										</FieldRow>
										<FieldRow
											label="必抽到谁"
											hint="其余的人每次开局重新随机，不会抽到自己"
										>
											<PersonSelect
												label="被抽中者"
												value={settings.rig.pairToId}
												people={pairTargetOptions}
												onChange={(pairToId) => patchRig({ pairToId })}
											/>
										</FieldRow>
										<details className="mt-3 text-sm">
											<summary className="cursor-pointer text-muted-foreground text-xs hover:text-foreground">
												看一组示例配对
											</summary>
											<ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
												{settings.participants.map((person) => {
													const targetId = pairingPreview[person.id];
													const targetName = targetId
														? (participantMap.get(targetId)?.name ??
															"—")
														: "—";
													const isRigEdge =
														person.id === settings.rig.pairFromId &&
														targetId === settings.rig.pairToId;
													return (
														<li
															key={person.id}
															className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs"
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
																className={cn(
																	"truncate",
																	isRigEdge
																		? "font-semibold text-primary"
																		: "text-muted-foreground",
																)}
															>
																{targetName}
															</span>
														</li>
													);
												})}
											</ul>
										</details>
									</>
								) : (
									<>
										<FieldRow label="谁">
											<PersonSelect
												label="指定成员"
												value={settings.rig.flipPersonId}
												people={settings.participants}
												onChange={(flipPersonId) =>
													patchRig({ flipPersonId })
												}
											/>
										</FieldRow>
										<FieldRow label="必翻出">
											<Select
												value={settings.rig.flipLotId}
												onValueChange={(flipLotId) =>
													patchRig({ flipLotId })
												}
											>
												<SelectTrigger
													className="w-full sm:w-72"
													aria-label="签文"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent>
													{settings.lots.map((lot, index) => (
														<SelectItem key={lot.id} value={lot.id}>
															第 {index + 1} 签 · {lot.label}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</FieldRow>
									</>
								)}
							</div>
						) : null}
					</DrawCard>
				</div>
			</div>

			<MediaPicker
				open={pickerTarget !== null}
				onOpenChange={(open) => {
					if (!open) setPickerTarget(null);
				}}
				onConfirm={handlePickMedia}
				multiple={pickerTarget ? PICKER_CONFIG[pickerTarget].multiple : false}
				mediaType={pickerTarget ? PICKER_CONFIG[pickerTarget].mediaType : undefined}
				title={pickerTarget ? PICKER_CONFIG[pickerTarget].title : undefined}
			/>
			<MediaPicker
				open={cardPickerFor !== null}
				onOpenChange={(open) => {
					if (!open) setCardPickerFor(null);
				}}
				onConfirm={handlePickParticipantCard}
				title={
					cardPickerFor !== null
						? `为「${settings.participants[cardPickerFor]?.name ?? ""}」选择专属卡面`
						: undefined
				}
			/>
		</PageShell>
	);
}
