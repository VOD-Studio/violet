import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { Check, X } from "lucide-react";
import type { BotPlanItem } from "../../model/types";

const LABELS = { running: "正在做", completed: "做完了", failed: "没有做成" };

export interface AgentPlanProps {
	plan: BotPlanItem[];
	/** 放进固定高度的格子里，行距收紧。 */
	dense?: boolean;
}

/** 计划：圆点分没开始、正在做、做完了三种。 */
export function AgentPlan({ plan, dense = false }: AgentPlanProps) {
	return (
		<ul className={cn("grid", dense ? "gap-0.5 text-[13.5px]" : "gap-1.75 text-sm")}>
			{plan.map(({ title, status }, index) => (
				<li
					key={index}
					className={cn(
						"flex min-h-5 min-w-0 items-center gap-2.5 text-muted-foreground",
						status === "running" && "font-semibold text-foreground",
					)}
				>
					<span
						aria-hidden="true"
						className={cn(
							"grid size-5 shrink-0 place-items-center rounded-full bg-selected text-primary-foreground",
							status === "completed" && "bg-primary",
							status === "failed" && "bg-destructive",
							status === "running" &&
								"bg-[color-mix(in_srgb,var(--primary)_30%,transparent)] shadow-[inset_0_0_0_5px_color-mix(in_srgb,var(--primary)_18%,transparent)]",
						)}
					>
						{status === "completed" && <Check {...iconProps(14)} strokeWidth={2.6} />}
						{status === "failed" && <X {...iconProps(14)} strokeWidth={2.6} />}
					</span>
					<span className={cn("min-w-0", dense && "truncate")}>{title}</span>
					{status && <span className="sr-only">（{LABELS[status]}）</span>}
				</li>
			))}
		</ul>
	);
}
