import type { ImageUploadTask, UploadStep } from "@shared/lib/image-upload-task";
import { formatFileSize, getExtension } from "@shared/ui/file-preview/utils/mime-utils";
import { formatTime } from "@shared/ui/video-preview/utils/format";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { RotateCw, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DraftFile } from "../hooks/use-chat-draft";
import type { VideoQuality, VideoSummary } from "../lib/video-quality";
import { ComposerVideoQuality } from "./ComposerVideoQuality";
import { FilePage } from "./FilePage";
import { FillingDrop } from "./FillingDrop";

export type UploadState = {
	status: "uploading" | "done" | "failed";
	progress: number;
	step?: UploadStep;
};

/** 放进草稿就开始上传，发送时接着用同一个任务。 */
function useUpload(task: ImageUploadTask, onChange?: (state: UploadState) => void) {
	const [state, setState] = useState<UploadState>(() => ({
		status: task.result ? "done" : "uploading",
		progress: task.progress,
	}));
	const [attempt, setAttempt] = useState(0);
	useEffect(() => onChange?.(state), [state, onChange]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: attempt 用来重新上传
	useEffect(() => {
		let active = true;
		const report = (next: UploadState) => {
			if (active) setState(next);
		};
		task.upload((progress) => report({ status: "uploading", progress, step: task.step })).then(
			() => report({ status: "done", progress: 100 }),
			() => report({ status: "failed", progress: 0 }),
		);
		return () => {
			active = false;
		};
	}, [task, attempt]);
	return { ...state, retry: () => setAttempt((current) => current + 1) };
}

/** 盖在预览上的上传进度，失败时在同一位置换成重试。 */
function UploadMark({
	name,
	upload,
	video,
}: {
	name: string;
	upload: ReturnType<typeof useUpload>;
	video: boolean;
}) {
	if (upload.status === "done") return null;
	if (upload.status === "failed") {
		return (
			<button
				type="button"
				aria-label={`重新上传 ${name}`}
				title="上传失败，点击重试"
				onClick={upload.retry}
				className="absolute top-2.5 left-1/2 z-1 grid size-8 -translate-x-1/2 place-items-center rounded-full bg-destructive text-destructive-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
			>
				<RotateCw {...iconProps(16)} />
			</button>
		);
	}
	return (
		<span
			role="progressbar"
			aria-label={`正在上传 ${name}`}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={upload.progress}
			className={cn(
				"absolute inset-0 grid place-items-center rounded-2xl",
				video && "bg-(--image-overlay) text-(--image-overlay-foreground)",
			)}
		>
			{/* 文件的进度直接灌在纸里 */}
			{video && <FillingDrop level={upload.progress / 100} />}
		</span>
	);
}

interface DraftTileProps {
	item: DraftFile;
	/** 同时放进来的几个依次弹出，这是其中第几个。 */
	order: number;
	/** 视频怎么都发不了，不显示进度和重试。 */
	blocked: boolean;
	onRemove: () => void;
	onUploadChange: (id: string, state: UploadState) => void;
}

function DraftTile({ item, order, blocked, onRemove, onUploadChange }: DraftTileProps) {
	const { file, previewURL } = item.task;
	const upload = useUpload(
		item.task,
		useCallback((state) => onUploadChange(item.id, state), [item.id, onUploadChange]),
	);
	const [duration, setDuration] = useState<number>();
	const still = useReducedMotion();
	const [delay] = useState(still ? 0 : order * 0.04);
	const extension = getExtension(file.name).toUpperCase();
	const video = item.kind === "video";
	return (
		<motion.li
			layout="position"
			initial={{ scale: still ? 1 : 0.2 }}
			animate={{ scale: 1 }}
			exit={{ scale: still ? 1 : 0, opacity: 0, transition: { duration: 0.12 } }}
			transition={{ type: "spring", stiffness: 380, damping: 21, delay }}
			title={`${file.name} · ${formatFileSize(file.size)}`}
			className="relative size-18.5 shrink-0"
		>
			{video ? (
				<>
					<video
						aria-label={file.name}
						src={`${previewURL}#t=0.001`}
						muted
						playsInline
						preload="metadata"
						onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
						className="size-full rounded-2xl bg-(--image-overlay-strong) object-cover"
					/>
					{duration !== undefined && Number.isFinite(duration) && (
						<span className="absolute bottom-1 right-1 rounded-full bg-(--image-overlay-strong) px-1.5 text-[11px] leading-4 tabular-nums text-(--image-overlay-foreground)">
							{formatTime(duration)}
						</span>
					)}
				</>
			) : (
				<div className="flex size-full flex-col items-center justify-center gap-1 rounded-2xl bg-muted p-1">
					<FilePage
						name={file.name}
						mimeType={file.type}
						level={upload.status === "done" ? undefined : upload.progress / 100}
						className="h-8 w-6.5"
					/>
					<span className="max-w-full truncate px-0.5 text-[11px] text-muted-foreground">
						{file.name}
					</span>
					<span className="sr-only">
						{upload.status === "failed"
							? "上传失败"
							: `${extension ? `${extension}，` : ""}${formatFileSize(file.size)}`}
					</span>
				</div>
			)}
			{!(blocked && video) && <UploadMark name={file.name} upload={upload} video={video} />}
			<button
				type="button"
				aria-label={`移除 ${file.name}`}
				onClick={onRemove}
				className="absolute -right-1.25 -top-1.25 grid size-6.5 place-items-center rounded-full bg-foreground text-card transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
			>
				<X {...iconProps(14)} />
			</button>
		</motion.li>
	);
}

/** 等待发送的视频和文件，排在正文上方，一个文件发一条消息。 */
export function ComposerFiles({
	files,
	onRemove,
	videos,
	onVideoQualityChange,
}: {
	files: readonly DraftFile[];
	onRemove: (id: string) => void;
	videos?: VideoSummary;
	onVideoQualityChange: (quality: VideoQuality) => void;
}) {
	const [uploads, setUploads] = useState<Record<string, UploadState>>({});
	const noteUpload = useCallback(
		(id: string, state: UploadState) => setUploads((all) => ({ ...all, [id]: state })),
		[],
	);
	const shown = useRef(0);
	const settled = Math.min(shown.current, files.length);
	useEffect(() => {
		shown.current = files.length;
	}, [files.length]);
	return (
		<div>
			<div className="flex gap-2 overflow-x-auto px-3.5 pt-3 pb-0.5">
				<ul aria-label="待发送的视频和文件" className="flex gap-2">
					<AnimatePresence>
						{files.map((item, index) => (
							<DraftTile
								key={item.id}
								item={item}
								order={Math.max(0, index - settled)}
								blocked={videos?.tooBig ?? false}
								onRemove={() => onRemove(item.id)}
								onUploadChange={noteUpload}
							/>
						))}
					</AnimatePresence>
				</ul>
			</div>
			{videos && (
				<ComposerVideoQuality
					videos={videos}
					uploads={files.flatMap((item) =>
						item.kind === "video" ? (uploads[item.id] ?? []) : [],
					)}
					onChange={onVideoQualityChange}
				/>
			)}
		</div>
	);
}
