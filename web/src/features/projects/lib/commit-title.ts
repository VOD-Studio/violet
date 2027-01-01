const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/i;

const KINDS: Record<string, string | undefined> = {
	feat: "新增",
	fix: "修复",
	perf: "提速",
	refactor: "重写",
	docs: "文档",
	test: "测试",
	ci: "构建",
	build: "构建",
	chore: "杂活",
	style: "样式",
	revert: "撤回",
};

/** 把约定式提交标题拆成类型和说明；类型不认识时照原样给。 */
export function splitCommitTitle(title: string): { kind: string; subject: string } {
	const match = CONVENTIONAL.exec(title.trim());
	if (!match) return { kind: "", subject: title.trim() };
	const type = match[1].toLowerCase();
	return { kind: KINDS[type] ?? type, subject: match[2] };
}
