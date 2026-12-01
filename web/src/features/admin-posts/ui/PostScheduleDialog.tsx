import {
	Button,
	DatePicker,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Field,
	formatPickerValue,
	parsePickerValue,
} from "@violet/ui";
import { useRef, useState } from "react";

interface PostScheduleDialogProps {
	scheduledAt?: string;
	onConfirm: (instant: string) => Promise<void>;
	onClose: () => void;
	restoreFocus: () => void;
}

/** 按浏览器本地时区输入；只在提交时转为绝对时间。 */
export function PostScheduleDialog({
	scheduledAt,
	onConfirm,
	onClose,
	restoreFocus,
}: PostScheduleDialogProps) {
	const input = useRef<HTMLInputElement>(null);
	const [original] = useState(() => (scheduledAt ? new Date(scheduledAt) : null));
	const initialValue = original ? formatPickerValue(original, "datetime") : "";
	const [value, setValue] = useState(initialValue);
	const [fieldError, setFieldError] = useState("");
	const [requestError, setRequestError] = useState("");
	const [pending, setPending] = useState(false);

	const submit = async () => {
		// 未改动墙钟输入时保留原始秒数及夏令时回拨期间的具体时刻。
		const date = value === initialValue ? original : parsePickerValue(value, "datetime");
		if (
			!date ||
			date.getTime() <= Date.now() ||
			input.current?.getAttribute("aria-invalid") === "true"
		) {
			setFieldError("请选择有效的未来时间");
			input.current?.focus();
			return;
		}
		setPending(true);
		setRequestError("");
		try {
			await onConfirm(date.toISOString());
			onClose();
		} catch (error) {
			setRequestError(error instanceof Error ? error.message : "未能保存定时发布计划");
		} finally {
			setPending(false);
		}
	};

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !pending) onClose();
			}}
		>
			<DialogContent
				size="sm"
				entrance="settle"
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					restoreFocus();
				}}
			>
				<DialogHeader>
					<DialogTitle>{scheduledAt ? "修改定时时间" : "定时发布"}</DialogTitle>
					<DialogDescription>
						按本地时间（{Intl.DateTimeFormat().resolvedOptions().timeZone}
						）设置，到点后文章才会公开。
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<Field label="计划发布时间" error={fieldError || undefined}>
						<DatePicker
							mode="datetime"
							ref={input}
							value={value}
							disabled={pending}
							required
							onInput={() => setFieldError("")}
							onChange={(next) => {
								setValue(next);
								setFieldError("");
							}}
						/>
					</Field>
					{requestError && (
						<p role="alert" className="text-sm text-destructive">
							{requestError}
						</p>
					)}
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" onClick={onClose} disabled={pending}>
						取消
					</Button>
					<Button onClick={submit} loading={pending}>
						保存定时
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
