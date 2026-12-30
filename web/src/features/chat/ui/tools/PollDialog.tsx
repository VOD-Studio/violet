import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Checkbox, WaterButton, WaterDialog, WaterInput } from "@violet/ui";
import { useId, useState } from "react";
import { chatKeys } from "../../api/keys";
import { createChatPoll } from "../../api/message-tools";
import { placeMessage } from "../../model/message-cache";

export interface PollDialogProps {
	conversationID: string;
	onClose: () => void;
}

/** 发起投票：问题、2 到 10 个选项，单选或多选。 */
export function PollDialog({ conversationID, onClose }: PollDialogProps) {
	const formID = useId();
	const multipleID = useId();
	const [question, setQuestion] = useState("");
	const [options, setOptions] = useState(["", ""]);
	const [multiple, setMultiple] = useState(false);
	const [key] = useState(() => crypto.randomUUID());
	const client = useQueryClient();
	const create = useMutation({
		mutationFn: () =>
			createChatPoll(
				conversationID,
				{
					question: question.trim(),
					options: options.map((option) => option.trim()),
					multi_select: multiple,
				},
				key,
			),
		onSuccess: (message) => {
			if (!message?.id || !placeMessage(client, conversationID, message)) {
				void client.invalidateQueries({ queryKey: chatKeys.messages(conversationID) });
			}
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
				<WaterInput
					aria-label="投票问题"
					placeholder="投票问题"
					value={question}
					maxLength={300}
					required
					onChange={(event) => setQuestion(event.target.value)}
				/>
				{options.map((option, index) => (
					<WaterInput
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
