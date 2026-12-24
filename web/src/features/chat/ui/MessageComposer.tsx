import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import { Button, iconProps, Segmented } from "@violet/ui";
import { FileText, ImagePlay, Images, Mic, Music, Reply, Send, X } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFileDrop } from "../hooks/use-file-drop";
import { type UseMessageComposerOptions, useMessageComposer } from "../hooks/use-message-composer";
import { useVoiceHold } from "../hooks/use-voice-hold";
import { CHAT_FILE_ACCEPT, sortChatFiles } from "../lib/chat-file";
import { scatter } from "../lib/particles";
import { ChatRichInput } from "./ChatRichInput";
import { ComposerAttachments } from "./ComposerAttachments";
import { ComposerFiles } from "./ComposerFiles";
import { FileDropOverlay } from "./FileDropOverlay";
import { ShareMusicDialog } from "./ShareMusicDialog";
import { VoiceHoldButton, VoiceRecorderBar } from "./VoiceRecorder";

/** 回复预览与输入栏共用一张纸面。 */
export interface MessageComposerProps extends UseMessageComposerOptions {
	/** 当前会话的展示名，用于群聊和私信输入提示。 */
	conversationTitle?: string;
	/** 拖文件进来的接收范围，须是定位元素；不传时不接收拖放。 */
	dropTarget?: HTMLElement | null;
}

