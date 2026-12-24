import type { ImageUploadTask } from "@shared/lib/image-upload-task";
import {
	formatFileSize,
	getExtension,
	getFileInfo,
} from "@shared/ui/file-preview/utils/mime-utils";
import { formatTime } from "@shared/ui/video-preview/utils/format";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { RotateCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { DraftFile } from "../hooks/use-chat-draft";

type UploadState = { status: "uploading" | "done" | "failed"; progress: number };

/** 放进草稿就开始上传，发送时接着用同一个任务。 */
function useUpload(task: ImageUploadTask) {
	const [state, setState] = useState<UploadState>(() => ({
		status: task.result ? "done" : "uploading",
		progress: task.progress,
	}));
	const [attempt, setAttempt] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: attempt 用来重新上传
	useEffect(() => {
		let active = true;
		const report = (next: UploadState) => {
			if (active) setState(next);
		};
		task.upload((progress) => report({ status: "uploading", progress })).then(
			() => report({ status: "done", progress: 100 }),
			() => report({ status: "failed", progress: 0 }),
		);
		return () => {
			active = false;
		};
	}, [task, attempt]);
	return { ...state, retry: () => setAttempt((current) => current + 1) };
}

/** 左下角的上传进度，失败时在同一位置换成重试。 */
function UploadMark({ name, upload }: { name: string; upload: ReturnType<typeof useUpload> }) {
	if (upload.status === "done") return null;
	if (upload.status === "failed") {
		return (
			<button
				type="button"
				aria-label={`重新上传 ${name}`}
				title="上传失败，点击重试"
				onClick={upload.retry}
				className="absolute bottom-1 left-1 grid size-6 place-items-center rounded-full bg-destructive text-destructive-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
			>
				<RotateCw {...iconProps(14)} />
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
			className="absolute bottom-1 left-1 grid size-6 place-items-center rounded-full bg-(--image-overlay-strong) text-(--image-overlay-foreground)"
		>
			<svg aria-hidden="true" viewBox="0 0 24 24" className="size-full -rotate-90">
				<circle
					cx={12}
					cy={12}
					r={7}
					fill="none"
					stroke="currentColor"
					strokeWidth={2.5}
					className="opacity-30"
				/>
				<circle
					cx={12}
					cy={12}
					r={7}
					fill="none"
					stroke="currentColor"
					strokeWidth={2.5}
					strokeLinecap="round"
					pathLength={100}
					strokeDasharray={`${Math.max(4, upload.progress)} 100`}
					className="transition-[stroke-dasharray] duration-300 motion-reduce:transition-none"
				/>
			</svg>
		</span>
	);
}

function DraftTile({ item, onRemove }: { item: DraftFile; onRemove: () => void }) {
	const { file, previewURL } = item.task;
	const upload = useUpload(item.task);
	const [duration, setDuration] = useState<number>();
	const { icon: Icon } = getFileInfo(file.type, file.name);
	const extension = getExtension(file.name).toUpperCase();
	const video = item.kind === "video";
	return (
		<li
			title={file.name}
			className={cn(
				"relative h-16 shrink-0 animate-in duration-200 fade-in zoom-in-95 motion-reduce:animate-none",
				video ? "w-24" : "w-56",
			)}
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
						className="size-full rounded-xl bg-(--image-overlay-strong) object-cover"
					/>
					{duration !== undefined && Number.isFinite(duration) && (
						<span className="absolute bottom-1 right-1 rounded-full bg-(--image-overlay-strong) px-1.5 text-[11px] leading-4 tabular-nums text-(--image-overlay-foreground)">
							{formatTime(duration)}
						</span>
					)}
				</>
			) : (
				<div className="flex size-full items-center gap-2.5 rounded-xl bg-muted p-2 pe-8">
					<span
						aria-hidden="true"
						className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
					>
						<Icon className="size-5" />
					</span>
					<span className="min-w-0 flex-1">
						<span className="block truncate text-sm font-medium">{file.name}</span>
						<span className="block truncate text-xs tabular-nums text-muted-foreground">
							{upload.status === "failed"
								? "上传失败"
								: `${extension ? `${extension} · ` : ""}${formatFileSize(file.size)}`}
						</span>
					</span>
				</div>
			)}
			<UploadMark name={file.name} upload={upload} />
			<button
				type="button"
				aria-label={`移除 ${file.name}`}
				onClick={onRemove}
				className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-(--image-overlay-strong) text-(--image-overlay-foreground) transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
			>
				<X {...iconProps(14)} />
			</button>
		</li>
	);
}

/** 等待发送的视频和文件，排在正文上方，一个文件发一条消息。 */
export function ComposerFiles({
	files,
	onRemove,
}: {
	files: readonly DraftFile[];
	onRemove: (id: string) => void;
}) {
	return (
		<ul aria-label="待发送的视频和文件" className="flex gap-2 overflow-x-auto p-2">
			{files.map((item) => (
				<DraftTile key={item.id} item={item} onRemove={() => onRemove(item.id)} />
			))}
		</ul>
	);
}
