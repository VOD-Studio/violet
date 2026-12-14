import * as request from "@shared/api/request";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatMessageContent } from "../ChatMessageContent";

function message(content: string, client = new QueryClient()) {
	return render(
		<QueryClientProvider client={client}>
			<ChatMessageContent content={content} />
		</QueryClientProvider>,
	);
}

const id = "BV1B7411m7LV";
const other = "BV1B7411m7LX";

function player() {
	return new URL((screen.getByTitle(/^B 站播放器：/) as HTMLIFrameElement).src);
}

describe("聊天平台卡片", () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it("点播前不请求推荐，切换时同步视频和原站入口，关闭后移除播放器", async () => {
		const get = vi
			.spyOn(request, "apiGet")
			.mockResolvedValueOnce({ id, title: "分享视频", owner: "作者", duration: 3723 })
			.mockResolvedValueOnce([{ id: other, title: "下一个视频" }])
			.mockRejectedValueOnce(new Error("推荐不可用"));
		const href = `https://www.bilibili.com/video/${id}?p=2&t=70&share_source=copy`;
		message(href);
		const play = await screen.findByRole("button", { name: "播放 分享视频" });
		expect(play.textContent).toContain("作者 · 1:02:03 · 第 2 P");
		expect(document.querySelector("iframe")).toBeNull();
		expect(get).toHaveBeenCalledTimes(1);
		fireEvent.click(play);
		const next = await screen.findByRole("button", { name: "下一个视频" });
		expect(player().origin).toBe("https://player.bilibili.com");
		expect(Object.fromEntries(player().searchParams)).toEqual({
			isOutside: "true",
			autoplay: "1",
			bvid: id,
			p: "2",
			t: "70",
		});
		expect(screen.getByRole("link", { name: "在 B 站观看" }).getAttribute("href")).toBe(href);
		fireEvent.click(next);
		await screen.findByText("暂时无法读取相关推荐");
		expect(player().searchParams.get("bvid")).toBe(other);
		expect(player().searchParams.has("p")).toBe(false);
		expect(screen.getByRole("link", { name: "在 B 站观看" }).getAttribute("href")).toBe(
			`https://www.bilibili.com/video/${other}`,
		);
		fireEvent.click(screen.getByRole("button", { name: "返回分享的视频" }));
		expect(player().searchParams.get("t")).toBe("70");
		fireEvent.click(screen.getByRole("button", { name: "关闭" }));
		await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
	});

	it("短链还原的视频使用返回的分 P，并优先使用显式起播位置", async () => {
		vi.spyOn(request, "apiGet")
			.mockResolvedValueOnce({ id, page: 2, start: 3 })
			.mockResolvedValueOnce([]);
		message("https://b23.tv/short?t=88");
		fireEvent.click(await screen.findByRole("button", { name: /播放 B 站视频/ }));
		await screen.findByText("暂无相关推荐");
		expect(Object.fromEntries(player().searchParams)).toMatchObject({
			bvid: id,
			p: "2",
			t: "88",
		});
	});

	it("资料请求断开时 av 编号仍可用，不把短码冒充视频编号", async () => {
		vi.spyOn(request, "apiGet").mockRejectedValue(new Error("连接中断"));
		message("https://www.bilibili.com/video/av42\nhttps://b23.tv/fail");
		const short = await screen.findByRole("link", { name: /在 B 站打开分享/ });
		expect(short.getAttribute("href")).toBe("https://b23.tv/fail");
		fireEvent.click(await screen.findByRole("button", { name: /播放 B 站视频 · av42/ }));
		await screen.findByText("暂时无法读取相关推荐");
		expect(player().searchParams.get("aid")).toBe("42");
		expect(player().searchParams.has("bvid")).toBe(false);
	});

	it("已知访问受限时只提供原链接", async () => {
		vi.spyOn(request, "apiGet").mockResolvedValueOnce({ id, restricted: true });
		const href = `https://www.bilibili.com/video/${id}`;
		message(href);
		const link = await screen.findByRole("link", { name: /视频不可公开访问/ });
		expect(link.getAttribute("href")).toBe(href);
		expect(screen.queryByRole("button", { name: /播放/ })).toBeNull();
	});

	it("知乎使用公开标题，验证页不当作正文，跳转仍指向原链接", () => {
		const client = new QueryClient();
		const question = "https://www.zhihu.com/question/123";
		const answer = `${question}/answer/456`;
		for (const [url, title] of [
			[question, "为什么天空是蓝色的？ - 知乎"],
			[answer, "安全验证 - 知乎"],
		]) {
			client.setQueryData(["link-previews", url], {
				url,
				card: { title, description: "", site_name: "知乎", image_url: "" },
				pending: false,
			});
		}
		message(`${question}\n${answer}?share=copy`, client);
		expect(screen.getByRole("link", { name: /为什么天空是蓝色的/ }).getAttribute("href")).toBe(
			question,
		);
		expect(screen.getByRole("link", { name: /知乎回答 · 456/ }).getAttribute("href")).toBe(
			`${answer}?share=copy`,
		);
		expect(screen.queryByText(/安全验证/)).toBeNull();
	});
});
