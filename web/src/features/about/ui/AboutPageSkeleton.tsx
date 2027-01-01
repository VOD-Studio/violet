import { LakePage, LakeRetry, Shimmer } from "@shared/ui/lake-page";

/** 站点设置还没到时先占住页头和那张图的位置。 */
export function AboutPageSkeleton() {
	return (
		<LakePage aria-busy="true" aria-label="正在加载关于页">
			<Shimmer className="mb-3 h-16 w-105" />
			<Shimmer className="mb-8 h-6 w-75" />
			<Shimmer className="h-82 w-full rounded-[40px]" />
		</LakePage>
	);
}

export interface AboutPageErrorProps {
	onRetry: () => void;
	isRetrying: boolean;
}

/** 站点设置取不到，整页都排不出来。 */
export function AboutPageError({ onRetry, isRetrying }: AboutPageErrorProps) {
	return (
		<LakePage>
			<LakeRetry
				title="关于页没加载出来"
				description="可能是网断了一下。"
				retrying={isRetrying}
				onRetry={onRetry}
			/>
		</LakePage>
	);
}
