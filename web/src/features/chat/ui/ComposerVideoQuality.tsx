import { uploadSpeed } from "@entities/media/lib/upload-speed";
import {
	iconProps,
	WaterMenu,
	WaterMenuContent,
	WaterMenuItem,
	WaterMenuTrigger,
} from "@violet/ui";
import { cn } from "cn";
import { Check, ChevronDown } from "lucide-react";
import {
	formatMegabytes,
	formatUploadTime,
	type VideoQuality,
	type VideoSummary,
} from "../lib/video-quality";
import type { UploadState } from "./ComposerFiles";
import { uploadStepLabel } from "./MessageDeliveryStatus";

const LABELS: Record<VideoQuality, string> = {
	"720p": "720p",
	"1080p": "1080p",
	original: "原画",
};

/** 压缩后的大小是估算，原片是准数。 */
const sizeOf = (quality: VideoQuality, bytes: number) =>
	`${quality === "original" ? "" : "约 "}${formatMegabytes(bytes)}`;

/** 按最近的上传速度估计，还没传过东西时没有。 */
function timeOf(bytes: number) {
	const speed = uploadSpeed();
	return speed && `传完约 ${formatUploadTime(bytes / speed)}`;
}

/** 现在压缩或上传到哪了；几个视频时只说传好几个。 */
function progressOf(uploads: readonly UploadState[]) {
	const failed = uploads.filter(({ status }) => status === "failed").length;
	if (failed) return { text: "没传上去，点视频重试", failed: true };
	const done = uploads.filter(({ status }) => status === "done").length;
	if (uploads.length > 0 && done === uploads.length) return { text: "传好了" };
	if (uploads.length > 1) return { text: `传好 ${done}/${uploads.length}` };
	const step = uploads[0]?.step;
	return step && { text: uploadStepLabel(step) };
}

export interface ComposerVideoQualityProps {
	videos: VideoSummary;
	/** 每个视频的上传状态。 */
	uploads: readonly UploadState[];
	onChange: (quality: VideoQuality) => void;
}

/** 待发视频下面的一行：清晰度、大概多大、要传多久、现在到哪了。 */
export function ComposerVideoQuality({ videos, uploads, onChange }: ComposerVideoQualityProps) {
	const { choices, quality, bytes, count, tooBig, unsupported } = videos;
	if (tooBig) {
		return (
			<p role="alert" className="px-4.5 pt-3 text-sm text-(--destructive-text)">
				{unsupported ? "视频有 " : "压完还有约 "}
				{formatMegabytes(bytes)}，最多发 50 MB
			</p>
		);
	}
	const time = timeOf(bytes);
	const progress = progressOf(uploads);
	const selectable = choices.length > 1;
	const size = `${count > 1 ? `${count} 个共` : ""}${sizeOf(quality, bytes)}`;
	return (
		<div className="flex min-h-11 items-center gap-2.5 px-3.5 pt-2.5 text-sm text-muted-foreground tabular-nums">
			{selectable && (
				<WaterMenu modal={false}>
					<WaterMenuTrigger
						aria-label={`清晰度 ${LABELS[quality]}`}
						className="relative flex h-8.5 shrink-0 items-center gap-1 rounded-full bg-muted pr-2.5 pl-3.5 font-semibold text-foreground hover:bg-selected focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-[state=open]:bg-selected pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1.5 pointer-coarse:after:inset-x-0"
					>
						{LABELS[quality]}
						<ChevronDown {...iconProps(16)} />
					</WaterMenuTrigger>
					<WaterMenuContent
						aria-label="视频清晰度"
						className="chat-lake min-w-68"
						align="start"
						// 让开上面那排缩略图，和输入框左边对齐
						side="top"
						sideOffset={106}
						alignOffset={-14}
					>
						{choices.map((choice) => {
							const chosen = choice.quality === quality;
							const wait = timeOf(choice.bytes);
							return (
								<WaterMenuItem
									key={choice.quality}
									role="menuitemradio"
									aria-checked={chosen}
									disabled={choice.disabled}
									onSelect={() => {
										if (!chosen) onChange(choice.quality);
									}}
									className="min-h-15"
								>
									<span className="grid flex-1">
										<span className="font-semibold">
											{LABELS[choice.quality]}
										</span>
										<span className="text-[13px] leading-5 text-muted-foreground tabular-nums">
											{sizeOf(choice.quality, choice.bytes)}
											{choice.disabled ? "，超过 50 MB" : wait && `，${wait}`}
										</span>
									</span>
									{chosen && <Check className="text-primary" />}
								</WaterMenuItem>
							);
						})}
					</WaterMenuContent>
				</WaterMenu>
			)}
			{!progress?.failed && (
				<span className={cn("min-w-0 truncate", !selectable && "pl-1")}>
					{!selectable && unsupported && "这里压不了，发原片 "}
					{!selectable && !unsupported && "原片 "}
					{size}
					{time && <span className={cn(progress && "max-sm:hidden")}>，{time}</span>}
				</span>
			)}
			{progress && (
				<span
					className={cn(
						"shrink-0",
						progress.failed ? "text-(--destructive-text)" : "ml-auto",
					)}
				>
					{progress.text}
				</span>
			)}
		</div>
	);
}