export function MessageComposer({
	inputRef,
	conversationID,
	conversationKind = "direct",
	conversationTitle,
	dropTarget = null,
	currentUserID,
	currentUser,
	replyTarget,
	onCancelReply,
	onMessageSent,
}: MessageComposerProps) {
	const composer = useMessageComposer({
		inputRef,
		conversationID,
		conversationKind,
		currentUserID,
		currentUser,
		replyTarget,
		onCancelReply,
		onMessageSent,
	});
	const fileInputRef = useRef<HTMLInputElement>(null);
	const mediaInputRef = useRef<HTMLInputElement>(null);
	const actionRef = useRef<HTMLButtonElement>(null);
	const recorderRef = useRef<HTMLDivElement>(null);
	const [musicDialogOpen, setMusicDialogOpen] = useState(false);
	const { voice } = composer;
	const drag = useFileDrop(dropTarget, composer.addFiles);
	const recording = voice.status !== "idle";
	const cancelVoice = () => {
		if (recorderRef.current) scatter(recorderRef.current);
		voice.cancel();
		// 删除键随录音栏一起消失，焦点留在原处的麦克风上
		actionRef.current?.focus({ preventScroll: true });
	};
	const hold = useVoiceHold(voice, !composer.canSend, cancelVoice);
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key === "Escape" && recording) {
			event.preventDefault();
			cancelVoice();
			return;
		}
		composer.onKeyDown(event);
	};
	// 右端始终是同一个按钮：没有内容时录音，有内容时发送，切换时位置和焦点都不变
	const action =
		recording && !hold.holding
			? { label: "发送语音", title: "发送语音", run: voice.finish }
			: composer.canSend
				? {
						label: "发送消息",
						title: "发送（Enter），Shift+Enter 换行",
						run: composer.sendMessage,
					}
				: { label: "录制语音", title: "录制语音，触屏上按住说话", run: voice.start };
	const sends = action.run !== voice.start;
	const placeholder =
		composer.files.length > 0
			? "加一句说明…"
			: conversationKind === "channel"
				? `在 ${conversationTitle} 说点什么`
				: conversationTitle
					? `发给 ${conversationTitle}…`
					: "发送消息…";

	return (
		<div
			ref={composer.composerRef}
			onKeyDown={onKeyDown}
			onPasteCapture={(event) => {
				// 只有图片时由输入框插进正文，带有视频或文件时一起放进草稿
				const files = [...event.clipboardData.files];
				if (sortChatFiles(files).pictures.length === files.length) return;
				event.preventDefault();
				event.stopPropagation();
				composer.addFiles(files);
			}}
			className="flex max-h-[50%] min-h-0 shrink-0 flex-col border-t border-border bg-card px-(--chat-gutter) pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:pb-3"
		>
			<div className="relative flex min-h-0 w-full flex-col">
				<div className="-m-1 min-h-0 overflow-y-auto p-1">
					<ChatRichInput
						inputClassName="min-h-10 py-2 text-[15px] leading-6"
						inlineHeader={
							<>
								{(replyTarget || composer.canChooseImageSendMode) && (
									<div className="divide-y divide-border border-b border-border">
										{replyTarget && (
											<div className="flex items-center gap-2 px-3 py-1.5">
												<Reply className="size-3.5 shrink-0 text-muted-foreground" />
												<div className="flex min-w-0 flex-1 items-baseline gap-2 text-xs">
													<span className="max-w-1/2 shrink-0 truncate font-semibold text-primary">
														回复{" "}
														{replyTarget.sender.display_name ||
															replyTarget.sender.username}
													</span>
													<span className="truncate text-muted-foreground">
														{stripPlaceholdersForPreview(
															replyTarget.content ?? "",
															replyTarget.mentions,
														).trim() ||
															(replyTarget.type === "image"
																? "图片消息"
																: replyTarget.type === "video"
																	? "视频消息"
																	: replyTarget.type === "voice"
																		? "语音消息"
																		: replyTarget.type ===
																				"file"
																			? replyTarget.media?.[0]
																					?.name ||
																				"文件消息"
																			: replyTarget.type ===
																					"music_share"
																				? replyTarget
																						.music_share
																						?.title
																					? `歌曲：${replyTarget.music_share.title}`
																					: "音乐分享"
																				: "文本消息")}
													</span>
												</div>
												<Button
													aria-label="取消回复"
													iconOnly
													onClick={onCancelReply}
													size="sm"
													variant="ghost"
												>
													<X {...iconProps(14)} />
												</Button>
											</div>
										)}
										{composer.canChooseImageSendMode && (
											<div className="flex items-center justify-between gap-2 px-3 py-1.5">
												<div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
													<Images className="size-3.5 shrink-0" />
													<span className="truncate">
														已选 {composer.imageCount} 张图片
													</span>
												</div>
												<Segmented
													aria-label="多图发送方式"
													size="sm"
													value={composer.imageSendMode}
													onValueChange={composer.setImageSendMode}
													segments={[
														{ value: "merged", label: "合并发送" },
														{ value: "separate", label: "单独发送" },
													]}
												/>
											</div>
										)}
									</div>
								)}
								{composer.files.length > 0 && (
									<ComposerFiles
										files={composer.files}
										onRemove={composer.removeFile}
									/>
								)}
							</>
						}
						ref={composer.editorRef}
						value={composer.content}
						initialImageUploads={composer.images}
						onChange={composer.onContentChange}
						onInstantEmoji={composer.sendInstantEmoji}
						onSubmit={composer.sendMessage}
						editorLabel="消息内容"
						enableEmoji
						enableImage
						inlineImages
						uploadPurpose="chat"
						submitOnEnter
						compact
						layout="inline"
						placeholder={placeholder}
						resetNonce={composer.resetNonce}
						onImageUploadsChange={composer.onImagesChange}
						mentionCandidates={composer.mentionCandidates}
						commandCandidates={composer.commandCandidates}
						commandsLoading={composer.commandsLoading}
						inlineOverlay={
							recording
								? {
										// 按住时让输入框继续持有焦点，软键盘不收起，按钮才不会从手指下移开
										keepFocus: hold.holding,
										content: (
											<VoiceRecorderBar
												ref={recorderRef}
												voice={voice}
												hold={hold}
												onCancel={cancelVoice}
											/>
										),
									}
								: undefined
						}
						renderInlineActions={({ emojiPicker }) => ({
							start: (
								<ComposerAttachments
									items={[
										{
											icon: ImagePlay,
											label: "图片和视频",
											onSelect: () => mediaInputRef.current?.click(),
										},
										{
											icon: FileText,
											label: "文件",
											onSelect: () => fileInputRef.current?.click(),
										},
										{
											icon: Music,
											label: "音乐",
											onSelect: () => setMusicDialogOpen(true),
										},
									]}
								/>
							),
							end: emojiPicker,
						})}
						toolbarEnd={
							<Button
								ref={actionRef}
								aria-label={action.label}
								title={action.title}
								loading={
									!hold.holding &&
									(voice.status === "starting" || voice.status === "encoding")
								}
								iconOnly
								size="sm"
								variant={sends ? "primary" : "ghost"}
								className="touch-none select-none [-webkit-touch-callout:none]"
								{...hold.handlers}
								onClick={() => {
									if (!hold.consumeClick()) action.run();
								}}
							>
								{sends ? <Send className="size-4" /> : <Mic className="size-4" />}
							</Button>
						}
					/>
					<input
						ref={mediaInputRef}
						type="file"
						multiple
						accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
						aria-label="选择图片或视频"
						className="hidden"
						onChange={(event) => {
							const files = [...(event.target.files ?? [])];
							event.target.value = "";
							if (files.length > 0) composer.addFiles(files);
						}}
					/>
					<input
						ref={fileInputRef}
						type="file"
						multiple
						accept={CHAT_FILE_ACCEPT}
						aria-label="选择文件"
						className="hidden"
						onChange={(event) => {
							const files = [...(event.target.files ?? [])];
							event.target.value = "";
							if (files.length > 0) composer.addFiles(files, true);
						}}
					/>
					{hold.holding && (
						<VoiceHoldButton anchorRef={actionRef} voice={voice} hold={hold} />
					)}
					<ShareMusicDialog
						open={musicDialogOpen}
						onOpenChange={setMusicDialogOpen}
						onSelect={(song, caption) => {
							composer.sendMusicShare(song, caption);
							setMusicDialogOpen(false);
						}}
					/>
				</div>
			</div>
			{drag && dropTarget && createPortal(<FileDropOverlay drag={drag} />, dropTarget)}
		</div>
	);
}
