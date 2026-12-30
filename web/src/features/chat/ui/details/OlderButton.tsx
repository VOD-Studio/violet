import { WaterButton } from "@violet/ui";
import { ListNote } from "../ListStates";
import type { SharedHistory } from "./DetailsPanel";

/** 图片和文件下面的「再往前找」；一个都没找到时改说一句话。 */
export function OlderButton({
	history,
	empty,
	emptyText,
}: {
	history: SharedHistory;
	empty: boolean;
	emptyText: string;
}) {
	const button = history.hasOlder && (
		<WaterButton
			size="sm"
			variant="soft"
			loading={history.loading}
			onClick={history.onLoadOlder}
		>
			再往前找
		</WaterButton>
	);
	if (empty) {
		return (
			<ListNote
				title={history.hasOlder ? "最近的消息里没有" : emptyText}
				action={button || undefined}
			/>
		);
	}
	return button ? <div className="grid justify-center pt-4">{button}</div> : null;
}
