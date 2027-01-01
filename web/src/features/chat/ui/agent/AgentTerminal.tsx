import { cn } from "cn";

const BAD = /^\s*(FAIL|---|✗|panic|error|fatal)/i;
const GOOD = /^\s*(ok|PASS|✓)\b/;

export interface AgentTerminalProps {
	command?: string;
	lines: string[];
	/** 更前面没有送来的行数。 */
	omitted: number;
}

/** 一次运行的命令和输出，底色在深浅色主题里都是深色，出错和通过的行换颜色。 */
export function AgentTerminal({ command, lines, omitted }: AgentTerminalProps) {
	return (
		<div className="overflow-hidden rounded-[13px] bg-(--ag-term) px-3.25 py-2.5 font-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap text-(--ag-term-ink) wrap-anywhere">
			{omitted > 0 && <p className="text-(--ag-term-dim)">前面还有 {omitted} 行没有留下</p>}
			{command && (
				<p>
					<span className="text-(--ag-term-prompt)">$</span> {command}
				</p>
			)}
			{lines.map((line, index) => (
				<p
					key={index}
					className={cn(
						"min-h-[1lh]",
						BAD.test(line) && "text-(--ag-term-bad)",
						GOOD.test(line) && "text-(--ag-term-good)",
					)}
				>
					{line}
				</p>
			))}
		</div>
	);
}
