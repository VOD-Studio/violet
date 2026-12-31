import { toEmojiToken } from "@entities/emoji/model/token";
import type { Emoji } from "@entities/emoji/model/types";
import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import type { MusicSong } from "@entities/music/model/types";
import { useMyCustomEmojis } from "@features/customemoji/api/queries";
import { createImageUploadTask, type ImageUploadReference } from "@shared/lib/image-upload-task";
import { humanizeMentionTokens, mentionTokenPattern } from "@shared/lib/mention-token";
import type { RichTextInputHandle } from "@shared/ui/rich-text-input/RichTextInput";
import type { SlashCommandCandidate } from "@shared/ui/rich-text-input/slash-command";
import {
	extractImageIds,
	stripImagePlaceholders,
} from "@shared/ui/rich-text-input/use-rich-text-input";
import type { MentionCandidate } from "@violet/ui";
import {
	type KeyboardEvent,
	type Ref,
	type RefCallback,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { useChatMembers, useSendChatMessage } from "../api/queries";
import { MAX_CHAT_FILE_BYTES, MAX_DRAFT_FILES, sortChatFiles } from "../lib/chat-file";
import { createVideoUpload, knownVideoInfo } from "../lib/compress-video";
import {
	DEFAULT_VIDEO_QUALITY,
	planVideo,
	type VideoQuality,
	type VideoSummary,
} from "../lib/video-quality";
import type { ChatSendRequest } from "../model/chat-outbox";
import type { ChatMessage, ChatUser, ConversationKind, SendMessageInput } from "../model/types";
import { type DraftFile, useChatDraftField } from "./use-chat-draft";
import { useCommandCandidates } from "./use-command-candidates";
import { useMentionCandidates } from "./use-mention-candidates";
import { useVideoSummary } from "./use-video-summary";
import { type UseVoiceRecorderReturn, useVoiceRecorder } from "./use-voice-recorder";
import { useChatTypingBroadcaster } from "./useChatTyping";

/** 消息草稿、回复的会话范围与提交回调。 */
export interface UseMessageComposerOptions {
	/** 接收会话内点击用户名触发的提及。 */
	inputRef?: Ref<RichTextInputHandle>;
	conversationID: string;
	/** 仅房间提供全体提及候选。 */
	conversationKind?: ConversationKind;
	currentUserID: string;
	currentUser?: ChatUser;
	replyTarget: ChatMessage | null;
	onCancelReply: () => void;
	onMessageSent?: () => void;
	/** 慢速模式下现在不能发这么多条的原因，能发时没有。 */
	hold?: (count: number) => string | undefined;
}

/** 引用预览查不到提及的人，先把占位符换成昵称。 */
function quotedText(message: ChatMessage) {
	return message.content && humanizeMentionTokens(message.content, message.mentions);
}

/** 纯多图发送模式：merged 合并为一条堆叠切换消息，separate 拆成逐条独立单图发送。 */
export type ImageSendMode = "merged" | "separate";

/** 输入区渲染与操作所需的草稿与上传任务。 */
export interface UseMessageComposerReturn {
	composerRef: RefObject<HTMLDivElement | null>;
	editorRef: RefCallback<RichTextInputHandle>;
	content: string;
	images: ImageUploadReference[];
	resetNonce: number;
	canSend: boolean;
	/** 草稿中待发送图片数量（与正文占位符对齐）。 */
	imageCount: number;
	/** 仅当待发图片 >= 2 且无附带文字时允许选择合并或单独发送。 */
	canChooseImageSendMode: boolean;
	imageSendMode: ImageSendMode;
	setImageSendMode: (mode: ImageSendMode) => void;
	mentionCandidates: MentionCandidate[];
	/** 会话里没有机器人时为 undefined。 */
	commandCandidates: SlashCommandCandidate[] | undefined;
	commandsLoading: boolean;
	onContentChange: (value: string) => void;
	onImagesChange: (images: ImageUploadReference[]) => void;
	onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
	sendMessage: () => void;
	/** 等待发送的视频和文件，已经在上传。 */
	files: DraftFile[];
	/** 图片插进正文，视频和文件排在输入框上方；`asFile` 为真时都按原文件发，不压缩。 */
	addFiles: (files: File[], asFile?: boolean) => void;
	removeFile: (id: string) => void;
	/** 草稿里视频的清晰度选择；没有视频或还没读出信息时没有。 */
	videos: VideoSummary | undefined;
	setVideoQuality: (quality: VideoQuality) => void;
	voice: UseVoiceRecorderReturn;
	sendMusicShare: (song: MusicSong, caption?: string) => void;
	sendInstantEmoji: (emoji: Emoji) => void;
}

/** 组合草稿与输入状态，提交时移交上传任务及乐观快照。 */
export function useMessageComposer({
	inputRef,
	conversationID,
	conversationKind = "direct",
	currentUserID,
	currentUser,
	replyTarget,
	onCancelReply,
	onMessageSent,
	hold,
}: UseMessageComposerOptions): UseMessageComposerReturn {
	const [content, setContent] = useChatDraftField(conversationID, "content");
	const [images, setImages] = useChatDraftField(conversationID, "images");
	const [files, setFiles] = useChatDraftField(conversationID, "files");
	const [videoQuality, storeVideoQuality] = useChatDraftField(conversationID, "videoQuality");
	const videos = useVideoSummary(files, videoQuality);
	const [resetNonce, setResetNonce] = useState(0);
	const [imageSendMode, setImageSendMode] = useState<ImageSendMode>("merged");
	const submittedRef = useRef(false);
	const richInputRef = useRef<RichTextInputHandle | null>(null);
	const composerRef = useRef<HTMLDivElement>(null);
	const editorRef = useCallback(
		(handle: RichTextInputHandle | null) => {
			richInputRef.current = handle;
			if (typeof inputRef === "function") {
				inputRef(handle);
			} else if (inputRef) {
				inputRef.current = handle;
			}
		},
		[inputRef],
	);
	const { notifyTyping, notifyStopped } = useChatTypingBroadcaster(conversationID);
	const { data: members } = useChatMembers(conversationID);
	const mentionCandidates = useMentionCandidates(conversationID, currentUserID, conversationKind);
	const { commandCandidates, commandsLoading } = useCommandCandidates(conversationID, content);
	const send = useSendChatMessage();
	const { uploadFile } = useChunkedUpload({ purpose: "chat" });
	const { uploadFile: uploadDocument } = useChunkedUpload({ purpose: "chat-file" });
	const { data: customEmojis } = useMyCustomEmojis(true);
	const draftImageOrder = extractImageIds(content);
	const draftImageIDSet = new Set(draftImageOrder);
	const draftImageCount = images.filter((image) => draftImageIDSet.has(image.id)).length;
	const hasDraftCaption = Boolean(
		stripImagePlaceholders(content).replaceAll("\u00a0", " ").trim(),
	);
	const canChooseImageSendMode = draftImageCount >= 2 && !hasDraftCaption;
	useEffect(() => {
		if (!canChooseImageSendMode && imageSendMode !== "merged") {
			setImageSendMode("merged");
		}
	}, [canChooseImageSendMode, imageSendMode]);
	useEffect(() => {
		if (content.trim()) {
			notifyTyping();
		} else {
			notifyStopped();
		}
	}, [content, notifyTyping, notifyStopped]);
	useEffect(() => {
		if (replyTarget) {
			richInputRef.current?.focus();
		}
	}, [replyTarget]);
	useEffect(() => {
		if (!content && files.length === 0) {
			submittedRef.current = false;
		}
	}, [content, files]);

	const senderDraft: ChatUser = currentUser ?? {
		id: currentUserID,
		username: "",
		display_name: "我",
		avatar_url: "",
	};
	const replyDraft =
		replyTarget && replyTarget.type !== "system"
			? {
					id: replyTarget.id,
					sender: replyTarget.sender,
					type: replyTarget.type,
					content: quotedText(replyTarget),
					media: replyTarget.media?.[0],
					is_deleted: replyTarget.is_deleted,
				}
			: undefined;

	/** 依次发送：引用只跟着第一条，后一条等前一条有结果再提交，顺序不会乱。 */
	const post = (
		messages: {
			input: SendMessageInput;
			images?: ImageUploadReference[];
			draft?: Partial<ChatSendRequest["draft"]>;
		}[],
	) => {
		let previous: Promise<unknown> | undefined;
		for (const [index, { input, images: uploads = [], draft }] of messages.entries()) {
			const reply = index === 0 ? replyTarget : null;
			const delivery = send.mutateAsync({
				id: conversationID,
				input: { ...input, ...(reply ? { reply_to_id: reply.id } : {}) },
				idempotencyKey: crypto.randomUUID(),
				images: uploads,
				...(previous ? { after: previous } : {}),
				draft: { ...draft, sender: senderDraft, reply_to: reply ? replyDraft : undefined },
			});
			previous = delivery?.catch(() => undefined);
		}
		onCancelReply();
		onMessageSent?.();
	};

	/** 还不能发时说明原因，草稿留着。 */
	const held = (count = 1) => {
		const reason = hold?.(count);
		if (reason) toast.info(reason);
		return reason !== undefined;
	};

	const sendMessage = () => {
		if (submittedRef.current) {
			return;
		}
		if (videos?.tooBig) {
			toast.info("视频超过 50MB，剪短一些再发");
			return;
		}
		// 超过上限的视频要读完信息才知道压完能不能发，发出去再失败就只能重选
		const unread = files.some(
			({ kind, task: { file } }) =>
				kind === "video" && file.size > MAX_CHAT_FILE_BYTES && !knownVideoInfo(file),
		);
		if (unread) {
			toast.info("视频还在读取，稍等一下再发");
			return;
		}
		const orderedIDs = extractImageIds(content);
		const byID = new Map(images.map((image) => [image.id, image] as const));
		const attachments = orderedIDs
			.map((id) => byID.get(id))
			.filter((image): image is ImageUploadReference => Boolean(image));
		const caption = stripImagePlaceholders(content).replaceAll("\u00a0", " ").trim();
		const text = (attachments.length ? content.trim() : caption).replaceAll("\u00a0", " ");
		if (!text && !attachments.length && !files.length) {
			return;
		}
		const membersByID = new Map((members ?? []).map((member) => [member.user.id, member.user]));
		const mentions: Record<string, ChatUser> = {};
		for (const match of text.matchAll(mentionTokenPattern())) {
			const [token, , userID] = match;
			const user = membersByID.get(userID);
			if (user) {
				mentions[token] = user;
			}
		}
		const textDraft: Partial<ChatSendRequest["draft"]> = {
			...(Object.keys(mentions).length > 0 ? { mentions } : {}),
			custom_emote: Object.fromEntries(
				[...(customEmojis?.owned ?? []), ...(customEmojis?.favorited ?? [])]
					.filter((emoji) => text.includes(toEmojiToken(emoji)))
					.map((emoji) => [
						toEmojiToken(emoji),
						{
							url: emoji.url,
							custom_emoji_id: emoji.custom_emoji_id,
							relation: emoji.relation,
						},
					]),
			),
		};
		const messages: Parameters<typeof post>[0] = [];
		if (attachments.length >= 2 && !caption && imageSendMode === "separate") {
			for (const image of attachments) {
				messages.push({
					input: { type: "image", content: `![img:${image.id}]` },
					images: [image],
				});
			}
		} else if (attachments.length || !files.length) {
			messages.push({
				input: { type: attachments.length ? "image" : "text", content: text },
				images: attachments,
				draft: textDraft,
			});
		}
		for (const [index, file] of files.entries()) {
			// 没有图片时，文字作为第一个文件的说明一起发出
			const captioned = index === 0 && !attachments.length && text;
			messages.push({
				input: { type: file.kind, ...(captioned ? { content: text } : {}) },
				images: [file],
				...(captioned ? { draft: textDraft } : {}),
			});
		}
		if (held(messages.length)) return;
		submittedRef.current = true;
		post(messages);
		setContent("");
		setImages([]);
		setFiles([]);
		// 每次发视频都从默认的清晰度开始
		storeVideoQuality(DEFAULT_VIDEO_QUALITY);
		setImageSendMode("merged");
		setResetNonce((nonce) => nonce + 1);
		notifyStopped();
		richInputRef.current?.focus();
	};
	const uploadTask = (
		kind: "voice" | DraftFile["kind"],
		file: File,
		quality: VideoQuality = videoQuality,
	) => {
		const upload = kind === "file" ? uploadDocument : uploadFile;
		const send = async (
			source: File,
			report: (percent: number) => void,
			signal: AbortSignal,
		) => {
			const uploaded = await upload(source, {
				onProgress: (progress) => report(progress.percent),
				signal,
			});
			return {
				id: uploaded.file_id,
				url: uploaded.url,
				width: uploaded.width ?? 0,
				height: uploaded.height ?? 0,
				size: source.size,
			};
		};
		return createImageUploadTask(
			file,
			kind === "video" ? createVideoUpload(quality, send) : send,
		);
	};
	const setVideoQuality = (quality: VideoQuality) => {
		setFiles(
			files.map((item) => {
				if (item.kind !== "video") return item;
				const { file } = item.task;
				const info = knownVideoInfo(file);
				const source = info && { info, size: file.size };
				// 换了也还是同一种发法的，接着用原来的上传
				const same =
					source &&
					planVideo(source, quality).quality === planVideo(source, videoQuality).quality;
				return same ? item : { ...item, task: uploadTask("video", file, quality) };
			}),
		);
		storeVideoQuality(quality);
	};
	const addFiles = (incoming: File[], asFile = false) => {
		const { pictures, attachments, problem } = sortChatFiles(incoming, asFile);
		const added = attachments.slice(0, MAX_DRAFT_FILES - files.length);
		if (problem) toast.error(problem);
		if (added.length < attachments.length) {
			toast.error(`一次最多放 ${MAX_DRAFT_FILES} 个视频和文件`);
		}
		if (added.length > 0) {
			setFiles([
				...files,
				...added.map(({ kind, file }) => ({
					id: crypto.randomUUID(),
					kind,
					task: uploadTask(kind, file),
				})),
			]);
		}
		if (pictures.length > 0) richInputRef.current?.attachImages(pictures);
		// 触屏上聚焦会弹出键盘，挡住刚放进来的文件
		if (!window.matchMedia?.("(pointer: coarse)").matches) richInputRef.current?.focus();
	};
	const removeFile = (id: string) => {
		setFiles(files.filter((file) => file.id !== id));
		richInputRef.current?.focus();
	};
	const voice = useVoiceRecorder(conversationID, (file) =>
		// 发完语音不聚焦输入框，否则手机会弹出键盘
		post([
			{
				input: { type: "voice" },
				images: [{ id: crypto.randomUUID(), task: uploadTask("voice", file) }],
			},
		]),
	);
	const sendMusicShare = (song: MusicSong, caption?: string) => {
		if (held()) return;
		const trimmedCaption = caption?.trim() ?? "";
		post([
			{
				input: {
					type: "music_share",
					music_track_id: song.id,
					...(trimmedCaption ? { content: trimmedCaption } : {}),
				},
				draft: {
					music_share: {
						track_id: song.id,
						title: song.name,
						artists: (song.artists ?? []).map((artist) => artist.name).filter(Boolean),
						duration_ms: song.duration_ms ?? 0,
						cover_url: song.album?.cover_url ?? "",
					},
				},
			},
		]);
		richInputRef.current?.focus();
	};
	const sendInstantEmoji = (emoji: Emoji) => {
		const token = toEmojiToken(emoji);
		if (!token || held()) {
			return;
		}
		post([
			{
				input: { type: "text", content: token },
				...(emoji.custom_emoji_id
					? {
							draft: {
								custom_emote: {
									[token]: {
										url: emoji.url,
										gif_url: emoji.gif_url,
										custom_emoji_id: emoji.custom_emoji_id,
										relation: emoji.relation,
									},
								},
							},
						}
					: {}),
			},
		]);
		richInputRef.current?.focus();
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) {
			return;
		}
		if (replyTarget) {
			event.preventDefault();
			onCancelReply();
		}
	};
	return {
		composerRef,
		editorRef,
		content,
		images,
		resetNonce,
		canSend: Boolean(content.trim() || images.length || files.length),
		imageCount: draftImageCount,
		canChooseImageSendMode,
		imageSendMode,
		setImageSendMode,
		mentionCandidates,
		commandCandidates,
		commandsLoading,
		onContentChange: setContent,
		onImagesChange: setImages,
		onKeyDown,
		sendMessage,
		files,
		addFiles,
		removeFile,
		videos,
		setVideoQuality,
		voice,
		sendMusicShare,
		sendInstantEmoji,
	};
}
