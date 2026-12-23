import { formatTime } from "@shared/ui/audio-preview/utils/format";
import { stripPlaceholdersForPreview } from "@shared/ui/rich-text-input/use-rich-text-input";
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	iconProps,
	Segmented,
} from "@violet/ui";
import { Images, Mic, Plus, Reply, Send, X } from "lucide-react";
import { useRef, useState } from "react";
import { type UseMessageComposerOptions, useMessageComposer } from "../hooks/use-message-composer";
import { MAX_VOICE_SECONDS } from "../hooks/use-voice-recorder";
import { CHAT_FILE_ACCEPT } from "../lib/chat-file";
import { ChatRichInput } from "./ChatRichInput";
import { ShareMusicDialog } from "./ShareMusicDialog";

/** 回复预览与输入栏共用一张纸面。 */
export interface MessageComposerProps extends UseMessageComposerOptions {
	/** 当前会话的展示名，用于群聊和私信输入提示。 */
	conversationTitle?: string;
}

export function MessageComposer({
	inputRef,
	conversationID,
	conversationKind = "direct",
	conversationTitle,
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
	const { commands } = composer;
	const inputAction = useRef<(() => void) | null>(null);
	const videoInputRef = useRef<HTMLInputElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [musicDialogOpen, setMusicDialogOpen] = useState(false);
	const { voice } = composer;
	const recording = voice.status !== "idle";
	const placeholder =
		conversationKind === "channel"
			? `在 ${conversationTitle} 说点什么，输入 / 召唤角色`
			: conversationTitle
				? `发给 ${conversationTitle}…`
				: "发送消息…";

	return (
		<div
			ref={composer.composerRef}
			onKeyDown={composer.onKeyDown}
			className="flex max-h-[50%] min-h-0 shrink-0 flex-col border-t border-border bg-card px-(--chat-gutter) pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 md:pb-3"
		>
			<div className="relative flex min-h-0 w-full flex-col">
				<div className="-m-1 min-h-0 overflow-y-auto p-1">
					<ChatRichInput
						inputClassName="min-h-10 py-2 text-[15px] leading-6"
						inlineHeader={
							(replyTarget || recording || composer.canChooseImageSendMode) && (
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
													).trim() ||
														(replyTarget.type === "image"
															? "图片消息"
															: replyTarget.type === "video"
																? "视频消息"
																: replyTarget.type === "voice"
																	? "语音消息"
																	: replyTarget.type === "file"
																		? replyTarget.media?.[0]
																				?.name || "文件消息"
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
									{recording && (
										<div className="flex items-center gap-2 px-3 py-1.5">
											<Mic className="size-3.5 shrink-0 text-destructive" />
											<span
												role="status"
												className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
											>
												{voice.status === "starting"
													? "正在打开麦克风…"
													: voice.status === "encoding"
														? "正在处理录音…"
														: "正在录音"}
											</span>
											{voice.status === "recording" && (
												<span className="text-xs tabular-nums text-muted-foreground">
													{formatTime(voice.seconds)} /{" "}
													{formatTime(MAX_VOICE_SECONDS)}
												</span>
											)}
											<Button
												onClick={voice.cancel}
												size="sm"
												variant="ghost"
											>
												取消
											</Button>
											<Button
												disabled={voice.status !== "recording"}
												onClick={voice.finish}
												size="sm"
												variant="primary"
											>
												发送语音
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
							)
						}
						ref={composer.editorRef}
						value={composer.content}
						initialImageUploads={composer.images}
						onChange={composer.onContentChange}
						onInstantEmoji={composer.sendInstantEmoji}
						onSubmit={composer.sendMessage}
						onSlashQueryChange={commands.onQueryChange}
						onSlashKeyDown={commands.onKeyDown}
						slashSuggestions={commands.suggestions}
						slashListboxId={commands.listboxId}
						slashActiveOptionId={commands.activeOptionId}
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
						renderInlineActions={({
							attachImage,
							canAttachImage,
							startMention,
							emojiPicker,
						}) => ({
							start: (
								<DropdownMenu
									modal={false}
									onOpenChange={(open) => {
										if (open) inputAction.current = null;
									}}
								>
									<DropdownMenuTrigger asChild>
										<Button
											aria-label="添加内容"
											iconOnly
											size="sm"
											title="添加图片、视频、文件、语音、音乐、提及成员或召唤角色"
											variant="ghost"
										>
											<Plus className="size-5" />
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent
										align="start"
										side="top"
										onCloseAutoFocus={(event) => {
											const action = inputAction.current;
											inputAction.current = null;
											if (action) {
												event.preventDefault();
												action();
											}
										}}
									>
										{attachImage && (
											<DropdownMenuItem
												disabled={!canAttachImage}
												onSelect={attachImage}
											>
												添加图片
											</DropdownMenuItem>
										)}
										<DropdownMenuItem
											onSelect={() => {
												videoInputRef.current?.click();
											}}
										>
											发送视频
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() => {
												fileInputRef.current?.click();
											}}
										>
											发送文件
										</DropdownMenuItem>
										<DropdownMenuItem
											disabled={recording}
											onSelect={voice.start}
										>
											录制语音
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() => {
												setMusicDialogOpen(true);
											}}
										>
											分享音乐
										</DropdownMenuItem>
										<DropdownMenuItem
											disabled={!startMention}
											onSelect={() => {
												inputAction.current = startMention;
											}}
										>
											提及成员
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() => {
												inputAction.current = commands.toggleMenu;
											}}
										>
											召唤角色
										</DropdownMenuItem>
									</DropdownMenuContent>
								</DropdownMenu>
							),
							end: emojiPicker,
						})}
						toolbarEnd={
							<Button
								aria-label="发送消息"
								title="发送（Enter），Shift+Enter 换行"
								disabled={!composer.canSend}
								onClick={composer.sendMessage}
								iconOnly
								size="sm"
								variant="primary"
							>
								<Send className="size-4" />
							</Button>
						}
					/>
					<input
						ref={videoInputRef}
						type="file"
						accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
						aria-label="选择视频文件"
						className="hidden"
						onChange={(event) => {
							const file = event.target.files?.[0];
							event.target.value = "";
							if (file) {
								composer.sendVideo(file);
							}
						}}
					/>
					<input
						ref={fileInputRef}
						type="file"
						accept={CHAT_FILE_ACCEPT}
						aria-label="选择文件"
						className="hidden"
						onChange={(event) => {
							const file = event.target.files?.[0];
							event.target.value = "";
							if (file) {
								composer.sendDocument(file);
							}
						}}
					/>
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
		</div>
	);
}
