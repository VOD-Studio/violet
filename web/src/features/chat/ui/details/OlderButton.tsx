import { WaterButton } from "@violet/ui";
import type { MessageSearchResult } from "../../api/message-tools";
import { ListBones, ListNote } from "../ListStates";

export interface OlderButtonProps {
	found: MessageSearchResult;
	/** 找到的里面一个能显示的都没有。 */
	empty: boolean;
	emptyText: string;
}

/** 图片和文件下面的「再往前找」；还在读、没读到和一个都没有时各说一句话。 */
export function OlderButton({ found, empty, emptyText }: OlderButtonProps) {
	const { hasNextPage, isFetchingNextPage, isPending, isError } = found;
	if (isPending) return <ListBones small count={4} />;
	if (isError && empty) {
		return (
			<ListNote
				title="没读到"
				action={
					<WaterButton size="sm" variant="soft" onClick={() => void found.refetch()}>
						再试一次
					</WaterButton>
				}
			/>
		);
	}
	const button = hasNextPage && (
		<WaterButton
			size="sm"
			variant="soft"
			loading={isFetchingNextPage}
			onClick={() => void found.fetchNextPage()}
		>
			再往前找
		</WaterButton>
	);
	if (empty) {
		return (
			<ListNote
				title={hasNextPage ? "最近的消息里没有" : emptyText}
				action={button || undefined}
			/>
		);
	}
	return button ? <div className="grid justify-center pt-4">{button}</div> : null;
}
