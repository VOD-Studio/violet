import { cn } from "cn";
import type { ReactNode } from "react";

/** 收起时只看输出的最后几行。 */
const TAIL = 5;

const BAD = /^\s*(FAIL|---|✗|panic|error|fatal)/i;
const GOOD = /^\s*(ok|PASS|✓)\b/;

/** 终端的底色，深浅色主题里都是深色。 */
export function TerminalBlock({
	className,
	children,
}: {
	className?: string;
	children: ReactNode;
}) {
	return (
		<div
			className={cn(
				"overflow-hidden rounded-[13px] bg-(--ag-term) px-3.25 py-2.5 font-mono text-[12.5px] leading-[1.65] text-(--ag-term-ink)",
				className,
			)}
		>
			{children}
		</div>
	);
}

export interface TerminalLinesProps {
	command?: string;
	lines?: string[];
	/** 每行不换行，超出的省略。 */
	clip?: boolean;
}

/** 命令和它的输出，出错和通过的行换颜色。 */
export function TerminalLines({ command, lines = [], clip = false }: TerminalLinesProps) {
	const wrap = clip ? "truncate whitespace-pre" : "whitespace-pre-wrap wrap-anywhere";
	return (
		<>
			{command && (
				<p className={wrap}>
					<span className="text-(--ag-term-prompt)">$</span> {command}
				</p>
			)}
			{lines.map((line, index) => (
				<p
					key={index}
					className={cn(
						wrap,
						"min-h-[1lh]",
						BAD.test(line) && "text-(--ag-term-bad)",
						GOOD.test(line) && "text-(--ag-term-good)",
					)}
				>
					{line}
				</p>
			))}
		</>
	);
}

export interface AgentTerminalProps {
	command?: string;
	lines: string[];
	/** 更前面没有送来的行数。 */
	omitted: number;
	/** 给出时只看最后几行，点按钮看全部。 */
	onMore?: () => void;
}

/** 一次运行的命令和输出。 */
export function AgentTerminal({ command, lines, omitted, onMore }: AgentTerminalProps) {
	const shown = onMore ? lines.slice(-TAIL) : lines;
	const total = lines.length + omitted;
	return (
		<div>
			<TerminalBlock>
				{!onMore && omitted > 0 && (
					<p className="text-(--ag-term-dim)">前面还有 {omitted} 行没有留下</p>
				)}
				<TerminalLines command={command} lines={shown} />
			</TerminalBlock>
			{onMore && total > shown.length && (
				<MoreButton onClick={onMore}>看全部 {total} 行</MoreButton>
			)}
		</div>
	);
}

/** 步骤里的文字按钮。 */
export function MoreButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="mt-1 rounded-lg px-1 py-1 text-[13px] font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
		>
			{children}
		</button>
	);
}
