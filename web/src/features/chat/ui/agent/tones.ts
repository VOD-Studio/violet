/** 图标的色系，各自的深浅写在 styles/agent.css。 */
type Tone = "violet" | "blue" | "teal" | "green" | "orange" | "pink" | "coral";

/** 相近的事同一个色系：动脑筋紫，找资料蓝，写和整理橙，与人说话青，唱歌粉。 */
const TONES: Record<string, Tone> = {
	think: "violet",
	memory: "violet",
	agent: "violet",
	usage: "violet",
	search: "blue",
	web: "blue",
	read: "blue",
	tool: "blue",
	write: "orange",
	file: "orange",
	time: "orange",
	list: "green",
	image: "green",
	chat: "teal",
	voice: "teal",
	music: "pink",
	failed: "coral",
};

/**
 * 图标所在色系的类名。
 *
 * @param icon - 步骤的图标名，或 `think`、`failed`；不认识的按普通工具上色
 */
export function agentTone(icon: string): string {
	return `ag-${TONES[icon] ?? "blue"}`;
}
