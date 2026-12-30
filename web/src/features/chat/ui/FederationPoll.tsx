import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, Checkbox, Input, WaterButton, WaterDialog } from "@violet/ui";
import { useId, useState } from "react";
import { toast } from "sonner";
import { submitFederationAction } from "../api/federation";
import { chatKeys } from "../api/keys";
import type { ChatMessage } from "../model/types";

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
	return (
		<Card className="grid max-w-full gap-3">
			<fieldset className="grid gap-2" disabled={!active}>
				<legend className="mb-2 wrap-anywhere text-sm font-semibold">
					{poll.question}
				</legend>
				{poll.options.map((option) => (
					<label key={option.id} className="flex items-center gap-2 text-sm">
						<input
							type={poll.multi_select ? "checkbox" : "radio"}
							name={message.id}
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
						<span className="min-w-0 flex-1 wrap-anywhere">{option.text}</span>
						<span className="shrink-0 text-muted-foreground">
							{poll.tally?.find((optionTally) => optionTally.option_id === option.id)
								?.votes ?? 0}{" "}
							票
						</span>
					</label>
				))}
			</fieldset>
			<div className="flex flex-wrap items-center gap-2">
				<span className="mr-auto text-xs text-muted-foreground">
					{poll.closed
						? "已截止"
						: poll.ready
							? `${poll.total_voters} 人参与`
							: "等待联邦确认"}
				</span>
				{!poll.closed && (
					<>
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
						<WaterButton
							variant="soft"
							size="sm"
							disabled={!active || selected.length === 0}
							onClick={() => submission.mutate("vote")}
						>
							投票
						</WaterButton>
					</>
				)}
			</div>
			{submission.error && <p role="alert">{submission.error.message}</p>}
		</Card>
	);
}
