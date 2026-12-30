/**
 * 共享富文本输入：DOM 编辑、提及候选、图片任务与工具栏。
 * 最小表情显示列表、选择器和上传回调由业务宿主注入；不依赖实体或 feature。
 */

import {
	createImageUploadTask,
	type ImageUploadReference,
	type ImageUploadTask,
} from "@shared/lib/image-upload-task";
import type { InlineEmoji } from "@shared/lib/inline-emoji";
import {
	Button,
	filterMentionCandidates,
	iconProps,
	type MentionCandidate,
	MentionList,
	mentionOptionId,
	Popover,
} from "@violet/ui";
import { cn } from "cn";
import { Image as ImageIcon, Smile, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
	type ComponentProps,
	type FocusEvent,
	type ReactNode,
	type Ref,
	useCallback,
	useEffect,
	useId,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
} from "react";
import { SlashCommandList } from "./SlashCommandList";
import {
	filterSlashCommands,
	isCompleteSlashCommand,
	type SlashCommandCandidate,
	type SlashCommandQuery,
	slashCommandOptionId,
} from "./slash-command";
import { useFieldWrapped } from "./use-field-wrapped";
import { extractImageIds, type ImageNodeStatus, useRichTextInput } from "./use-rich-text-input";

/** 字段布局里与文字同行的图标钮：组件库输入框的圆钮槽（24px，悬停、聚焦环与禁用态都由它定义）。 */
const FIELD_ACTION_CLASS = "v-input-control__action";

/** 已上传图片与显示尺寸；上传任务本身由宿主管理。 */
export interface PictureInput {
	id?: string;
	url: string;
	width: number;
	height: number;
	size: number;
}

/** 供外部交互向输入区追加提及。 */
export interface RichTextInputHandle {
	/** 在草稿末尾追加候选内用户并聚焦；禁用或用户不在候选内时返回 false。 */
	appendMention: (userID: string) => boolean;
	/** 上传并插入图片，与粘贴图片走同一流程。 */
	attachImages: (files: File[]) => void;
	focus: () => void;
}

