/** 回答过程里的一步，和协议里的 Step 相同 */
export interface Step {
	id: string;
	kind: "think" | "tool";
	title?: string;
	icon?: string;
	detail?: string;
	text?: string;
	status: string;
	sources?: { title: string; url: string }[];
	ms?: number;
}

export const seconds = (ms: number) =>
	ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} 秒` : `${Math.round(ms / 60_000)} 分钟`;

/** 只留能放心打开的网址 */
export const openable = (step: Step) => (step.sources ?? []).filter((s) => /^https?:\/\//i.test(s.url) && URL.canParse(s.url));

export const hostOf = (url: string) => {
	try {
		return new URL(url).host.replace(/^www\./, "");
	} catch {
		return "";
	}
};

/** 全部来源，每个网址一条 */
export const allSources = (steps: Step[]) => [...new Map(steps.flatMap(openable).map((s) => [s.url, s])).values()];

/** 收起时用的图标：正在做的那一步，结束后是最能代表这次回答的一步 */
export function leading(steps: Step[], live: boolean): string {
	const now = live ? steps.findLast((s) => s.status === "running") : undefined;
	const tools = steps.filter((s) => s.kind === "tool");
	const main = now ?? tools.find((s) => openable(s).length > 0) ?? tools[0];
	return main?.kind === "tool" ? (main.icon ?? "tool") : "think";
}

/** 收起时的一行字。live 表示还在回答 */
export function summary(steps: Step[], live: boolean): string {
	const now = live ? steps.findLast((s) => s.status === "running") : undefined;
	if (now) return now.kind === "think" ? "正在想" : [now.title, now.detail].filter(Boolean).join("：");
	const thought = steps.reduce((sum, s) => sum + (s.kind === "think" ? (s.ms ?? 0) : 0), 0);
	const found = allSources(steps).length;
	const used = [...new Set(steps.filter((s) => s.kind === "tool" && openable(s).length === 0).map((s) => s.title ?? ""))].filter(
		Boolean,
	);
	const parts = [];
	if (thought >= 1000) parts.push(`想了 ${seconds(thought)}`);
	if (found) parts.push(`看了 ${found} 个来源`);
	if (used.length) parts.push(used.length > 2 ? `${used.slice(0, 2).join("、")}等 ${used.length} 项` : used.join("、"));
	return parts.join(" · ") || "想了一下";
}
