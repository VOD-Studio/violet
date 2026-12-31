import { WaterButton, WaterSegments } from "@violet/ui";
import { cn } from "cn";
import { ArrowUp, ChartNoAxesColumn, FileText, ImagePlay, Mic, Music } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFileDrop } from "../hooks/use-file-drop";
import { type UseMessageComposerOptions, useMessageComposer } from "../hooks/use-message-composer";
import { useSecondsLeft } from "../hooks/use-seconds-left";
import { useVoiceHold } from "../hooks/use-voice-hold";
import { CHAT_FILE_ACCEPT, sortChatFiles } from "../lib/chat-file";
import { scatter } from "../lib/particles";
import { ChatRichInput } from "./ChatRichInput";
import { ComposerAttachments } from "./ComposerAttachments";
import { ComposerFiles } from "./ComposerFiles";
import { COMPOSER_DOCK } from "./ComposerGate";
import { ComposerReply } from "./ComposerReply";
import { FileDropOverlay } from "./FileDropOverlay";
import { ComposerSkin } from "./lake/ComposerSkin";
import { ShareMusicDialog } from "./ShareMusicDialog";
import { PollDialog } from "./tools/PollDialog";
import { VoiceHoldButton, VoiceRecorderBar } from "./VoiceRecorder";

/** 输入栏：回复、待发的文件和文字在同一块底上，右端的圆钮录音或发送。 */
export interface MessageComposerProps extends Omit<UseMessageComposerOptions, "hold"> {
	/** 当前会话的展示名，用于群聊和私信输入提示。 */
	conversationTitle?: string;
	/** 拖文件进来的接收范围，须是定位元素；不传时不接收拖放。 */
	dropTarget?: HTMLElement | null;
	/** 自己受慢速模式限制时，到 `until`（毫秒时间戳）才能再发。 */
	slowMode?: { until: number };
	/** 这个会话里能不能发起投票。 */
	canPoll?: boolean;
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
	slowMode,
	canPoll = false,
}: MessageComposerProps) {
	const slowWait = useSecondsLeft(slowMode?.until ?? 0);
	const composer = useMessageComposer({
		inputRef,
		conversationID,
		conversationKind,
		currentUserID,
		currentUser,
		replyTarget,
		onCancelReply,
		onMessageSent,
		hold: (count) => {
			if (!slowMode) return undefined;
			if (slowWait > 0) return `慢速模式，${slowWait} 秒后能再发`;
			return count > 1 ? "慢速模式下一次只能发一条" : undefined;
		},
	});
	const fileInputRef = useRef<HTMLInputElement>(null);
	const mediaInputRef = useRef<HTMLInputElement>(null);
	const actionRef = useRef<HTMLButtonElement>(null);
	const recorderRef = useRef<HTMLDivElement>(null);
	const [polling, setPolling] = useState(false);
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
			? "加一句说明"
			: slowWait > 0
				? `慢速模式，${slowWait} 秒后能再发`
				: conversationKind === "saved"
					? "写给自己"
					: conversationKind === "channel"
						? `在 ${conversationTitle} 说点什么`
						: conversationTitle
							? `发给 ${conversationTitle}`
							: "发送消息";

	return (
		<div
			ref={composer.composerRef}
			data-chat-composer=""
			onKeyDown={onKeyDown}
			onPasteCapture={(event) => {
				// 只有图片时由输入框插进正文，带有视频或文件时一起放进草稿
				const files = [...event.clipboardData.files];
				if (sortChatFiles(files).pictures.length === files.length) return;
				event.preventDefault();
				event.stopPropagation();
				composer.addFiles(files);
			}}
			className={cn("flex max-h-[50%] min-h-0 flex-col", COMPOSER_DOCK)}
		>
			<div className="relative mx-auto flex min-h-0 w-full max-w-205 flex-col">
				<ComposerSkin split={sends || recording} />
				<div
					className="relative -m-1 min-h-0 overflow-y-auto p-1 [clip-path:inset(var(--composer-gap,0px)_0_0)]"
					onScrollCapture={(event) => {
						// 文字滚上去以后，上沿淡出
						const target = event.target;
						if (target instanceof HTMLElement && target.role === "textbox") {
							target.toggleAttribute("data-scrolled", target.scrollTop > 2);
						}
					}}
				>
					<ChatRichInput
						className="min-h-13.5 rounded-none bg-transparent! p-0 shadow-none! before:hidden"
						inputClassName="my-1.5 min-h-10.5 max-h-38.5 [scrollbar-width:none] px-1 py-2.5 text-base leading-5.5 data-scrolled:mask-t-from-[calc(100%-14px)] md:text-[15px]"
						emojiButtonClassName="size-10.5 rounded-full text-muted-foreground [&_svg]:size-6"
						inlineHeader={
							// 右边是圆钮的位置，底在那里已经断开
							<div className="me-15">
								{replyTarget && (
									<ComposerReply message={replyTarget} onCancel={onCancelReply} />
								)}
								{composer.canChooseImageSendMode && (
									<div className="flex items-center justify-between gap-2 pt-2.5 ps-4.5 pe-3">
										<span className="min-w-0 truncate text-sm text-muted-foreground">
											已选 {composer.imageCount} 张图片
										</span>
										<WaterSegments
											className="shrink-0"
											label="多图发送方式"
											value={composer.imageSendMode}
											onValueChange={composer.setImageSendMode}
											segments={[
												{ value: "merged", label: "合并发送" },
												{ value: "separate", label: "单独发送" },
											]}
										/>
									</div>
								)}
								{composer.files.length > 0 && (
									<ComposerFiles
										files={composer.files}
										onRemove={composer.removeFile}
										videos={composer.videos}
										onVideoQualityChange={composer.setVideoQuality}
									/>
								)}
							</div>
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
								<div className="p-1.5 pe-0">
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
											...(canPoll
												? [
														{
															icon: ChartNoAxesColumn,
															label: "投票",
															onSelect: () => setPolling(true),
														},
													]
												: []),
										]}
									/>
								</div>
							),
							end: <div className="py-1.5 pe-2.5">{emojiPicker}</div>,
						})}
						toolbarEnd={
							<WaterButton
								ref={actionRef}
								aria-label={action.label}
								title={action.title}
								disabled={!recording && composer.videos?.tooBig}
								loading={
									!hold.holding &&
									(voice.status === "starting" || voice.status === "encoding")
								}
								iconOnly
								variant="ghost"
								className={cn(
									"size-13.5 touch-none select-none [-webkit-touch-callout:none]",
									sends
										? "bg-(--lake-mine-to) text-(--lake-mine-ink) hover:bg-(--lake-mine-from) hover:text-(--lake-mine-ink)"
										: "bg-card text-foreground hover:bg-card hover:text-primary",
								)}
								{...hold.handlers}
								onClick={() => {
									if (!hold.consumeClick()) action.run();
								}}
							>
								{sends ? (
									<ArrowUp className="size-6" />
								) : (
									<Mic className="size-6" />
								)}
							</WaterButton>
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
					{polling && (
						<PollDialog
							conversationID={conversationID}
							onClose={() => setPolling(false)}
						/>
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