/** 共享编辑器属性；原生编辑、图片占位符与提及使用同一文字流。 */
export interface RichTextInputProps {
	ref?: Ref<RichTextInputHandle>;
	emojis?: readonly InlineEmoji[];
	active?: boolean;
	uploadFile: (
		file: File,
		options: { onProgress: (progress: { percent: number }) => void; signal: AbortSignal },
	) => Promise<{
		file_id: string;
		url: string;
		width?: number;
		height?: number;
	}>;
	renderEmojiPicker: (props: {
		onSelect: (emoji: InlineEmoji) => void;
		align: "start";
		closeOnSelect: boolean;
		disabled: boolean;
		trigger?: ReactNode;
	}) => ReactNode;
	value: string;
	onChange: (value: string) => void;
	onSubmit?: () => void;
	maxImages?: number;
	enableEmoji?: boolean;
	enableImage?: boolean;
	/** 图片是否作为行内节点插入光标处、与文字混排（默认 false：图片走独立缩略图行）。仅 chat 消费。 */
	inlineImages?: boolean;
	/**
	 * 布局模式：stacked=编辑区在上、工具栏在下（默认，评论/推文场景）；inline=图标与编辑区同行，复用组件库输入外壳（聊天场景）；
	 * field=图标、编辑区与 toolbarEnd 同行，外壳是组件库的输入字段，单行起、随内容增高（批注卡）
	 */
	layout?: "stacked" | "inline" | "field";
	/** 是否按 Enter 发送（Shift+Enter 换行） */
	submitOnEnter?: boolean;
	compact?: boolean;
	disabled?: boolean;
	autoFocus?: boolean;
	/** 编辑场景预填的已上传图片：以 done 态播种进内部图片状态，参与 onImagesChange 上报与占位符还原 */
	initialImages?: PictureInput[];
	/** 恢复尚未提交的上传任务；沿用本地占位符与进行中的请求，不重新上传。 */
	initialImageUploads?: ImageUploadReference[];
	placeholder?: string;
	resetNonce?: number;
	onImagesChange?: (images: PictureInput[]) => void;
	/** 上报全部上传并在正文中保留本地占位符；提交方须 retain 后再清空输入框。 */
	onImageUploadsChange?: (images: ImageUploadReference[]) => void;
	onUploadingChange?: (uploading: boolean) => void;
	/** @ 提及候选（全量成员，筛选在组件内做）；缺省或空数组时不启用提及 */
	mentionCandidates?: MentionCandidate[];
	/** 正文以 `/` 开头时提示的命令；缺省时不启用 */
	commandCandidates?: readonly SlashCommandCandidate[];
	/** 命令还在读取，先显示提示 */
	commandsLoading?: boolean;
	editorLabel?: string;
	toolbarEnd?: ReactNode;
	/** inline 布局里表情按钮的类名，消费方换尺寸和颜色用。 */
	emojiButtonClassName?: string;
	/** inline 输入容器顶部的宿主内容，不参与正文编辑。 */
	inlineHeader?: ReactNode;
	/**
	 * 盖住 inline 布局里的编辑区与图标，`toolbarEnd` 除外；编辑区保留草稿与高度，只是看不见。
	 * `keepFocus` 为 false 时编辑区同时不可操作。
	 */
	inlineOverlay?: { content: ReactNode; keepFocus: boolean };
	/** 仅 inline 布局使用；未提供时保留默认的表情、图片和末尾工具栏。 */
	renderInlineActions?: (actions: {
		attachImage: (() => void) | null;
		canAttachImage: boolean;
		startMention: (() => void) | null;
		emojiPicker: ReactNode;
	}) => { start: ReactNode; end: ReactNode };
	className?: string;
	inputClassName?: string;
}

interface ImageItem {
	id: string;
	previewUrl: string;
	progress: number;
	status: ImageNodeStatus;
	data?: PictureInput;
	task?: ImageUploadTask;
	release?: () => void;
}

