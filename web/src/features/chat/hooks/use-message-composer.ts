import { toEmojiToken } from "@entities/emoji/model/token";
import type { Emoji } from "@entities/emoji/model/types";
import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import type { MusicSong } from "@entities/music/model/types";
import { useMyCustomEmojis } from "@features/customemoji/api/queries";
import { createImageUploadTask, type ImageUploadReference } from "@shared/lib/image-upload-task";
import { humanizeMentionTokens, mentionTokenPattern } from "@shared/lib/mention-token";
import type { RichTextInputHandle } from "@shared/ui/rich-text-input/RichTextInput";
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
import { chatFileError } from "../lib/chat-file";
import type {
	ChatMessage,
	ChatUser,
	ConversationKind,
	MusicShare,
	SendMessageInput,
} from "../model/types";
import { useChatDraftField } from "./use-chat-draft";
import { useMentionCandidates } from "./use-mention-candidates";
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
}

/** 引用预览查不到提及的人，先把占位符换成昵称。 */
function quotedText(message: ChatMessage) {
	return message.content && humanizeMentionTokens(message.content, message.mentions);
}

const MAX_CHAT_VIDEO_BYTES = 50 * 1024 * 1024;
const ALLOWED_CHAT_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const ALLOWED_CHAT_VIDEO_EXT = /\.(mp4|webm|mov)$/i;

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
	onContentChange: (value: string) => void;
	onImagesChange: (images: ImageUploadReference[]) => void;
	onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
	sendMessage: () => void;
	/** 选好的图片进入草稿，视频直接发送。 */
	attachMedia: (files: File[]) => void;
	/** 以文件消息原样发送，不转码也不内嵌显示。 */
	sendDocument: (file: File) => void;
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
}: UseMessageComposerOptions): UseMessageComposerReturn {
	const [content, setContent] = useChatDraftField(conversationID, "content");
	const [images, setImages] = useChatDraftField(conversationID, "images");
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
		if (!content) {
			submittedRef.current = false;
		}
	}, [content]);

	const sendMessage = () => {
		if (submittedRef.current) {
			return;
		}
		const orderedIDs = extractImageIds(content);
		const byID = new Map(images.map((image) => [image.id, image] as const));
		const attachments = orderedIDs
			.map((id) => byID.get(id))
			.filter((image): image is ImageUploadReference => Boolean(image));
		const caption = stripImagePlaceholders(content).replaceAll("\u00a0", " ").trim();
		const text = (attachments.length ? content.trim() : caption).replaceAll("\u00a0", " ");
		if (!text && !attachments.length) {
			return;
		}
		const membersByID = new Map((members ?? []).map((member) => [member.user.id, member.user]));
		const draftMentions: Record<string, ChatUser> = {};
		for (const match of text.matchAll(mentionTokenPattern())) {
			const [token, , userID] = match;
			const user = membersByID.get(userID);
			if (user) {
				draftMentions[token] = user;
			}
		}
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
		submittedRef.current = true;
		if (attachments.length >= 2 && !caption && imageSendMode === "separate") {
			let previous: Promise<unknown> | undefined;
			for (let index = 0; index < attachments.length; index++) {
				const image = attachments[index];
				const withReply = index === 0 && replyTarget;
				const delivery = send.mutateAsync({
					id: conversationID,
					input: {
						type: "image",
						content: `![img:${image.id}]`,
						...(withReply ? { reply_to_id: replyTarget.id } : {}),
					},
					idempotencyKey: crypto.randomUUID(),
					images: [image],
					...(previous ? { after: previous } : {}),
					draft: {
						sender: senderDraft,
						reply_to: index === 0 ? replyDraft : undefined,
					},
				});
				previous = delivery?.catch(() => undefined);
			}
		} else {
			const input: SendMessageInput = {
				type: attachments.length ? "image" : "text",
				content: text,
				...(replyTarget ? { reply_to_id: replyTarget.id } : {}),
			};
			void send.mutateAsync({
				id: conversationID,
				input,
				idempotencyKey: crypto.randomUUID(),
				images: attachments,
				draft: {
					...(Object.keys(draftMentions).length > 0 ? { mentions: draftMentions } : {}),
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
					sender: senderDraft,
					reply_to: replyDraft,
				},
			});
		}
		setContent("");
		setImages([]);
		setImageSendMode("merged");
		setResetNonce((nonce) => nonce + 1);
		notifyStopped();
		onCancelReply();
		onMessageSent?.();
		richInputRef.current?.focus();
	};
	const sendFile = (type: "video" | "voice" | "file", file: File, caption = "") => {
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
		const task = createImageUploadTask(file, async (source, report) => {
			const upload = type === "file" ? uploadDocument : uploadFile;
			const uploaded = await upload(source, {
				onProgress: (progress) => report(progress.percent),
			});
			return {
				id: uploaded.file_id,
				url: uploaded.url,
				width: uploaded.width ?? 0,
				height: uploaded.height ?? 0,
				size: source.size,
			};
		});
		void send.mutateAsync({
			id: conversationID,
			input: {
				type,
				...(caption ? { content: caption } : {}),
				...(replyTarget ? { reply_to_id: replyTarget.id } : {}),
			},
			idempotencyKey: crypto.randomUUID(),
			images: [{ id: crypto.randomUUID(), task }],
			draft: {
				sender: senderDraft,
				reply_to: replyDraft,
			},
		});
		onCancelReply();
		onMessageSent?.();
		// 发完语音不聚焦输入框，否则手机会弹出键盘
		if (type === "video") richInputRef.current?.focus();
	};
	const sendVideo = (file: File, withCaption: boolean) => {
		const normalizedType = file.type.toLowerCase();
		const typeAllowed = normalizedType
			? ALLOWED_CHAT_VIDEO_TYPES.has(normalizedType)
			: ALLOWED_CHAT_VIDEO_EXT.test(file.name);
		if (!typeAllowed) {
			toast.error("仅支持 MP4、WebM 或 MOV 格式的视频");
			return;
		}
		if (file.size <= 0 || file.size > MAX_CHAT_VIDEO_BYTES) {
			toast.error("视频文件大小不能超过 50MB");
			return;
		}
		sendWithAttachment("video", file, withCaption);
	};
	const sendDocument = (file: File) => {
		const problem = chatFileError(file);
		if (problem) {
			toast.error(problem);
			return;
		}
		sendWithAttachment("file", file, true);
	};
	/** withCaption 为真且草稿里只有文字时，文字作为说明一起发出。 */
	const sendWithAttachment = (type: "video" | "file", file: File, withCaption: boolean) => {
		const caption =
			withCaption && images.length === 0
				? stripImagePlaceholders(content).replaceAll("\u00a0", " ").trim()
				: "";
		sendFile(type, file, caption);
		if (caption) {
			setContent("");
			setResetNonce((nonce) => nonce + 1);
			notifyStopped();
		}
	};
	const attachMedia = (files: File[]) => {
		const pictures = files.filter((file) => file.type.startsWith("image/"));
		const videos = files.filter((file) => !file.type.startsWith("image/"));
		// 草稿文字只跟着唯一的附件走，一次选多个时留在输入框里
		for (const video of videos) sendVideo(video, files.length === 1);
		if (pictures.length > 0) richInputRef.current?.attachImages(pictures);
	};
	const voice = useVoiceRecorder(conversationID, (file) => sendFile("voice", file));
	const sendMusicShare = (song: MusicSong, caption?: string) => {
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
		const trimmedCaption = caption?.trim() ?? "";
		const musicShare: MusicShare = {
			track_id: song.id,
			title: song.name,
			artists: (song.artists ?? []).map((artist) => artist.name).filter(Boolean),
			duration_ms: song.duration_ms ?? 0,
			cover_url: song.album?.cover_url ?? "",
		};
		void send.mutateAsync({
			id: conversationID,
			input: {
				type: "music_share",
				music_track_id: song.id,
				...(trimmedCaption ? { content: trimmedCaption } : {}),
				...(replyTarget ? { reply_to_id: replyTarget.id } : {}),
			},
			idempotencyKey: crypto.randomUUID(),
			images: [],
			draft: {
				sender: senderDraft,
				reply_to: replyDraft,
				music_share: musicShare,
			},
		});
		onCancelReply();
		onMessageSent?.();
		richInputRef.current?.focus();
	};
	const sendInstantEmoji = (emoji: Emoji) => {
		const token = toEmojiToken(emoji);
		if (!token) {
			return;
		}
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
		void send.mutateAsync({
			id: conversationID,
			input: {
				type: "text",
				content: token,
				...(replyTarget ? { reply_to_id: replyTarget.id } : {}),
			},
			idempotencyKey: crypto.randomUUID(),
			images: [],
			draft: {
				...(emoji.custom_emoji_id
					? {
							custom_emote: {
								[token]: {
									url: emoji.url,
									gif_url: emoji.gif_url,
									custom_emoji_id: emoji.custom_emoji_id,
									relation: emoji.relation,
								},
							},
						}
					: {}),
				sender: senderDraft,
				reply_to: replyDraft,
			},
		});
		onCancelReply();
		onMessageSent?.();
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
		canSend: Boolean(content.trim() || images.length),
		imageCount: draftImageCount,
		canChooseImageSendMode,
		imageSendMode,
		setImageSendMode,
		mentionCandidates,
		onContentChange: setContent,
		onImagesChange: setImages,
		onKeyDown,
		sendMessage,
		attachMedia,
		sendDocument,
		voice,
		sendMusicShare,
		sendInstantEmoji,
	};
}
