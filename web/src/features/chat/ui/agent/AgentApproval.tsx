import { iconProps, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { Check, X } from "lucide-react";
import { useDecideBotApproval } from "../../api/message-tools";
import type { BotApproval, BotDecision, ChatMessage } from "../../model/types";
import { TerminalBlock, TerminalLines } from "./AgentTerminal";
import { AgentTile } from "./AgentTile";

const RESULTS: Record<BotDecision, string> = {
	once: "这次同意了",
	always: "同意了，这次对话里不再问",
	reject: "没同意，它不会做",
};

export interface AgentApprovalProps {
	message: ChatMessage;
	approval: BotApproval;
	/** 是自己提的要求，只有这样才能决定。 */
	mine: boolean;
}

/** 要点头的事：说清要做什么、碰到什么，等提要求的人决定。 */
export function AgentApproval({ message, approval, mine }: AgentApprovalProps) {
	const decide = useDecideBotApproval(message, approval.id);
	const decided = decide.isSuccess ? decide.variables : undefined;
	const button = (decision: BotDecision, label: string) => (
		<WaterButton
			variant={decision === "once" ? "solid" : "soft"}
			className={cn(
				"max-sm:flex-auto max-sm:px-2.5",
				decision !== "once" && "bg-(--lake-bubble)",
			)}
			disabled={decide.isPending}
			loading={decide.isPending && decide.variables === decision}
			onClick={() => decide.mutate(decision)}
		>
			{label}
		</WaterButton>
	);
	return (
		<section
			aria-label={approval.title}
			className="mt-2.5 rounded-[18px] bg-(--chat-quote,var(--secondary)) p-3"
		>
			<div className="flex items-center gap-2.75 leading-[1.35]">
				<AgentTile name="ask" />
				<div className="min-w-0 wrap-anywhere">
					<p className="text-[15.5px] font-semibold">{approval.title}</p>
					{approval.detail && (
						<p className="text-[13px] text-muted-foreground">{approval.detail}</p>
					)}
				</div>
			</div>
			{approval.command && (
				<TerminalBlock className="mt-2.5 max-h-48 overflow-y-auto">
					<TerminalLines command={approval.command} />
				</TerminalBlock>
			)}
			{decided ? (
				<p role="status" className="mt-2 flex h-8.5 items-center gap-2 text-sm">
					{decided === "reject" ? (
						<X {...iconProps(18, "text-muted-foreground")} aria-hidden />
					) : (
						<Check {...iconProps(18, "text-primary")} aria-hidden />
					)}
					{RESULTS[decided]}
				</p>
			) : mine ? (
				<div className="mt-2.5 flex flex-wrap gap-1.5 sm:gap-2">
					{button("once", "同意")}
					{button("always", "这次对话都同意")}
					<span className="flex-1 max-sm:hidden" />
					{button("reject", "不行")}
				</div>
			) : (
				<p className="mt-2 text-[13px] text-muted-foreground">等提要求的人点头</p>
			)}
		</section>
	);
}