/** 使用宿主提供的表情与上传能力编辑正文，统一管理提及、光标和行内图片。 */
export function RichTextInput({
	emojis,
	active: overlayActive = true,
	uploadFile,
	renderEmojiPicker,
	ref,
	value,
	onChange,
	onSubmit,
	maxImages = 10,
	enableEmoji = true,
	enableImage = false,
	inlineImages = false,
	layout = "stacked",
	submitOnEnter = false,
	compact = false,
	disabled = false,
	autoFocus = false,
	initialImages,
	initialImageUploads,
	placeholder = "写下你的评论…",
	resetNonce = 0,
	onImagesChange,
	onImageUploadsChange,
	onUploadingChange,
	mentionCandidates,
	commandCandidates,
	commandsLoading = false,
	editorLabel = "评论内容",
	toolbarEnd,
	emojiButtonClassName,
	inlineHeader,
	inlineOverlay,
	renderInlineActions,
	className,
	inputClassName,
}: RichTextInputProps) {
	const fileInputRef = useRef<HTMLInputElement>(null);
	const inlineRootRef = useRef<HTMLDivElement>(null);
	const inlinePanelRef = useRef<HTMLDivElement>(null);
	const [imageItems, setImageItems] = useState<ImageItem[]>(() => [
		...(initialImages ?? [])
			.filter((img): img is PictureInput & { id: string } => !!img.id)
			.map((img) => ({
				id: img.id,
				previewUrl: img.url,
				progress: 100,
				status: "done" as const,
				data: img,
			})),
		...(initialImageUploads ?? []).map(({ id, task }) => ({
			id,
			task,
			previewUrl: task.result?.url ?? task.previewURL,
			progress: task.progress,
			status: task.result ? ("done" as const) : ("uploading" as const),
			data: task.result,
		})),
	]);
	const imageItemsRef = useRef<ImageItem[]>(imageItems);
	imageItemsRef.current = imageItems;
	useEffect(
		() => () => {
			for (const item of imageItemsRef.current) {
				item.release?.();
				item.release = undefined;
			}
		},
		[],
	);

	// insertImage 来自下方 useRichTextInput，而 useRichTextInput 又需要引用本函数（onPasteFiles）
	// 构造 uploadFilesList——用 ref 打破这个循环依赖，本函数只在异步回调里读取，不影响其 deps。
	const insertImageRef = useRef<
		((id: string, url: string, status: ImageNodeStatus, replaceId?: string) => void) | null
	>(null);

	const uploadImage = useCallback(
		async ({ id, task }: ImageItem) => {
			if (!task) return;
			try {
				const result = await task.upload((progress) => {
					setImageItems((items) =>
						items.map((item) => (item.id === id ? { ...item, progress } : item)),
					);
				});
				if (!imageItemsRef.current.some((item) => item.id === id)) return;
				setImageItems((items) =>
					items.map((item) =>
						item.id === id
							? {
									...item,
									id: result.id,
									status: "done",
									progress: 100,
									data: result,
								}
							: item,
					),
				);
				if (inlineImages) insertImageRef.current?.(result.id, result.url, "done", id);
			} catch {
				if (!imageItemsRef.current.some((item) => item.id === id)) return;
				setImageItems((items) =>
					items.map((item) => (item.id === id ? { ...item, status: "error" } : item)),
				);
				if (inlineImages) insertImageRef.current?.(id, "", "error");
			}
		},
		[inlineImages],
	);

	const uploadFilesList = useCallback(
		async (files: File[]) => {
			if (!enableImage || disabled || files.length === 0) return;
			const remaining = maxImages - imageItemsRef.current.length;
			if (remaining <= 0) return;
			const toUpload = files.slice(0, remaining);

			const newItems: ImageItem[] = toUpload.map((file) => {
				const task = createImageUploadTask(file, async (source, report, signal) => {
					const result = await uploadFile(source, {
						onProgress: (progress) => report(progress.percent),
						signal,
					});
					return {
						id: result.file_id,
						url: result.url,
						width: result.width ?? 0,
						height: result.height ?? 0,
						size: source.size,
					};
				});
				return {
					id: crypto.randomUUID(),
					previewUrl: task.previewURL,
					progress: 0,
					status: "uploading",
					task,
					release: task.retain(),
				};
			});

			setImageItems((prev) => [...prev, ...newItems]);
			if (inlineImages) {
				for (const item of newItems) {
					insertImageRef.current?.(item.id, item.previewUrl, "uploading");
				}
			}

			for (const item of newItems) await uploadImage(item);
		},
		[disabled, enableImage, inlineImages, maxImages, uploadFile, uploadImage],
	);

	const handleRemoveImage = useCallback((id: string) => {
		setImageItems((prev) => {
			const item = prev.find((i) => i.id === id);
			if (item) item.release?.();
			return prev.filter((i) => i.id !== id);
		});
	}, []);

	const resolveImage = useCallback((id: string) => {
		const item = imageItemsRef.current.find((image) => image.id === id);
		return item?.data?.url ?? item?.previewUrl;
	}, []);

	const mentionEnabled = !!mentionCandidates?.length;
	const mentionListboxId = useId();
	const commandListboxId = useId();
	const [mentionQuery, setMentionQuery] = useState<string | null>(null);
	const [mentionIndex, setMentionIndex] = useState(0);
	const resolveMention = useCallback(
		(userID: string) => mentionCandidates?.find((item) => item.id === userID)?.displayName,
		[mentionCandidates],
	);
	// 查询词一变候选列表就变，高亮回到第一项；方向键改高亮时不触发 input，下标得以保留。
	const handleMentionQueryChange = useCallback((query: string | null) => {
		setMentionQuery(query);
		setMentionIndex(0);
	}, []);
	const [commandQuery, setCommandQuery] = useState<SlashCommandQuery | null>(null);
	const [commandIndex, setCommandIndex] = useState(0);
	const handleCommandQueryChange = useCallback((query: SlashCommandQuery | null) => {
		setCommandQuery(query);
		setCommandIndex(0);
	}, []);
	const {
		contentRef,
		focus,
		insertEmoji,
		insertImage,
		insertMention,
		insertCommand,
		refreshQueries,
		startMentionQuery,
		handleInput,
		handlePaste,
		handleKeyDown,
	} = useRichTextInput({
		emojis,
		value,
		onChange,
		onSubmit,
		disabled,
		submitOnEnter,
		includePendingImages: Boolean(onImageUploadsChange),
		onPasteFiles: enableImage ? uploadFilesList : undefined,
		resolveImage: inlineImages ? resolveImage : undefined,
		onImageRemove: inlineImages ? handleRemoveImage : undefined,
		resolveMention: mentionEnabled ? resolveMention : undefined,
		onMentionQueryChange: mentionEnabled ? handleMentionQueryChange : undefined,
		onCommandQueryChange: commandCandidates ? handleCommandQueryChange : undefined,
	});
	insertImageRef.current = insertImage;
	useImperativeHandle(
		ref,
		() => ({
			appendMention(userID) {
				const candidate = mentionCandidates?.find((item) => item.id === userID);
				if (disabled || !candidate) return false;
				focus();
				insertMention(candidate.id, candidate.username, candidate.displayName);
				return true;
			},
			attachImages: (files) => void uploadFilesList(files),
			focus,
		}),
		[disabled, focus, insertMention, mentionCandidates, uploadFilesList],
	);

	const mentionMatches = useMemo(() => {
		if (mentionQuery === null || !mentionCandidates?.length) return [];
		return filterMentionCandidates(mentionCandidates, mentionQuery);
	}, [mentionCandidates, mentionQuery]);

	const mentionOpen = mentionQuery !== null && mentionEnabled;
	const activeMentionOptionId = mentionMatches[mentionIndex]
		? mentionOptionId(mentionListboxId, mentionMatches[mentionIndex].id)
		: undefined;

	const selectMention = (candidate: MentionCandidate) => {
		insertMention(candidate.id, candidate.username, candidate.displayName);
		setMentionQuery(null);
	};

	const commandMatches = useMemo(
		() =>
			commandQuery && commandCandidates
				? filterSlashCommands(commandCandidates, commandQuery)
				: [],
		[commandCandidates, commandQuery],
	);
	// 没有匹配的命令时收起，以 / 开头的普通消息照常输入
	const commandOpen = commandQuery !== null && (commandsLoading || commandMatches.length > 0);
	const activeCommand = commandMatches[commandIndex] ?? commandMatches[0];
	const suggestionsOpen = mentionOpen || commandOpen;
	const suggestionsEnabled = mentionEnabled || commandCandidates !== undefined;
	const listboxId = commandOpen ? commandListboxId : mentionListboxId;
	const activeOptionId = commandOpen
		? activeCommand && slashCommandOptionId(commandListboxId, activeCommand.id)
		: activeMentionOptionId;

	const closeSuggestions = () => {
		setMentionQuery(null);
		setCommandQuery(null);
	};

	/** 候选浮层优先吃掉方向键/回车/Esc；返回 true 表示按键已被消费，不再交给编辑区。 */
	const handleSuggestionKeyDown = (event: React.KeyboardEvent): boolean => {
		if (event.nativeEvent.isComposing || !suggestionsOpen) return false;
		const count = commandOpen ? commandMatches.length : mentionMatches.length;
		const setIndex = commandOpen ? setCommandIndex : setMentionIndex;
		switch (event.key) {
			case "ArrowDown":
				if (count === 0) return false;
				event.preventDefault();
				setIndex((index) => (index + 1) % count);
				return true;
			case "ArrowUp":
				if (count === 0) return false;
				event.preventDefault();
				setIndex((index) => (index - 1 + count) % count);
				return true;
			case "Enter":
			case "Tab":
				if (count === 0 || (event.key === "Enter" && event.shiftKey)) {
					return false;
				}
				if (commandOpen) {
					// 已经写全的命令回车直接发送，不必再选一次
					if (
						event.key === "Enter" &&
						commandQuery &&
						isCompleteSlashCommand(activeCommand, commandQuery)
					) {
						closeSuggestions();
						return false;
					}
					event.preventDefault();
					insertCommand(activeCommand);
					return true;
				}
				event.preventDefault();
				selectMention(mentionMatches[mentionIndex] ?? mentionMatches[0]);
				return true;
			case "Escape":
				event.preventDefault();
				// 聊天 composer 的祖先监听 Esc 取消回复/分享，浮层开着时这一层先兜住。
				event.stopPropagation();
				// 只收浮层，已输入的文字留在编辑区
				closeSuggestions();
				return true;
			default:
				return false;
		}
	};

	useEffect(() => {
		for (const item of imageItemsRef.current) {
			if (!item.task || item.release) continue;
			item.release = item.task.retain();
			if (inlineImages)
				insertImageRef.current?.(item.id, item.previewUrl, item.status, item.id);
			void uploadImage(item);
		}
	}, [inlineImages, uploadImage]);

	useEffect(() => {
		if (autoFocus && !disabled) focus();
	}, [autoFocus, disabled, focus]);

	useEffect(() => {
		if (!inlineImages) {
			const completed = imageItems.filter(
				(i): i is ImageItem & { data: PictureInput } => i.status === "done" && !!i.data,
			);
			onImagesChange?.(completed.map((i) => i.data));
			return;
		}
		// inlineImages：按图片在文字流中的位置排序（而非上传发起顺序）输出。
		const byId = new Map(imageItems.map((item) => [item.id, item] as const));
		const ordered = extractImageIds(value)
			.map((id) => byId.get(id))
			.filter(
				(item): item is ImageItem & { data: PictureInput } =>
					!!item && item.status === "done" && !!item.data,
			);
		onImagesChange?.(ordered.map((item) => item.data));
	}, [imageItems, inlineImages, onImagesChange, value]);

	useEffect(() => {
		if (!onImageUploadsChange) return;
		const ids = inlineImages ? extractImageIds(value) : imageItems.map((item) => item.id);
		const byId = new Map(imageItems.map((item) => [item.id, item]));
		onImageUploadsChange(
			[...new Set(ids)].flatMap((id) => {
				const item = byId.get(id);
				return item?.task ? [{ id, task: item.task }] : [];
			}),
		);
	}, [imageItems, inlineImages, value, onImageUploadsChange]);

	useEffect(() => {
		onUploadingChange?.(imageItems.some((i) => i.status === "uploading"));
	}, [imageItems, onUploadingChange]);

	// inlineImages：contentEditable 里的图片节点被退格删掉后，value 中不再含对应
	// `![img:id]` 占位符——同步剔除本地跟踪状态，避免残留 blob 预览 URL 与幽灵引用。
	useEffect(() => {
		if (!inlineImages) return;
		const survivingIds = new Set(extractImageIds(value));
		setImageItems((prev) => {
			const next = prev.filter((item) => survivingIds.has(item.id));
			if (next.length === prev.length) return prev;
			for (const item of prev) {
				if (!survivingIds.has(item.id)) item.release?.();
			}
			return next;
		});
	}, [inlineImages, value]);

	// Reset images when resetNonce changes (e.g., after form submit)
	const prevNonceRef = useRef(resetNonce);
	useEffect(() => {
		if (resetNonce !== prevNonceRef.current) {
			prevNonceRef.current = resetNonce;
			setImageItems((prev) => {
				prev.forEach((i) => {
					i.release?.();
				});
				return [];
			});
		}
	}, [resetNonce]);

	const handleFileSelect = useCallback(
		async (e: React.ChangeEvent<HTMLInputElement>) => {
			const files = Array.from(e.target.files ?? []);
			e.target.value = "";
			await uploadFilesList(files);
		},
		[uploadFilesList],
	);

	const canAddMore = imageItems.length < maxImages && !disabled;
	const isInline = layout === "inline";
	const isField = layout === "field";
	const fieldStartRef = useRef<HTMLDivElement>(null);
	const fieldEndRef = useRef<HTMLDivElement>(null);
	const fieldSides = useMemo(() => [fieldStartRef, fieldEndRef], []);
	const fieldWrapped = useFieldWrapped({
		editorRef: contentRef,
		sideRefs: fieldSides,
		content: value,
		enabled: isField,
	});

	const emojiButton =
		enableEmoji &&
		renderEmojiPicker({
			onSelect: insertEmoji,
			align: "start",
			closeOnSelect: false,
			disabled: disabled || !overlayActive,
			trigger: isInline ? (
				<Button
					aria-label="添加表情"
					className={emojiButtonClassName}
					disabled={disabled || !overlayActive}
					iconOnly
					onMouseDown={(event) => event.preventDefault()}
					size={renderInlineActions ? "sm" : "md"}
					variant="ghost"
				>
					<Smile className="size-4" />
				</Button>
			) : isField ? (
				<button
					type="button"
					aria-label="添加表情"
					className={FIELD_ACTION_CLASS}
					onMouseDown={(event) => event.preventDefault()}
				>
					<Smile className="size-4" />
				</button>
			) : undefined,
		});

	const imageButton = enableImage && (
		<button
			type="button"
			onClick={() => fileInputRef.current?.click()}
			disabled={!canAddMore}
			aria-label="上传图片"
			title={canAddMore ? "上传图片" : `最多 ${maxImages} 张图片`}
			className={
				isField
					? FIELD_ACTION_CLASS
					: cn(
							"inline-flex items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40",
							isInline ? "size-9 rounded-full" : "size-7 rounded",
						)
			}
		>
			<ImageIcon {...iconProps(isInline || isField ? 16 : 14)} />
		</button>
	);

	const inlineActions =
		isInline && renderInlineActions
			? renderInlineActions({
					attachImage: enableImage ? () => fileInputRef.current?.click() : null,
					canAttachImage: canAddMore && overlayActive,
					startMention:
						mentionEnabled && !disabled && overlayActive
							? () => void startMentionQuery()
							: null,
					emojiPicker: emojiButton,
				})
			: undefined;

	const handleInlineBlur = (event: FocusEvent<HTMLDivElement>) => {
		const next = event.relatedTarget;
		if (
			next &&
			(event.currentTarget.contains(next) || inlinePanelRef.current?.contains(next))
		) {
			return;
		}
		closeSuggestions();
	};

	const inlinePanelProps: ComponentProps<typeof PopoverPrimitive.Content> = {
		ref: inlinePanelRef,
		"aria-label": "输入建议",
		align: "start",
		side: "top",
		sideOffset: 8,
		collisionPadding: 8,
		onOpenAutoFocus: (event) => event.preventDefault(),
		onCloseAutoFocus: (event) => event.preventDefault(),
		onInteractOutside(event) {
			if (event.target instanceof Node && inlineRootRef.current?.contains(event.target)) {
				event.preventDefault();
			}
		},
		onEscapeKeyDown(event) {
			event.preventDefault();
			event.stopPropagation();
			closeSuggestions();
		},
	};

	const editor = (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: 设计稿要求可编辑输入区带 aria-expanded；查询方与既有键盘契约都按 role=textbox
		<div
			ref={contentRef}
			contentEditable={!disabled && overlayActive}
			onInput={handleInput}
			onPaste={handlePaste}
			onKeyDown={(event) => {
				if (handleSuggestionKeyDown(event)) return;
				handleKeyDown(event);
			}}
			onKeyUp={(event) => {
				if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
					refreshQueries();
			}}
			onClick={refreshQueries}
			onBlur={() => {
				if (isInline) {
					return;
				}
				closeSuggestions();
			}}
			data-placeholder={placeholder}
			role="textbox"
			aria-label={editorLabel}
			aria-autocomplete={suggestionsEnabled ? "list" : undefined}
			aria-expanded={suggestionsEnabled ? suggestionsOpen : undefined}
			aria-controls={suggestionsOpen ? listboxId : undefined}
			aria-activedescendant={suggestionsOpen ? activeOptionId : undefined}
			tabIndex={0}
			suppressContentEditableWarning
			className={cn(
				"overflow-y-auto bg-transparent focus:outline-none",
				isInline && "min-h-9 max-h-40 flex-1 min-w-0 px-1 py-1.5",
				isField &&
					"max-h-40 min-h-8 min-w-0 px-2 py-1.5 leading-5 pointer-coarse:min-h-9 pointer-coarse:py-2",
				isField && fieldWrapped && "col-span-2 row-start-1",
				!isInline && !isField && "max-h-60",
				!isInline &&
					!isField &&
					(compact ? "min-h-10 px-3 py-2 text-sm" : "min-h-24 px-4 py-3 text-sm"),
				"empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground empty:before:pointer-events-none",
				inputClassName,
			)}
		/>
	);

	// 非 inlineImages 模式下图片走独立缩略图行，与输入区合并为一张卡片（无分隔线）
	const thumbnails = !inlineImages && imageItems.length > 0 && (
		<div className="flex flex-wrap gap-2 px-3 py-2">
			{imageItems.map((item) => (
				<div
					key={item.id}
					className="group relative size-20 overflow-hidden rounded border border-edge-hairline"
				>
					<img src={item.previewUrl} alt="" className="size-full object-cover" />
					{item.status === "uploading" && (
						<div className="absolute inset-0 flex items-center justify-center bg-(--image-overlay)">
							<span className="text-xs font-medium text-(--image-overlay-foreground)">
								{item.progress}%
							</span>
						</div>
					)}
					{item.status === "error" && (
						<div className="absolute inset-0 flex items-center justify-center bg-(--image-overlay-strong)">
							<span className="text-xs text-(--image-overlay-foreground)">失败</span>
						</div>
					)}
					{!disabled && (
						<button
							type="button"
							onClick={() => handleRemoveImage(item.id)}
							className="absolute right-1 top-1 rounded-full bg-(--image-overlay-strong) p-1 text-(--image-overlay-foreground) opacity-0 transition-opacity group-hover:opacity-100"
							aria-label="删除图片"
						>
							<X {...iconProps(12)} />
						</button>
					)}
				</div>
			))}
		</div>
	);

	const fileInput = (
		<input
			ref={fileInputRef}
			type="file"
			accept="image/*"
			multiple
			className="hidden"
			onChange={handleFileSelect}
		/>
	);
	const suggestionClass = isInline ? undefined : "absolute inset-s-0 top-[calc(100%+6px)]";
	const suggestions = commandOpen ? (
		<SlashCommandList
			activeIndex={commandIndex}
			className={suggestionClass}
			commands={commandMatches}
			id={commandListboxId}
			loading={commandsLoading}
			onActiveIndexChange={setCommandIndex}
			onSelect={insertCommand}
		/>
	) : mentionOpen ? (
		<MentionList
			activeIndex={mentionIndex}
			candidates={mentionMatches}
			className={suggestionClass}
			id={mentionListboxId}
			onActiveIndexChange={setMentionIndex}
			onSelect={selectMention}
			query={mentionQuery ?? ""}
		/>
	) : null;

	if (isInline) {
		return (
			<Popover
				open={suggestionsOpen}
				onOpenChange={(open) => {
					if (!open) {
						closeSuggestions();
					}
				}}
			>
				<div className="min-w-0" onBlur={handleInlineBlur}>
					<PopoverPrimitive.Anchor asChild>
						<div
							ref={inlineRootRef}
							className={cn(
								"v-input-control v-input-control--filled block h-auto min-h-(--v-input-h) px-2 py-1.5",
								className,
							)}
							data-disabled={disabled || undefined}
							data-slot="rich-text-input"
						>
							{inlineHeader}
							{fileInput}
							{thumbnails}
							<div className="flex items-center gap-0.5">
								<div className="relative min-w-0 flex-1">
									<div
										inert={inlineOverlay && !inlineOverlay.keepFocus}
										className={cn(
											"flex items-center gap-1",
											inlineOverlay && "pointer-events-none opacity-0",
										)}
									>
										<div className="flex min-h-10 shrink-0 items-center self-end gap-0.5">
											{inlineActions ? (
												inlineActions.start
											) : (
												<>
													{emojiButton}
													{imageButton}
												</>
											)}
										</div>
										{editor}
										{inlineActions?.end && (
											<div className="flex min-h-10 shrink-0 items-center self-end gap-0.5">
												{inlineActions.end}
											</div>
										)}
									</div>
									{inlineOverlay && (
										<div className="absolute inset-0">
											{inlineOverlay.content}
										</div>
									)}
								</div>
								<div className="flex min-h-10 shrink-0 items-center self-end">
									{toolbarEnd}
								</div>
							</div>
						</div>
					</PopoverPrimitive.Anchor>
				</div>
				{suggestionsOpen && (
					<PopoverPrimitive.Portal>
						<PopoverPrimitive.Content
							{...inlinePanelProps}
							className="z-(--layer-float) max-h-(--radix-popover-content-available-height) overflow-y-auto overscroll-contain outline-none"
						>
							{suggestions}
						</PopoverPrimitive.Content>
					</PopoverPrimitive.Portal>
				)}
			</Popover>
		);
	}

	if (isField) {
		return (
			<div
				className={cn(
					"v-input-control v-input-control--filled block h-auto min-h-(--v-input-h) p-0.5 ps-1.5",
					className,
				)}
				data-disabled={disabled || undefined}
			>
				{fileInput}
				{thumbnails}
				{/* 写不下一行时图标钮挪到文字下方，文字占满整行；节点顺序不变，可编辑区不重挂 */}
				<div
					className={cn(
						"grid items-center gap-1",
						fieldWrapped
							? "grid-cols-[minmax(0,1fr)_auto]"
							: "grid-cols-[auto_minmax(0,1fr)_auto]",
					)}
				>
					<div
						ref={fieldStartRef}
						className={cn(
							"flex items-center gap-0.5",
							fieldWrapped && "col-start-1 row-start-2 justify-self-start",
						)}
					>
						{emojiButton}
						{imageButton}
					</div>
					{editor}
					<div
						ref={fieldEndRef}
						className={cn(
							"flex items-center",
							fieldWrapped && "col-start-2 row-start-2",
						)}
					>
						{toolbarEnd}
					</div>
				</div>
				{suggestions}
			</div>
		);
	}

	return (
		<div
			className={cn(
				"relative rounded-2xl bg-muted/40",
				"focus-within:bg-background focus-within:ring-2 focus-within:ring-primary/25",
				"transition-[background-color,box-shadow]",
				disabled && "opacity-50",
				className,
			)}
		>
			{fileInput}
			{editor}
			{thumbnails}
			{suggestions}
			<div className="flex items-center justify-between px-2 py-1.5">
				<div className="flex items-center gap-1">
					{emojiButton}
					{imageButton}
				</div>
				{toolbarEnd}
			</div>
		</div>
	);
}
