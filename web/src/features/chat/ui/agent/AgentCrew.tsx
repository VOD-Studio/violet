import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Check, X } from "lucide-react";
import { formatStepDuration } from "../../lib/bot-process";
import type { BotStepTask } from "../../model/types";
import { agentTone } from "./AgentTile";
import { Elapsed } from "./Elapsed";

const DROP = "M12 2.5c5.5 6 7.5 9.3 7.5 12.5a7.5 7.5 0 0 1-15 0C4.5 11.8 6.5 8.5 12 2.5z";

/** 帮手的样子：一滴有眼睛的水，忙的时候上下浮。 */
function Helper({ index, running }: { index: number; running: boolean }) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			data-running={running || undefined}
			style={{ ...agentTone(index), animationDelay: `${index * -0.4}s` }}
			className={cn("size-6.5 shrink-0", running && "ag-bob")}
		>
			<path d={DROP} className="fill-(--tone)" />
			<circle cx="9.4" cy="15" r="1.3" className="fill-(--lake-bubble)" />
			<circle cx="14.6" cy="15" r="1.3" className="fill-(--lake-bubble)" />
		</svg>
	);
}

/** 一步里分头去做事的几个帮手。 */
export interface AgentCrewProps {
	tasks: BotStepTask[];
	/** 最多显示几行，放不下时先留正在做的，最后一行写还有几件。 */
	limit?: number;
	className?: string;
}

/** 分头去做的几件事：每件由一个帮手负责，显示它正在做什么、有没有做完。 */
export function AgentCrew({ tasks, limit = tasks.length, className }: AgentCrewProps) {
	const rows = tasks.map((task, index) => ({ task, index }));
	const shown =
		rows.length <= limit
			? rows
			: [
					...rows.filter(({ task }) => task.status === "running"),
					...rows.filter(({ task }) => task.status !== "running"),
				]
					.slice(0, limit - 1)
					.sort((a, b) => a.index - b.index);
	return (
		<ul className={cn("flex min-w-0 flex-col text-sm", className)}>
			{shown.map(({ task, index }) => {
				const running = task.status === "running";
				return (
					<li
						key={`${index}-${task.title}`}
						className="flex h-7 min-w-0 items-center gap-2.5"
					>
						<Helper index={index} running={running} />
						<span className="flex min-w-0 flex-1 items-baseline gap-2">
							<span
								className="max-w-3/5 shrink-0 truncate font-semibold text-foreground"
								title={task.title}
							>
								{task.title}
							</span>
							<span
								key={task.note || task.status}
								className="ag-label min-w-0 truncate text-[13px] text-muted-foreground"
							>
								{running
									? task.note || "正在想"
									: task.status === "completed"
										? "做完了"
										: "没有做完"}
							</span>
						</span>
						{running ? (
							<Elapsed />
						) : (
							<>
								{(task.duration_ms ?? 0) >= 1000 && (
									<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
										{formatStepDuration(task.duration_ms ?? 0)}
									</span>
								)}
								{task.status === "completed" ? (
									<Check
										{...iconProps(16, "shrink-0 text-primary")}
										aria-hidden
									/>
								) : (
									<X
										{...iconProps(16, "shrink-0 text-destructive")}
										aria-hidden
									/>
								)}
							</>
						)}
					</li>
				);
			})}
			{shown.length < rows.length && (
				<li className="flex h-7 items-center ps-9 text-[13px] text-muted-foreground">
					还有 {rows.length - shown.length} 件
				</li>
			)}
		</ul>
	);
}
