import { Input } from "@violet/ui";
import { cn } from "cn";
import * as React from "react";

interface EditableBotTextProps {
	/** 当前值，仅作初值与「是否真改了」的基准 */
	value: string;
	/** 展示态的占位文案；值为空时显示，同时是编辑态输入框的无障碍名称前缀 */
	label: string;
	/** 展示态悬停提示 */
	title: string;
	maxLength: number;
	/** 为 true 时允许提交空串（用于清空简介），否则空值视为放弃 */
	allowEmpty?: boolean;
	disabled: boolean;
	/** 仅在内容有变化时调用 */
	onCommit: (value: string) => void;
	className?: string;
}

/**
 * 就地编辑件：点击进入编辑，失焦提交，Esc 放弃。
 */
export function EditableBotText({
	value,
	label,
	title,
	maxLength,
	allowEmpty = false,
	disabled,
	onCommit,
	className,
}: EditableBotTextProps) {
	const [editing, setEditing] = React.useState(false);
	const [draft, setDraft] = React.useState(value);
	// Esc 也走 blur 收口（避免同时触发两次提交），用 ref 标记这次 blur 不提交
	const cancelled = React.useRef(false);

	if (!editing) {
		return (
			<button
				type="button"
				disabled={disabled}
				title={title}
				className={cn(
					"min-w-0 truncate rounded-md px-1 py-0.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground",
					className,
				)}
				onClick={() => {
					cancelled.current = false;
					setDraft(value);
					setEditing(true);
				}}
			>
				{value || <span className="text-muted-foreground">{label}</span>}
			</button>
		);
	}

	return (
		<Input
			variant="underline"
			controlSize="sm"
			aria-label={`${label} ${value}`.trim()}
			autoFocus
			maxLength={maxLength}
			value={draft}
			className="text-sm"
			classNames={{ control: "w-full min-w-40" }}
			onFocus={(e) => e.currentTarget.select()}
			onChange={(e) => setDraft(e.target.value)}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					cancelled.current = true;
					e.currentTarget.blur();
				} else if (e.key === "Enter") {
					e.currentTarget.blur();
				}
			}}
			onBlur={() => {
				const next = draft.trim();
				setEditing(false);
				setDraft(value);
				if (!cancelled.current && (next || allowEmpty) && next !== value) onCommit(next);
				cancelled.current = false;
			}}
		/>
	);
}
