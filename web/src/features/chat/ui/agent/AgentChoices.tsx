import { iconProps } from "@violet/ui";
import { Check } from "lucide-react";
import { useState } from "react";
import type { BotChoice } from "../../model/types";

export interface AgentChoicesProps {
	choices: BotChoice[];
	/** 已经回过的话；和某个答案相同时只留下那一个，不同时整组收起。 */
	answered?: string;
	/** 省略时只能看：不是问自己的，或者现在不能发言。 */
	onAnswer?: (text: string) => void;
}

/** 反问时给的几个现成答案，选中后作为自己的消息发出。 */
export function AgentChoices({ choices, answered, onAnswer }: AgentChoicesProps) {
	const [picked, setPicked] = useState<string>();
	const answer = answered ?? picked;
	const shown = answer === undefined ? choices : choices.filter(({ title }) => title === answer);
	if (shown.length === 0) return null;
	return (
		<div className="mt-2.5">
			<div className="grid gap-1.5">
				{shown.map(({ title, detail }) => (
					<button
						key={title}
						type="button"
						disabled={!onAnswer || answer !== undefined}
						aria-pressed={answer === title}
						onClick={() => {
							setPicked(title);
							onAnswer?.(title);
						}}
						className="flex min-h-11.5 w-full flex-wrap items-baseline gap-x-2.5 rounded-2xl bg-(--chat-quote,var(--secondary)) px-3.75 py-2.75 text-start transition-colors enabled:hover:bg-selected focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:bg-selected"
					>
						<span className="font-semibold wrap-anywhere">{title}</span>
						{detail && (
							<span className="min-w-0 flex-1 text-[13px] text-muted-foreground wrap-anywhere">
								{detail}
							</span>
						)}
						{answer === title && (
							<Check
								{...iconProps(18, "ms-auto shrink-0 self-center text-primary")}
								aria-hidden
							/>
						)}
					</button>
				))}
			</div>
			{answer === undefined && onAnswer && (
				<p className="px-0.5 pt-1.75 text-[13px] text-muted-foreground">
					都不合适就直接打字告诉它
				</p>
			)}
		</div>
	);
}
