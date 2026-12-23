import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { translate } from "../messages.ts";
import { language, served, servedIn, t, use } from "../src/admin/i18n.ts";
import { servedMessages } from "./served.ts";

const src = new URL("../src/", import.meta.url).pathname;
const locales = ["en", "ja"].map((name) => ({
	name,
	table: JSON.parse(readFileSync(`${src}admin/locales/${name}.json`, "utf8")),
}));
const holes = (text: string) => [...new Set(text.match(/\{\d+/g))].sort().join();

afterEach(() => use({ ui: {}, server: {} }));

test("每一处文字都有译文，也没有多余的", () => {
	const files = globSync(["admin/**/*.{ts,tsx}", "shared/*.{ts,tsx}"], { cwd: src }).filter((f) => !f.endsWith("i18n.ts"));
	const ui = new Set(files.flatMap((file) => translate(readFileSync(src + file, "utf8"), file).messages));
	for (const { name, table } of locales) {
		for (const [part, wanted] of [
			["ui", ui],
			["server", new Set(servedMessages())],
		] as const) {
			const have = new Set(Object.keys(table[part]));
			assert.deepEqual(
				[...wanted].filter((key) => !have.has(key)),
				[],
				`locales/${name}.json 的 ${part} 缺少译文`,
			);
			assert.deepEqual(
				[...have].filter((key) => !wanted.has(key)),
				[],
				`locales/${name}.json 的 ${part} 有用不到的译文`,
			);
			for (const [key, text] of Object.entries<string>(table[part])) assert.equal(holes(text), holes(key), `${name}：${key}`);
		}
	}
});

test("源码里的中文换成查表", () => {
	const { code, messages } = translate(
		`import { a } from "./中文.ts";
type Kind = "种类";
const x = { "键": \`\${n + 1} 张\`, y: cond ? "是" : \`外\${"内"}\` }; // 注释
const el = (
	<Card title="标题">
		<Icon name="a" />
		和{name}说 <b>你好</b>，
		再见
		{/* 说明 */}
		{more && <i>更多</i>}
	</Card>
);`,
		"a.tsx",
	);
	assert.equal(
		code,
		`import { a } from "./中文.ts";
type Kind = "种类";
const x = { "键": __t("{0} 张", n + 1), y: cond ? __t("是") : __t("外{0}", __t("内")) }; // 注释
const el = (
	<Card title={__t("标题")}>
		<Icon name="a" />{__rich("和{0}说 {1}， 再见", name, <b>{__t("你好")}</b>)}
		{more && <i>{__t("更多")}</i>}
	</Card>
);`,
	);
	assert.equal(messages.length, 8);
});

test("代入内容和单复数", () => {
	use({ ui: { "{0} 个{1}": "{0} {0|model|models}{1}", 空: "" }, server: {} });
	assert.equal(t("{0} 个{1}", 1, "!"), "1 model!");
	assert.equal(t("{0} 个{1}", 2, ""), "2 models");
	assert.equal(t("空"), "");
	assert.equal(t("没有译文 {0}", "x"), "没有译文 x");
});

test("服务端的错误逐段翻译", () => {
	const table = {
		设置无效: "Invalid settings",
		"时区 {0} 不存在": "Time zone {0} doesn't exist",
		"{0} 不能用于{1}": "{0} can't be used for {1}",
		画图: "drawing",
	};
	use({ ui: {}, server: table });
	assert.equal(served('设置无效: 时区 "a: b" 不存在'), 'Invalid settings: Time zone "a: b" doesn\'t exist');
	assert.equal(served("设置无效：m1 不能用于画图"), "Invalid settings: m1 can't be used for drawing");
	assert.equal(served("别的: 设置无效"), "别的: 设置无效");
	assert.deepEqual(servedIn({ kinds: [{ label: "画图" }], name: "画图" }, new Set(["kinds"])), {
		kinds: [{ label: "drawing" }],
		name: "画图",
	});
});

test("选过的语言优先，其次跟随浏览器", () => {
	assert.equal(language("ja", ["en-US"]), "ja");
	assert.equal(language(null, ["fr", "zh-TW", "en"]), "zh-CN");
	assert.equal(language(null, ["fr"]), "en");
});
