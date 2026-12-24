const PURPLE = "text-(--category-4-8)";
const BLUE = "text-(--category-1-8)";
const AMBER = "text-(--category-2-8)";
const GREEN = "text-(--category-3-8)";
const TEAL = "text-(--category-5-8)";
const PINK = "text-(--category-6-8)";

/** 相近的事同色：动脑筋紫、找资料蓝、写和整理琥珀、画图绿、说话交流青、唱歌粉。 */
const TONES: Record<string, string> = {
	think: PURPLE,
	memory: PURPLE,
	agent: PURPLE,
	search: BLUE,
	web: BLUE,
	read: BLUE,
	write: AMBER,
	file: AMBER,
	list: AMBER,
	time: AMBER,
	usage: AMBER,
	image: GREEN,
	chat: TEAL,
	voice: TEAL,
	music: PINK,
	failed: "text-warning",
};

/**
 * 一步的颜色，图标和进行中的小点共用。
 *
 * @param icon - 步骤的图标名，或 `think`、`failed`；不认识的按普通工具上色
 */
export function agentTone(icon: string): string {
	return TONES[icon] ?? TEAL;
}
