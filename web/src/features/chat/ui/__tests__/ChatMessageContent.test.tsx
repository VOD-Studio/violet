/**
 * ChatMessageContent 测试
 *
 * 覆盖聊天专属 Markdown 子集的产品决策：行内格式 + 代码块基础，不含表格/任务
 * 列表/标题；单换行保留为 <br>；Markdown 图片降级为链接；表情占位符替换与
 * 嵌套格式兼容。
 */
import * as request from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatMessageContent } from "../ChatMessageContent";

describe("ChatMessageContent", () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("仓库接口不可用时仍显示已有的网页预览，跳转保留锚点", async () => {
		const client = new QueryClient();
		const url = "https://github.com/VOD-Studio/violet";
		vi.spyOn(request, "apiGet").mockRejectedValueOnce(new Error("仓库资料不可用"));
		client.setQueryData(["link-previews", url], {
			url,
			card: { title: "Violet 项目主页", description: "", site_name: "GitHub", image_url: "" },
			pending: false,
		});
		render(
			<QueryClientProvider client={client}>
				<ChatMessageContent content={`${url}#readme`} />
			</QueryClientProvider>,
		);
		const link = await screen.findByRole("link", { name: /Violet 项目主页/ });
		expect(link.getAttribute("href")).toBe(`${url}#readme`);
	});

	it("哈希单曲无法解析时保留歌曲编号与原地址，不展示音乐首页", async () => {
		const client = new QueryClient();
		const url = "https://music.163.com/#/song?id=347230";
		vi.spyOn(request, "apiGet").mockRejectedValueOnce(new Error("歌曲资料不可用"));
		render(
			<QueryClientProvider client={client}>
				<ChatMessageContent content={url} />
			</QueryClientProvider>,
		);
		const link = await screen.findByRole("link", { name: /网易云音乐单曲 · 347230/ });
		expect(link.getAttribute("href")).toBe(url);
	});

	it("渲染行内格式：粗体/斜体/删除线/行内代码/链接", () => {
		const client = new QueryClient();
		client.setQueryData(["link-previews", "https://example.com/"], {
			url: "https://example.com/",
			card: null,
			pending: false,
		});
		const { container } = render(
			<QueryClientProvider client={client}>
				<ChatMessageContent content="**粗体** *斜体* ~~删除线~~ `code` [链接](https://example.com)" />
			</QueryClientProvider>,
		);
		expect(container.querySelector("strong")?.textContent).toBe("粗体");
		expect(container.querySelector("em")?.textContent).toBe("斜体");
		expect(container.querySelector("del")?.textContent).toBe("删除线");
		expect(container.querySelector("code")?.textContent).toBe("code");
		const link = container.querySelector("a");
		expect(link?.getAttribute("href")).toBe("https://example.com");
		expect(link?.getAttribute("target")).toBe("_blank");
	});

	it("单换行保留为 <br>，不合并成一段（对齐 composer 的 Shift+Enter 折行）", () => {
		const { container } = render(<ChatMessageContent content={"第一行\n第二行\n第三行"} />);
		expect(container.querySelectorAll("br").length).toBe(2);
	});

	it("标题降级为加粗文本，不渲染 h1-h6", () => {
		const { container } = render(<ChatMessageContent content="# 标题" />);
		expect(container.querySelector("h1")).toBeNull();
		expect(container.querySelector("strong")?.textContent).toBe("标题");
	});

	it("不解析表格语法，保持字面文本", () => {
		const { container } = render(
			<ChatMessageContent content={"| a | b |\n| - | - |\n| 1 | 2 |"} />,
		);
		expect(container.querySelector("table")).toBeNull();
		expect(container.textContent).toContain("| a | b |");
	});

	it("不解析任务列表语法，普通列表项无 checkbox", () => {
		const { container } = render(<ChatMessageContent content="- [ ] 待办" />);
		expect(container.querySelector('input[type="checkbox"]')).toBeNull();
		expect(container.querySelector("li")?.textContent).toContain("[ ] 待办");
	});

	it("Bot 正文支持标题、表格与任务列表", () => {
		const { container } = render(
			<ChatMessageContent
				variant="bot"
				content={"# 结果\n\n| 项目 | 值 |\n| --- | --- |\n| A | 1 |\n\n- [x] 完成"}
			/>,
		);
		expect(container.querySelector("h3")?.textContent).toBe("结果");
		expect(container.querySelector("table")?.textContent).toContain("A1");
		expect(container.querySelector('input[type="checkbox"]')?.hasAttribute("checked")).toBe(
			true,
		);
	});

	it("Markdown 图片语法降级为链接，不发起图片请求", () => {
		const { container } = render(
			<ChatMessageContent content="![截图](https://evil.example.com/track.png)" />,
		);
		expect(container.querySelector("img")).toBeNull();
		const link = container.querySelector("a");
		expect(link?.getAttribute("href")).toBe("https://evil.example.com/track.png");
		expect(link?.textContent).toBe("截图");
	});

	it("命中 emote 表的占位符渲染为表情图片，即使嵌在粗体内部", () => {
		const emote = { "[doge]": { url: "/uploads/emojis/doge.png" } };
		const { container } = render(
			<ChatMessageContent content="**[doge]** 你好" emote={emote} />,
		);
		expect(container.querySelector("strong img")?.getAttribute("src")).toBe(
			"/uploads/emojis/doge.png",
		);
	});
	it("自定义与系统图片表情均可预览，保留尺寸、关系与各自触发元素", () => {
		const emote = {
			"[mycat:emoji-1]": {
				url: "/uploads/emojis/mycat.png",
				custom_emoji_id: "emoji-1",
				relation: "none" as const,
			},
			"[doge]": { url: "/uploads/emojis/doge.png" },
		};
		const onImage = vi.fn();
		const { container } = render(
			<ChatMessageContent
				content="[mycat:emoji-1][doge][mycat:emoji-1] 😀"
				emote={emote}
				onImage={onImage}
			/>,
		);
		const [custom, system] = container.querySelectorAll("img");
		expect(custom?.dataset.customEmojiId).toBe("emoji-1");
		expect(custom?.dataset.relation).toBe("none");
		expect(system?.dataset.customEmojiId).toBeUndefined();
		// 气泡里夹着文字：自定义表情按贴纸行内 28px，系统表情无 size 元数据时为小表情 20px
		expect(custom?.className).toContain("size-7");
		expect(system?.className).toContain("size-5");
		const previews = screen.getAllByRole("button", { name: /^查看表情/ });
		expect(previews).toHaveLength(3);
		fireEvent.click(custom);
		expect(onImage).toHaveBeenLastCalledWith(
			{ url: "/uploads/emojis/mycat.png", thumbnail: "/uploads/emojis/mycat.png" },
			previews[0],
		);
		fireEvent.click(system);
		expect(onImage).toHaveBeenLastCalledWith(
			{ url: "/uploads/emojis/doge.png", thumbnail: "/uploads/emojis/doge.png" },
			previews[1],
		);
		previews[2].focus();
		expect(document.activeElement).toBe(previews[2]);
		fireEvent.click(previews[2]);
		expect(onImage).toHaveBeenLastCalledWith(
			{ url: "/uploads/emojis/mycat.png", thumbnail: "/uploads/emojis/mycat.png" },
			previews[2],
		);
	});

	it("行内贴纸先显示静态图，悬停或键盘聚焦时播放动图", () => {
		const emote = {
			"[cat:emoji-2]": {
				url: "/uploads/emojis/cat.webp",
				gif_url: "/uploads/emojis/cat.gif",
				custom_emoji_id: "emoji-2",
			},
		};
		render(<ChatMessageContent content="看 [cat:emoji-2]" emote={emote} onImage={vi.fn()} />);
		const image = screen.getByAltText("[cat:emoji-2]");
		const trigger = screen.getByRole("button", { name: "查看表情 [cat:emoji-2]" });
		expect(image.getAttribute("src")).toBe("/uploads/emojis/cat.webp");
		fireEvent.pointerEnter(trigger);
		expect(image.getAttribute("src")).toBe("/uploads/emojis/cat.gif");
		fireEvent.pointerLeave(trigger);
		fireEvent.focus(trigger);
		expect(image.getAttribute("src")).toBe("/uploads/emojis/cat.gif");
		fireEvent.blur(trigger);
		expect(image.getAttribute("src")).toBe("/uploads/emojis/cat.webp");
	});

	it("未命中 emote 表的占位符保持字面文本", () => {
		const emote = { "[doge]": { url: "/uploads/emojis/doge.png" } };
		const { container } = render(
			<ChatMessageContent content="你好[unknown]世界" emote={emote} />,
		);
		expect(container.textContent).toContain("[unknown]");
		expect(container.querySelector("img")).toBeNull();
	});

	it("非图片 URL 的 emote（颜文字）降级为文本", () => {
		const emote = { "[颜文字]": { url: "(╯°□°）╯︵ ┻━┻" } };
		const { container } = render(
			<ChatMessageContent content="激动[颜文字] 😀" emote={emote} onImage={vi.fn()} />,
		);
		expect(container.querySelector("img")).toBeNull();
		expect(container.textContent).toContain("(╯°□°）╯︵ ┻━┻");
		expect(container.querySelector("button")).toBeNull();
	});

	it("![img:id] 命中 inlineMedia 还原为内联图片，文字环绕且点击回调媒体", () => {
		const media = {
			id: "media-1",
			url: "https://cdn.example.com/a.png",
			mime_type: "image/png",
			size: 1,
		};
		const onImage = vi.fn();
		const { container } = render(
			<ChatMessageContent
				content="123![img:media-1]456"
				inlineMedia={[media]}
				onImage={onImage}
			/>,
		);
		const img = container.querySelector("img");
		expect(img?.getAttribute("src")).toBe("https://cdn.example.com/a.png");
		const p = container.querySelector("p");
		expect(p?.childNodes[0]?.textContent).toBe("123");
		expect(p?.childNodes[2]?.textContent).toBe("456");
		fireEvent.click(img as Element);
		expect(onImage).toHaveBeenCalledWith(media, img?.closest("button"));
	});

	it("文字里的图片一直取不到时，点它会再取一次并照常预览", () => {
		vi.useFakeTimers();
		const media = { id: "m", url: "/remote.png", mime_type: "image/png", size: 1 };
		const onImage = vi.fn();
		render(
			<ChatMessageContent content="看![img:m]这个" inlineMedia={[media]} onImage={onImage} />,
		);
		for (const delay of [1500, 5000, 15_000, 60_000]) {
			fireEvent.error(screen.getByRole("img"));
			act(() => vi.advanceTimersByTime(delay));
		}
		const failed = screen.getByRole("img");
		fireEvent.click(screen.getByRole("button", { name: "查看图片" }));
		expect(screen.getByRole("img")).not.toBe(failed);
		expect(onImage).toHaveBeenCalledOnce();
		vi.useRealTimers();
	});

	it("末尾刚写出的字带不透明度，跨过粗体与列表，不破坏结构和文字", () => {
		const content = "开头\n\n- 第一\n- **第二**😀";
		const { container, rerender } = render(
			<ChatMessageContent
				content={content}
				variant="bot"
				fade={[0.1, 0.1, 0.4, 0.8, 1, 1]}
			/>,
		);
		const faded = () =>
			[...container.querySelectorAll<HTMLElement>("span[style]")].map((span) => [
				span.textContent,
				span.style.opacity,
			]);
		expect(faded()).toEqual([
			["第", "0.8"],
			["二", "0.4"],
			["😀", "0.1"],
		]);
		expect(container.querySelector("strong")?.textContent).toBe("第二");
		expect([...(container.querySelector("ul")?.children ?? [])].map((c) => c.tagName)).toEqual([
			"LI",
			"LI",
		]);
		expect(container.querySelector("[node]")).toBeNull();
		rerender(<ChatMessageContent content={content} variant="bot" fade={[]} />);
		expect(faded()).toEqual([]);
	});

	it("多个占位符各自命中 inlineMedia 中对应媒体", () => {
		const mediaA = {
			id: "media-a",
			url: "https://cdn.example.com/a.png",
			mime_type: "image/png",
			size: 1,
		};
		const mediaB = {
			id: "media-b",
			url: "https://cdn.example.com/b.png",
			mime_type: "image/png",
			size: 1,
		};
		const { container } = render(
			<ChatMessageContent
				content="123![img:media-a]456![img:media-b]789"
				inlineMedia={[mediaA, mediaB]}
			/>,
		);
		const imgs = container.querySelectorAll("img");
		expect(imgs.length).toBe(2);
		expect(imgs[0]?.getAttribute("src")).toBe("https://cdn.example.com/a.png");
		expect(imgs[1]?.getAttribute("src")).toBe("https://cdn.example.com/b.png");
	});

	it("![img:id] 未提供 inlineMedia 时不渲染图片也不泄漏占位符", () => {
		const { container } = render(<ChatMessageContent content="文字![img:other]文字" />);
		expect(container.querySelector("img")).toBeNull();
		expect(container.textContent).not.toContain("![img:other]");
		expect(container.textContent).toContain("文字");
	});

	it("含 @domain 或下划线的联邦媒体占位符不被自动链接或强调拆分", () => {
		const media = {
			id: "lxq_a_b-4dc485ed@lxq.info",
			url: "/api/v1/chat/conversations/c1/messages/m1/federated-media/lxq_a_b-4dc485ed%40lxq.info",
			mime_type: "image/png",
			size: 40738,
		};
		const { container } = render(
			<ChatMessageContent
				content="![img:lxq_a_b-4dc485ed@lxq.info]配文 `![img:code@lxq.info]` ![img:alt@lxq.info](https://evil.example/a.png)"
				inlineMedia={[media]}
			/>,
		);
		const imgs = container.querySelectorAll("img");
		expect(imgs).toHaveLength(1);
		expect(imgs[0]?.getAttribute("src")).toBe(media.url);
		expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
		expect(container.querySelector("code")?.textContent).toBe("![img:code@lxq.info]");
		const link = container.querySelector("a");
		expect(link?.getAttribute("href")).toBe("https://evil.example/a.png");
	});

	it("可拼接表情紧邻渲染为无边距等高块，不退化为独立贴纸", () => {
		const emote = {
			"[25年度表情包_一]": { url: "/uploads/emojis/head.png", size: 2, combinable: true },
			"[25年度表情包_猫]": { url: "/uploads/emojis/tail.png", size: 2, combinable: true },
		};
		const onImage = vi.fn();
		const { container } = render(
			<ChatMessageContent
				content="[25年度表情包_一][25年度表情包_猫]"
				emote={emote}
				onImage={onImage}
			/>,
		);
		const buttons = container.querySelectorAll('button[data-emoji-combinable="true"]');
		expect(buttons).toHaveLength(2);
		for (const button of buttons) {
			expect(button.className).toContain("p-0");
			expect(button.className).toContain("leading-none");
			const img = button.querySelector("img");
			expect(img?.className).toContain("h-10");
			expect(img?.className).toContain("w-auto");
		}
	});
});

describe("ChatMessageContent 全体提及", () => {
	afterEach(cleanup);
	it("全体提及在历史消息中显示为无主页链接的标签", () => {
		const { container } = render(
			<ChatMessageContent content="**@(all:all)** 开会" viewerID="reader" />,
		);
		expect(container.querySelector('[data-mention="all"]')?.textContent).toBe("@所有人");
		expect(container.querySelector("strong")?.textContent).toBe("@所有人");
		expect(container.querySelector("a")).toBeNull();
		expect(container.textContent).not.toContain("@(all:all)");
	});
});
