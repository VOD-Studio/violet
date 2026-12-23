export type Level = "info" | "warn" | "error";
export interface LogLine {
	time: string;
	level: Level;
	text: string;
}

const LINE = /^\d{4}\/\d\d\/\d\d (\d\d:\d\d:\d\d) (?:(DEBUG|INFO|WARN|ERROR) )?(.*)$/;

/** 拆开日志的时间、级别和内容，最新的在前。跨行内容的后几行并入前一条 */
export function parseLogs(lines: string[]): LogLine[] {
	const out: LogLine[] = [];
	for (const line of lines) {
		const [, time, level, text] = LINE.exec(line) ?? [];
		const last = out.at(-1);
		if (time !== undefined && text !== undefined)
			out.push({ time, level: level === "WARN" ? "warn" : level === "ERROR" ? "error" : "info", text });
		else if (last) last.text += `\n${line}`;
		else out.push({ time: "", level: "info", text: line });
	}
	return out.reverse();
}
