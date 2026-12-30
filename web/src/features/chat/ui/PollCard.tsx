import { iconProps, WaterButton } from "@violet/ui";
import { Check } from "lucide-react";
import { useState } from "react";
import { useClosePoll, useVotePoll } from "../api/message-tools";
import type { ChatMessage } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { PollLevel } from "./PollLevel";

export interface PollCardProps {
	message: ChatMessage;
	canClose: boolean;
	/** 归档或被禁言时只能看结果。 */
	readOnly?: boolean;
}

/** 投票：点选项就投，再点一次收回；跨站的群计票在对方站点，投了只能改不能收回。 */
export function PollCard({ message, canClose, readOnly = false }: PollCardProps) {
	/** 跨站时服务端不说自己投过什么，只记得这一次打开后投的。 */
	const [sent, setSent] = useState<string[]>([]);
	const vote = useVotePoll(message);
	const close = useClosePoll(message);
	const { poll } = message;
	if (!poll) return null;
	const remote = poll.mine === undefined;
	const mine = poll.mine ?? sent;
	const open = poll.ready && !poll.closed && !readOnly;
	const votes = new Map(poll.tally?.map((item) => [item.option_id, item.votes]));
	const total = Math.max(
		1,
		[...votes.values()].reduce((sum, count) => sum + count, 0),
	);
	const status = poll.closed
		? `已截止，${poll.total_voters} 人参与`
		: poll.ready
			? `${poll.multi_select ? "多选" : "单选"}，${poll.total_voters} 人参与`
			: "正在等对方站点确认";
	const choose = (id: string) => {
		const rest = poll.multi_select ? mine.filter((item) => item !== id) : [];
		const next = mine.includes(id) ? rest : [...rest, id];
		if (remote && next.length === 0) return;
		setSent(next);
		vote.mutate(next);
	};
	return (
		<div className="grid w-82.5 max-w-full">
			<fieldset className="min-w-0">
				<legend className="mt-0.5 text-base leading-snug font-semibold wrap-anywhere">
					{poll.question}
				</legend>
				<p className="text-[13px] text-muted-foreground">{status}</p>
				{poll.options.map((option) => {
					const count = votes.get(option.id) ?? 0;
					return (
						<button
							key={option.id}
							type="button"
							aria-pressed={mine.includes(option.id)}
							disabled={!open}
							className="relative mt-1.75 flex min-h-11.5 w-full items-center gap-2.5 overflow-hidden rounded-[14px] bg-(--chat-quote,var(--muted)) px-3.5 py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
							onClick={() => choose(option.id)}
						>
							<PollLevel share={count / total} />
							<span className="relative min-w-0 flex-1 wrap-anywhere">
								{option.text}
							</span>
							{mine.includes(option.id) && (
								<Check {...iconProps(18, "relative shrink-0")} aria-hidden="true" />
							)}
							<span aria-hidden="true" className="relative flex shrink-0 -space-x-2">
								{poll.voters?.[option.id]?.map((user) => (
									<ChatAvatar
										key={user.id}
										user={user}
										linked={false}
										className="size-6 text-[11px]"
									/>
								))}
							</span>
							<span className="relative shrink-0 text-sm font-semibold tabular-nums">
								{count}
								<span className="sr-only"> 票</span>
							</span>
						</button>
					);
				})}
			</fieldset>
			{!poll.closed && canClose && (
				<div className="mt-2 flex justify-end">
					<WaterButton
						size="sm"
						variant="ghost"
						disabled={!poll.ready}
						loading={close.isPending}
						onClick={() => close.mutate()}
					>
						结束投票
					</WaterButton>
				</div>
			)}
		</div>
	);
}
