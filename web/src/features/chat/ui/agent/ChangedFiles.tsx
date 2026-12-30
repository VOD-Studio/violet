import { iconProps } from "@violet/ui";
import { ChevronRight } from "lucide-react";
import { type BotStep, changedFiles } from "../../lib/bot-process";
import { DiffCount, splitPath } from "./AgentDiff";
import { AgentTile } from "./AgentTile";

export interface ChangedFilesProps {
	steps: BotStep[];
	/** 看全部改动，省略时只能看这张卡。 */
	onOpen?: () => void;
}

/** 回复下面的改动小结：改了哪些文件、增删多少行。没改过文件时不显示。 */
export function ChangedFiles({ steps, onOpen }: ChangedFilesProps) {
	const files = changedFiles(steps);
	if (files.length === 0) return null;
	const sum = (key: "added" | "removed") => files.reduce((total, file) => total + file[key], 0);
	return (
		<button
			type="button"
			disabled={!onOpen}
			onClick={onOpen}
			className="mt-2.5 flex min-h-14 w-full items-center gap-2.75 rounded-2xl bg-(--chat-quote,var(--secondary)) py-2 ps-2.5 pe-3 text-start text-sm transition-colors enabled:hover:bg-selected focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
		>
			<AgentTile name="edit" />
			<span className="min-w-0 flex-1 leading-[1.35]">
				<span className="block font-semibold">改了 {files.length} 个文件</span>
				<span className="block truncate text-[13px] text-muted-foreground">
					{files.map(({ path }) => splitPath(path).name).join("，")}
				</span>
			</span>
			<DiffCount added={sum("added")} removed={sum("removed")} />
			{onOpen && (
				<ChevronRight {...iconProps(18, "shrink-0 text-muted-foreground")} aria-hidden />
			)}
		</button>
	);
}
