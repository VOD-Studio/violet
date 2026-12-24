import { iconProps } from "@violet/ui";
import { Clock, HardDrive, Monitor } from "lucide-react";
import type { VideoMetadata } from "../types/video-preview-types";
import { formatBytes, formatTime } from "../utils/format";

/** 画面下方的尺寸、时长与体积，缺哪项就不显示哪项。 */
export function VideoInfo({ width, height, duration, size }: VideoMetadata) {
	const items = [
		{ icon: Monitor, label: "分辨率", value: width && height ? `${width}×${height}` : "" },
		{ icon: Clock, label: "时长", value: duration ? formatTime(duration) : "" },
		{ icon: HardDrive, label: "体积", value: size !== undefined ? formatBytes(size) : "" },
	].filter((item) => item.value);
	if (items.length === 0) return null;
	return (
		<dl className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-card px-3 py-2 text-xs text-muted-foreground">
			{items.map(({ icon: Icon, label, value }) => (
				<div key={label} className="flex items-center gap-1.5">
					<dt>
						<Icon {...iconProps(12)} aria-label={label} role="img" />
					</dt>
					<dd className="font-medium text-foreground tabular-nums">{value}</dd>
				</div>
			))}
		</dl>
	);
}
