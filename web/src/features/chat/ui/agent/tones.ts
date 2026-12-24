/** 过程图标用的颜色，深浅两种模式下都看得清。 */
export const HUES = {
	purple: "text-(--category-4-8)",
	blue: "text-(--category-1-8)",
	amber: "text-(--category-2-8)",
	green: "text-(--category-3-8)",
	teal: "text-(--category-5-8)",
	pink: "text-(--category-6-8)",
	warning: "text-warning",
} as const;

/** 图标轮廓的主色，相近的事相同；里面的细节另外上色。 */
const TONES: Record<string, keyof typeof HUES> = {
	think: "purple",
	memory: "purple",
	agent: "purple",
	search: "blue",
	web: "blue",
	read: "blue",
	usage: "blue",
	image: "blue",
	write: "amber",
	file: "amber",
	list: "amber",
	time: "amber",
	chat: "teal",
	voice: "teal",
	music: "pink",
	failed: "warning",
};

/**
 * 图标的主色。
 *
 * @param icon - 步骤的图标名，或 `think`、`failed`；不认识的按普通工具上色
 */
export function agentTone(icon: string): string {
	return HUES[TONES[icon] ?? "blue"];
}
