import { globSync, readFileSync } from "node:fs";

const root = new URL("../../internal/", import.meta.url).pathname;
/** 这些包的错误只出现在启动失败或日志里 */
const INNER = ["config", "adminclient", "exam", "rpc", "secret", "app"];
const CALL = /(?:errors\.New|fmt\.Errorf|writeError|failure|permanent)\([^"\n`]*?("(?:[^"\\\n]|\\.)*")/g;
const FIELD = /(?:\b(?:Label|Help|Message)|\.Note|\bhint)(?:: +| = |, wanted\.Note = StatusPending, )("(?:[^"\\\n]|\\.)*")/g;

/** 服务端写给管理员看的说明和错误。变量换成 {0}，错误前后的嵌套部分去掉，它们各自有译文 */
export function servedMessages() {
	const found = new Set<string>();
	for (const file of globSync("**/*.go", { cwd: root })) {
		const inner = INNER.includes(file.split("/")[0] ?? "");
		if (inner || file.endsWith("_test.go") || file.includes("testdata")) continue;
		const code = readFileSync(root + file, "utf8");
		for (const [, literal] of [...code.matchAll(CALL), ...code.matchAll(FIELD)]) {
			let n = 0;
			const text = (JSON.parse(literal as string) as string)
				.replace(/^%[ws](?:: |：)/, "")
				.replace(/(?:: |：)%[wv]$/, "")
				.replace(/%[+#]?[a-z]/g, () => `{${n++}}`)
				.trim();
			if (/[\u4e00-\u9fff]/.test(text)) found.add(text);
		}
	}
	const tasks = readFileSync(`${root}models/models.go`, "utf8").match(/^var Tasks = [\s\S]*?^}/m)?.[0] ?? "";
	const steps = readFileSync(`${root}platform/platform.go`, "utf8").match(/Steps: +\[\]string\{.*\}/g) ?? [];
	for (const [, text] of [tasks, ...steps].join("\n").matchAll(/"([^"]*[\u4e00-\u9fff][^"]*)"/g)) found.add(text as string);
	const vendors = readFileSync(`${root}llm/vendors.go`, "utf8").matchAll(/^\t\{"[^"]+", "([^"]*[\u4e00-\u9fff][^"]*)"/gm);
	for (const [, name] of vendors) found.add(name as string);
	// 音色的说明和分组
	for (const file of globSync(["llm/*.go", "models/match.go"], { cwd: root })) {
		const code = readFileSync(root + file, "utf8");
		for (const [, text] of code.matchAll(/\b(?:Note|[Gg]roup)(?:: | = )"([^"]*[\u4e00-\u9fff][^"]*)"/g))
			found.add(text as string);
	}
	return [...found];
}
