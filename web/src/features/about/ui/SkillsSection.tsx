import { AnchoredHeading } from "@shared/ui/anchored-heading";
import { aboutSiteName } from "../lib/site-name";
import styles from "./About.module.css";
import type { AboutSectionProps } from "./types";

/** 认识的技术写它在这个站里负责什么，键是小写的名字。 */
const TECHNOLOGIES: Record<string, string> = {
	go: "服务端用例与领域逻辑",
	react: "页面、状态与交互组件",
	postgresql: "关系数据与查询边界",
	typescript: "前端类型与数据契约",
	tailwind: "受约束的界面样式系统",
	"tailwind css": "受约束的界面样式系统",
	css: "排版、布局与微交互",
};

/** 后台填的三组技能：常用的、在学的、好奇的，空的那组不显示。 */
export function SkillsSection({ settings }: AboutSectionProps) {
	const groups = [
		{ title: "核心工具", raw: settings.skills_strong, fallback: "当前项目中的常用工具" },
		{ title: "正在学习", raw: settings.skills_learning, fallback: "正在补齐理解与实践" },
		{ title: "保持好奇", raw: settings.skills_interests, fallback: "因为好奇而持续关注" },
	].flatMap(({ raw, ...group }) => {
		const tags = parseTags(raw);
		return tags.length > 0 ? [{ ...group, tags }] : [];
	});
	if (groups.length === 0) return null;

	return (
		<>
			<AnchoredHeading id="skills" copyLabel="复制“这个站点用到了哪些技术”的链接">
				这个站点用到了哪些技术
			</AnchoredHeading>
			<p>
				{aboutSiteName(settings.site_name)}{" "}
				不是一次写完的成品。后端从业务边界开始整理，前端则一边调整排版，一边把真实交互磨顺；技术选择也跟着遇到的问题持续变化。
			</p>
			{groups.map((group) => (
				<section key={group.title} className={styles.skills}>
					<h3>{group.title}</h3>
					<dl>
						{group.tags.map((tag) => (
							<div key={tag}>
								<dt>{tag}</dt>
								<dd>{TECHNOLOGIES[tag.toLowerCase()] ?? group.fallback}</dd>
							</div>
						))}
					</dl>
				</section>
			))}
		</>
	);
}

/** 优先按逗号、顿号、分号和换行分开；整段都没有时才按空格分。 */
function parseTags(value: string): string[] {
	const split = (separator: RegExp) => [
		...new Set(
			value
				.split(separator)
				.map((tag) => tag.trim())
				.filter(Boolean),
		),
	];
	const separated = split(/[,，、;\n]+/);
	return separated.length > 1 ? separated : split(/\s+/);
}
