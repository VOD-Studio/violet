import { cn } from "cn";
import { formatStepDuration } from "../../lib/bot-process";
import type { BotStepTask } from "../../model/types";
import { Elapsed } from "./Elapsed";

/** 每个助手的颜色与轮廓，按顺序分配，同时最多八个。 */
const LOOKS = [
	{
		tone: "ag-blue",
		body: "M4.4 12a7.6 7.6 0 0 1 15.2 0v5.4a2.4 2.4 0 0 1-2.4 2.4H6.8a2.4 2.4 0 0 1-2.4-2.4Z",
	},
	{
		tone: "ag-orange",
		body: "M8 5.4h8a3.6 3.6 0 0 1 3.6 3.6v7.2a3.6 3.6 0 0 1-3.6 3.6H8a3.6 3.6 0 0 1-3.6-3.6V9A3.6 3.6 0 0 1 8 5.4Z",
	},
	{
		tone: "ag-green",
		body: "M5 9.8 4.6 4.6l4.2 2.2a9 9 0 0 1 6.4 0l4.2-2.2-.4 5.2a7.6 7.6 0 1 1-14 0Z",
	},
	{
		tone: "ag-violet",
		body: "M12 4c2.6 3 7.4 6 7.4 10.2a7.4 6 0 0 1-14.8 0C4.6 10 9.4 7 12 4Z",
	},
] as const;

/** 助手的小脸：忙时东张西望，做完笑眯眼，没做成眼睛打叉。 */
function Helper({ index, status }: { index: number; status: BotStepTask["status"] }) {
	const look = LOOKS[index % LOOKS.length];
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			data-running={status === "running" || undefined}
			className={cn("ag-icon size-7 shrink-0", look.tone)}
		>
			<g className="ag-roam">
				<path className="ag-base" d={look.body} />
				{status === "running" && (
					<g className="ag-look">
						<circle className="ag-paper ag-blink" cx="9.4" cy="13" r="1.7" />
						<circle className="ag-paper ag-blink" cx="14.6" cy="13" r="1.7" />
					</g>
				)}
				{status === "completed" && (
					<path
						className="ag-s-paper ag-swap"
						strokeWidth="1.8"
						d="M7.8 13.6c.6-1.6 2.4-1.6 3 0m2.4 0c.6-1.6 2.4-1.6 3 0M10.8 16c.8.6 1.6.6 2.4 0"
					/>
				)}
				{status === "failed" && (
					<path
						className="ag-s-paper"
						strokeWidth="1.8"
						d="m8.4 11.8 2 2m0-2-2 2m5.2-2 2 2m0-2-2 2"
					/>
				)}
			</g>
		</svg>
	);
}

/** 连线画在左侧 20 px 宽的一列里，与上一行图标的中心对齐。 */
const BRANCH = "M10 0V14a8 8 0 0 0 8 8H20";

/** 一步里分头去做事的几个助手。 */
export interface AgentCrewProps {
	tasks: BotStepTask[];
	className?: string;
}

/** 分头去做的几件事：每件由一个小助手负责，显示它正在做什么、有没有做完。 */
export function AgentCrew({ tasks, className }: AgentCrewProps) {
	return (
		<ul className={cn("flex min-w-0 flex-col", className)}>
			{tasks.map((task, i) => {
				const running = task.status === "running";
				return (
					<li key={`${i}-${task.title}`} className="ag-row">
						<div className="flex min-w-0 gap-1.5 overflow-hidden">
							<svg
								viewBox="0 0 20 44"
								aria-hidden="true"
								className="h-11 w-5 shrink-0 fill-none stroke-border"
								strokeWidth="1.5"
							>
								<path d={BRANCH} />
								{i < tasks.length - 1 && <path d="M10 14V44" />}
								{running && (
									<circle
										className="ag-courier ag-dots stroke-none"
										style={{
											offsetPath: `path("${BRANCH}")`,
											animationDelay: `${i * 0.3}s`,
										}}
										r="2"
									/>
								)}
							</svg>
							<div className="flex h-11 min-w-0 flex-1 items-center gap-2">
								<Helper index={i} status={task.status} />
								<div className="min-w-0 flex-1 leading-4.5">
									<p
										className={cn("truncate", running && "text-foreground")}
										title={task.title}
									>
										{task.title}
									</p>
									<p className="flex min-w-0 items-baseline gap-2 text-xs">
										<span
											key={task.note || task.status}
											className={cn(
												"ag-label min-w-0 truncate",
												running && "chat-bot-working",
											)}
										>
											{running
												? task.note || "正在想"
												: task.status === "completed"
													? "做完了"
													: "没有做完"}
										</span>
										{running ? (
											<Elapsed />
										) : (
											(task.duration_ms ?? 0) >= 1000 && (
												<span className="shrink-0 tabular-nums">
													{formatStepDuration(task.duration_ms ?? 0)}
												</span>
											)
										)}
									</p>
								</div>
							</div>
						</div>
					</li>
				);
			})}
		</ul>
	);
}
