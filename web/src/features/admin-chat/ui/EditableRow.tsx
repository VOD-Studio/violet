import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ComponentProps, type ReactNode, useState } from "react";

const GROW = { type: "spring", stiffness: 230, damping: 27 } as const;
const SHRINK = { type: "spring", stiffness: 280, damping: 31 } as const;

/** 从 0 长到内容那么高，收起时缩回去。 */
function Expand({ children }: { children: ReactNode }) {
	const still = useReducedMotion();
	return (
		<motion.div
			className="overflow-hidden"
			initial={{ height: 0, opacity: 0 }}
			animate={{ height: "auto", opacity: 1 }}
			exit={{ height: 0, opacity: 0, transition: still ? { duration: 0 } : SHRINK }}
			transition={still ? { duration: 0 } : GROW}
		>
			{children}
		</motion.div>
	);
}

/** 可以就地编辑的一列。行增减时自己长出来、缩回去，下面的跟着让。 */
export function RowList({ className, children, ...props }: ComponentProps<"ul">) {
	return (
		<ul className={cn("rounded-[30px] bg-card p-2 text-card-foreground", className)} {...props}>
			<AnimatePresence initial={false}>{children}</AnimatePresence>
		</ul>
	);
}

export interface EditableRowProps {
	/** 平时看到的一行；新建时没有。 */
	summary?: ReactNode;
	/** 点开后在这一行下面长出来的编辑区，省略时是收起的。 */
	editor?: ReactNode;
}

/** 列表里的一行，点开后在原地编辑。直接放在 `RowList` 里并给 `key`。 */
export function EditableRow({ summary, editor }: EditableRowProps) {
	return (
		<motion.li
			className="overflow-hidden"
			initial={{ height: 0, opacity: 0 }}
			animate={{ height: "auto", opacity: 1 }}
			exit={{ height: 0, opacity: 0, transition: SHRINK }}
			transition={GROW}
		>
			<div
				className={cn(
					"rounded-3xl transition-colors duration-200",
					editor != null && "bg-secondary",
				)}
			>
				{summary ?? <div className="h-3" />}
				<AnimatePresence initial={!summary}>
					{editor != null && <Expand key="editor">{editor}</Expand>}
				</AnimatePresence>
			</div>
		</motion.li>
	);
}

export interface EditorFootProps {
	submitLabel: string;
	saving: boolean;
	onCancel: () => void;
	/** 左边的「归档」「移除」，点了先在原处说明后果。 */
	removal?: {
		label: string;
		question: string;
		pending: boolean;
		onConfirm: () => void;
	};
}

/** 编辑区底下一排按钮，放在 `form` 里。 */
export function EditorFoot({ submitLabel, saving, onCancel, removal }: EditorFootProps) {
	const [asking, setAsking] = useState(false);
	return (
		<div
			key={asking ? "ask" : "edit"}
			className="flex min-h-16 animate-in flex-wrap items-center gap-2 px-3 pt-2.5 pb-3.5 fade-in motion-reduce:animate-none md:px-4.5 md:pb-4.5"
		>
			{asking && removal ? (
				<>
					<p role="alert" className="mr-auto max-w-140 text-sm/normal">
						{removal.question}
					</p>
					<WaterButton
						size="sm"
						variant="ghost"
						autoFocus
						disabled={removal.pending}
						onClick={() => setAsking(false)}
					>
						先不
					</WaterButton>
					<WaterButton
						size="sm"
						variant="danger"
						loading={removal.pending}
						onClick={removal.onConfirm}
					>
						{removal.label}
					</WaterButton>
				</>
			) : (
				<>
					{removal && (
						<WaterButton
							size="sm"
							variant="soft"
							disabled={saving}
							className="bg-selected"
							onClick={() => setAsking(true)}
						>
							{removal.label}
						</WaterButton>
					)}
					<WaterButton
						size="sm"
						variant="soft"
						disabled={saving}
						className="ml-auto bg-selected"
						onClick={onCancel}
					>
						取消
					</WaterButton>
					<WaterButton size="sm" type="submit" loading={saving}>
						{submitLabel}
					</WaterButton>
				</>
			)}
		</div>
	);
}

/** 编辑区左边表单、右边预览的两栏。 */
export function EditorColumns({
	preview,
	previewTitle,
	children,
}: {
	preview: ReactNode;
	previewTitle: string;
	children: ReactNode;
}) {
	return (
		<div className="grid gap-3 px-3 pt-1.5 lg:grid-cols-[minmax(0,1fr)_21.25rem] lg:gap-7 lg:px-4.5">
			<div className="min-w-0">{children}</div>
			<div className="min-w-0">
				<p className="px-1 pb-1.75 text-sm font-semibold">{previewTitle}</p>
				<div className="overflow-hidden rounded-3xl bg-card">{preview}</div>
			</div>
		</div>
	);
}
