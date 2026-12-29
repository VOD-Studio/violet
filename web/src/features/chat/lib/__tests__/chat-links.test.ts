import { describe, expect, it } from "vitest";
import { classifyChatLink, extractNeteaseSongID, parseChatLinks } from "../chat-links";

describe("parseChatLinks", () => {
	it.each([
		"chat",
		"bot",
	] as const)("%s 遵循 Markdown 结构，不读取代码与图片中的 URL", (variant) => {
		const { links } = parseChatLinks(
			[
				"`https://example.com/inline`",
				"```txt\nhttps://example.com/fenced\n```",
				"    https://example.com/indented",
				"![图片](https://example.com/image.png)",
				"[网站](https://example.com/page)",
				"https://github.com/VOD-Studio/violet",
			].join("\n\n"),
			variant,
		);
		expect(links.map((link) => link.href)).toEqual([
			"https://example.com/page",
			"https://github.com/VOD-Studio/violet",
		]);
	});

	it("引用链接解析定义，未引用的定义不生成卡片", () => {
		expect(
			parseChatLinks(
				"[文档][DOC]\n\n[doc]: https://example.com/doc\n[unused]: https://example.com/unused",
			).links,
		).toEqual([
			{ kind: "web", href: "https://example.com/doc", key: "https://example.com/doc" },
		]);
	});

	it("规范 URL 去重，同时保留第一个原链接的锚点", () => {
		const { links } = parseChatLinks(
			"https://EXAMPLE.com:443/page#first https://example.com/page#second",
		);
		expect(links).toHaveLength(1);
		expect(links[0].href).toBe("https://EXAMPLE.com:443/page#first");
	});

	it("优先识别 GitHub 和推文，X/Twitter 别名与跟踪参数不重复展示", () => {
		const { links } = parseChatLinks(
			[
				"https://github.com/VOD-Studio/violet",
				"https://github.com/vod-studio/Violet/?tab=readme",
				"https://twitter.com/jack/status/20?s=1",
				"https://x.com/i/web/status/20/photo/1",
				"https://example.com",
			].join("\n"),
		);
		expect(links.map((link) => link.kind)).toEqual(["github", "tweet", "web"]);
		expect(links[1].href).toBe("https://twitter.com/jack/status/20?s=1");
	});

	it.each([
		["https://github.com/VOD-Studio/violet", true],
		["https://x.com/jack/status/20\n\nhttps://example.com/page", true],
		["https://x.com/jack/status/20\nhttps://example.com/page", true],
		["https://x.com/jack/status/20  \nhttps://example.com/page", true],
		["<https://example.com/page>", true],
		["https://example.com/page\n<ftp://example.com/file>", false],
		["请看 https://example.com/page", false],
		["[使用说明](https://example.com/page)", false],
		["`https://example.com/page`", false],
		["> https://example.com/page", false],
		["- https://example.com/page", false],
		["![图片](https://example.com/image.png)", false],
		[" \n ", false],
	])("只隐藏没有正文含义的 URL：%s", (content, linkOnly) => {
		expect(parseChatLinks(content).linkOnly).toBe(linkOnly);
	});

	it("只把本站的确认链接显示成确认卡片", () => {
		const id = "0123456789abcdef0123456789abcdef";
		const { links, displayContent } = parseChatLinks(
			`需要你确认：删除文章\n${window.location.origin}/chat/confirm/${id}`,
		);
		expect(links).toMatchObject([{ kind: "confirmation", id }]);
		expect(displayContent).toBe("需要你确认：删除文章");
		for (const other of [
			`https://other.example/chat/confirm/${id}`,
			`${window.location.origin}/chat/confirm/x`,
		]) {
			expect(parseChatLinks(other).links).toMatchObject([{ kind: "web" }]);
		}
	});

	it("只把本站的私聊交互卡片链接识别为 mofubot-action", () => {
		const id = "0123456789abcdef0123456789abcdef";
		const { links, displayContent } = parseChatLinks(
			`请选择操作：选择要发送消息的群\n${window.location.origin}/chat/action/${id}`,
		);
		expect(links).toMatchObject([{ kind: "mofubot-action", id }]);
		expect(displayContent).toBe("请选择操作：选择要发送消息的群");
		for (const other of [
			`https://other.example/chat/action/${id}`,
			`${window.location.origin}/chat/action/short`,
		]) {
			expect(parseChatLinks(other).links).toMatchObject([{ kind: "web" }]);
		}
	});

	it("只把本站的 #mofubot-app= 链接识别为 MofuBot 应用卡片", () => {
		const encoded = encodeURIComponent("/pad/board~room-1");
		const href = `${window.location.origin}/#mofubot-app=${encoded}`;
		const { links, displayContent } = parseChatLinks(`一起来画画\n${href}`);
		expect(links).toMatchObject([
			{
				kind: "mofubot-app",
				href,
				path: "/pad/board~room-1",
				key: "mofubot-app:/pad/board~room-1",
			},
		]);
		expect(displayContent).toBe("一起来画画");
		for (const other of [
			`https://other.example/#mofubot-app=${encoded}`,
			`${window.location.origin}/settings#mofubot-app=${encoded}`,
			`${window.location.origin}/#mofubot-app=%2Fonlyone`,
			`${window.location.origin}/#mofubot-app=%2F%2Fother.example`,
			`${window.location.origin}/#mofubot-app=javascript:alert(1)`,
		]) {
			expect(parseChatLinks(other).links).toMatchObject([{ kind: "web" }]);
		}
	});

	it("仅剥离独占一行的裸 URL，句中裸 URL 保留原文并仍生成链接卡片", () => {
		expect(
			parseChatLinks(
				"https://x.com/StudioNoGimmick/status/2131630131819217303?s=20\n试试能解析吗",
			).displayContent,
		).toBe("试试能解析吗");
		expect(parseChatLinks("第一行\nhttps://example.com/page\n第二行").displayContent).toBe(
			"第一行\n第二行",
		);
		expect(parseChatLinks("看这个 https://example.com/page 很不错").displayContent).toBe(
			"看这个 https://example.com/page 很不错",
		);
		expect(parseChatLinks("请看 [文档](https://example.com/doc)").displayContent).toBe(
			"请看 [文档](https://example.com/doc)",
		);
		expect(parseChatLinks("示例 `https://example.com/code`").displayContent).toBe(
			"示例 `https://example.com/code`",
		);
	});

	it("全角左括号与中文标点粘连多个 URL 时拆分出全部干净链接且不吞掉中文正文", () => {
		const raw =
			"@卧诗泥蝶 群友们，来给 Mizuki_Miru 的项目捧个场！［ArkClash](https://github.com/VOD-Studio/ArkClash)、［kizuna](https://github.com/VOD-Studio/kizuna)、［MofuBot](https://github.com/VOD-Studio/MofuBot)、［MofuBot-Plugins](https://github.com/VOD-Studio/MofuBot-Plugins)，点进去看看，有喜欢的就顺手点个 ⭐。这回不催上班，只催 Star。";
		const { links, linkOnly, displayContent } = parseChatLinks(raw);
		expect(linkOnly).toBe(false);
		expect(displayContent).toBe(raw);
		expect(links).toEqual([
			{
				kind: "github",
				repo: "VOD-Studio/ArkClash",
				href: "https://github.com/VOD-Studio/ArkClash",
				key: "https://github.com/vod-studio/arkclash",
			},
			{
				kind: "github",
				repo: "VOD-Studio/kizuna",
				href: "https://github.com/VOD-Studio/kizuna",
				key: "https://github.com/vod-studio/kizuna",
			},
			{
				kind: "github",
				repo: "VOD-Studio/MofuBot",
				href: "https://github.com/VOD-Studio/MofuBot",
				key: "https://github.com/vod-studio/mofubot",
			},
			{
				kind: "github",
				repo: "VOD-Studio/MofuBot-Plugins",
				href: "https://github.com/VOD-Studio/MofuBot-Plugins",
				key: "https://github.com/vod-studio/mofubot-plugins",
			},
		]);
	});

	it("句中直接粘连的 GitHub 裸链接保留完整句子并提取全部卡片", () => {
		const raw =
			"@(mofu:8db0a8df-e157-4cd3-ab9c-1bccfe4bedb5) 小爱的代码库是https://github.com/VOD-Studio/veqnix 和 https://github.com/VOD-Studio/kizuna";
		const { links, linkOnly, displayContent } = parseChatLinks(raw);
		expect(linkOnly).toBe(false);
		expect(displayContent).toBe(raw);
		expect(links.map((l) => (l.kind === "github" ? l.repo : l.href))).toEqual([
			"VOD-Studio/veqnix",
			"VOD-Studio/kizuna",
		]);
	});

	it("带平衡括号与中文路径的 URL 保留完整路径且不吞掉全角逗号", () => {
		const raw = "看这个 https://zh.wikipedia.org/wiki/冒泡排序_(算法)，挺清楚的";
		const { links, displayContent } = parseChatLinks(raw);
		expect(displayContent).toBe(raw);
		expect(links).toHaveLength(1);
		expect(links[0].href).toBe("https://zh.wikipedia.org/wiki/冒泡排序_(算法)");
	});

	it("合并 B 站追踪参数和移动端别名，保留不同分 P、时间点和原始跳转", () => {
		const href = "https://www.bilibili.com/video/BV1B7411m7LV/?p=3&t=60&share_source=copy";
		const { links, linkOnly } = parseChatLinks(
			[
				href,
				"https://m.bilibili.com/video/BV1B7411m7LV?t=60&p=3",
				"https://www.bilibili.com/video/BV1B7411m7LV?p=4&t=60",
				"https://www.bilibili.com/video/BV1B7411m7LV?p=4&t=70",
				"https://bilibili.com/video/av42?p=-1&t=12s",
				"https://b23.tv/Video42?share_source=copy",
			].join("\n"),
		);
		expect(linkOnly).toBe(true);
		expect(links).toMatchObject([
			{ kind: "bilibili", ref: "BV1B7411m7LV", href, page: 3, start: 60 },
			{ ref: "BV1B7411m7LV", page: 4, start: 60 },
			{ ref: "BV1B7411m7LV", page: 4, start: 70 },
			{ ref: "av42", page: undefined, start: undefined },
			{ ref: "b23.tv/Video42" },
		]);
	});

	it("知乎问题、回答和专栏分别按公开路径去重", () => {
		const { links } = parseChatLinks(
			[
				"https://www.zhihu.com/question/123",
				"https://zhihu.com/question/123?utm=copy",
				"https://www.zhihu.com/question/123/answer/456",
				"https://zhuanlan.zhihu.com/p/456",
			].join("\n"),
		);
		expect(links).toMatchObject([
			{ kind: "zhihu", label: "知乎问题", id: "123" },
			{ kind: "zhihu", label: "知乎回答", id: "456" },
			{ kind: "zhihu", label: "知乎专栏", id: "456" },
		]);
	});

	it("不把伪造主机、作者页、错误推文路径当成真实推文", () => {
		for (const url of [
			"https://b23.tv.example.org/abc",
			"https://b23.tv/abc/def",
			"https://www.bilibili.com/video/BV1short",
			"https://www.bilibili.com/video/av0",
			"https://www.bilibili.com.example.org/video/av42",
			"https://www.zhihu.com.example.org/question/123",
			"https://www.zhihu.com/question/123/answer/456/comments",
			"https://x.com.evil.com/jack/status/20",
			"https://x.com/jack",
			"https://x.com/jack/status/nope",
			"https://github.com/VOD-Studio",
			"https://music.163.com/playlist?id=347230",
			"https://music.163.com.evil.com/song?id=347230",
		]) {
			expect(classifyChatLink(url)?.kind).toBe("web");
		}
		for (const url of [
			"javascript:alert(1)",
			"file:///tmp/a",
			"https://user:password@github.com/VOD-Studio/violet",
			"//github.com/VOD-Studio/violet",
		]) {
			expect(classifyChatLink(url)).toBeNull();
		}
	});

	it("识别网易云单曲链接（常规路径、哈希路由与移动端路径）并按 trackID 去重", () => {
		expect(extractNeteaseSongID("https://music.163.com/song?id=347230")).toBe("347230");
		expect(extractNeteaseSongID("https://music.163.com/#/song?id=347230&userid=99")).toBe(
			"347230",
		);
		expect(extractNeteaseSongID("https://y.music.163.com/m/song?id=347230")).toBe("347230");
		expect(extractNeteaseSongID("https://y.music.163.com/m/song/347230")).toBe("347230");
		expect(extractNeteaseSongID("https://music.163.com/#/playlist?id=347230")).toBeNull();

		const { links, linkOnly, displayContent } = parseChatLinks(
			[
				"听听这首",
				"https://music.163.com/#/song?id=347230&userid=1",
				"https://y.music.163.com/m/song?id=347230",
			].join("\n"),
		);
		expect(linkOnly).toBe(false);
		expect(displayContent).toBe("听听这首");
		expect(links).toEqual([
			{
				kind: "music",
				href: "https://music.163.com/#/song?id=347230&userid=1",
				trackID: "347230",
				key: "https://music.163.com/song?id=347230",
			},
		]);
	});
});
