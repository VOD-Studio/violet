import { WaterButton } from "@violet/ui";

export interface LoadFailedProps {
	/** 没读到的是什么，例如“文章”。 */
	what: string;
	retrying: boolean;
	onRetry: () => void;
}

/** 首页一块内容没读到时，原地重试。 */
export function LoadFailed({ what, retrying, onRetry }: LoadFailedProps) {
	return (
		<div role="alert" className="flex flex-wrap items-center gap-4 py-6 text-muted-foreground">
			<span>{what}没有读到。</span>
			<WaterButton variant="soft" size="sm" disabled={retrying} onClick={onRetry}>
				再试一次
			</WaterButton>
		</div>
	);
}
