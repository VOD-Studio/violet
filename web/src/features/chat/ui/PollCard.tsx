import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Checkbox, Input, iconProps, WaterButton, WaterDialog } from "@violet/ui";
import { Check } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { submitFederationAction } from "../api/federation";
import { chatKeys } from "../api/keys";
import type { ChatMessage } from "../model/types";
import { PollLevel } from "./PollLevel";

/** 发起联邦群投票。房间持有方负责计票与截止。 */
export function FederationPollDialog({ roomID, onClose }: { roomID: string; onClose: () => void }) {
	const formID = useId();
	const multipleID = useId();
	const [question, setQuestion] = useState("");
	const [options, setOptions] = useState(["", ""]);
	const [multiple, setMultiple] = useState(false);
	const [txnID] = useState(() => crypto.randomUUID());
	const client = useQueryClient();
	const create = useMutation({
		mutationFn: () =>
			submitFederationAction(
				roomID,
				{ kind: "poll", question, options, multi_select: multiple },
				txnID,
			),
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: chatKeys.messages(roomID) });
			onClose();
		},
	});
	return (
		<WaterDialog
			className="chat-lake"
			open
			onOpenChange={(open) => !open && !create.isPending && onClose()}
			title="发起投票"
			size="sm"
			footer={
				<WaterButton type="submit" form={formID} loading={create.isPending}>
					发起投票
				</WaterButton>
			}
		>
			<form
				id={formID}
				className="grid gap-3"
				onSubmit={(event) => {
					event.preventDefault();
					if (question.trim() && options.every((option) => option.trim()))
						create.mutate();
				}}
			>
				<Input
					aria-label="投票问题"
					placeholder="投票问题"
					value={question}
					maxLength={300}
					required
					onChange={(event) => setQuestion(event.target.value)}
				/>
				{options.map((option, index) => (
					<Input
						key={index}
						aria-label={`选项 ${index + 1}`}
						placeholder={`选项 ${index + 1}`}
						value={option}
						maxLength={100}
						required
						onChange={(event) =>
							setOptions(
								options.map((value, i) =>
									i === index ? event.target.value : value,
								),
							)
						}
					/>
				))}
				<div className="flex flex-wrap gap-2">
					<WaterButton
						size="sm"
						variant="soft"
						disabled={options.length >= 10}
						onClick={() => setOptions([...options, ""])}
					>
						添加选项
					</WaterButton>
					{options.length > 2 && (
						<WaterButton
							size="sm"
							variant="ghost"
							onClick={() => setOptions(options.slice(0, -1))}
						>
							移除最后一项
						</WaterButton>
					)}
				</div>
				<label className="flex items-center gap-2 text-sm" htmlFor={multipleID}>
					<Checkbox
						id={multipleID}
						checked={multiple}
						onCheckedChange={(checked) => setMultiple(checked === true)}
					/>
					允许多选
				</label>
				{create.error && <p role="alert">{create.error.message}</p>}
			</form>
		</WaterDialog>
	);
}

/** 显示联邦投票和持有方返回的计票。 */
export function FederationPollCard({
	message,
	canClose,
}: {
	message: ChatMessage;
	canClose: boolean;
}) {
	const [selected, setSelected] = useState<string[]>([]);
	const poll = message.poll;
	const submission = useMutation({
		mutationFn: (kind: "vote" | "close") =>
			submitFederationAction(
				message.conversation_id,
				kind === "close"
					? { kind, target_id: message.id }
					: { kind, target_id: message.id, option_ids: selected },
				crypto.randomUUID(),
			),
		onSuccess: () => toast.success("已提交"),
	});
	if (!poll) return null;
	const active = poll.ready && !poll.closed && !submission.isPending;
	const votes = new Map(poll.tally?.map((item) => [item.option_id, item.votes]));
	const total = Math.max(
		1,
		[...votes.values()].reduce((sum, count) => sum + count, 0),
	);
	const status = poll.closed
		? "已截止"
		: poll.ready
			? `${poll.multi_select ? "多选" : "单选"}，${poll.total_voters} 人参与`
			: "等待联邦确认";
	return (
		<div className="grid w-82.5 max-w-full">
			<fieldset className="min-w-0" disabled={!active}>
				<legend className="mt-0.5 text-base leading-snug font-semibold wrap-anywhere">
					{poll.question}
				</legend>
				<p className="text-[13px] text-muted-foreground">{status}</p>
				{poll.options.map((option) => (
					<label
						key={option.id}
						className="relative mt-1.75 flex min-h-11.5 cursor-pointer items-center gap-2.5 overflow-hidden rounded-[14px] bg-(--chat-quote,var(--muted)) px-3.5 py-2 has-disabled:cursor-default has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring"
					>
						<PollLevel share={(votes.get(option.id) ?? 0) / total} />
						<input
							type={poll.multi_select ? "checkbox" : "radio"}
							name={message.id}
							className="peer sr-only"
							checked={selected.includes(option.id)}
							onChange={(event) =>
								setSelected(
									poll.multi_select
										? event.target.checked
											? [...selected, option.id]
											: selected.filter((id) => id !== option.id)
										: [option.id],
								)
							}
						/>
						<span className="relative min-w-0 flex-1 wrap-anywhere">{option.text}</span>
						<Check
							{...iconProps(
								18,
								"relative shrink-0 opacity-0 peer-checked:opacity-100",
							)}
							aria-hidden
						/>
						<span className="relative shrink-0 text-sm font-semibold tabular-nums">
							{votes.get(option.id) ?? 0}
							<span className="sr-only"> 票</span>
						</span>
					</label>
				))}
			</fieldset>
			{!poll.closed && (canClose || selected.length > 0) && (
				<div className="mt-2 flex flex-wrap items-center justify-end gap-2">
					{canClose && (
						<WaterButton
							size="sm"
							variant="ghost"
							disabled={!active}
							onClick={() => submission.mutate("close")}
						>
							结束投票
						</WaterButton>
					)}
					{selected.length > 0 && (
						<WaterButton
							size="sm"
							disabled={!active}
							onClick={() => submission.mutate("vote")}
						>
							投票
						</WaterButton>
					)}
				</div>
			)}
			{submission.error && (
				<p role="alert" className="mt-1.5 text-sm">
					{submission.error.message}
				</p>
			)}
		</div>
	);
}
