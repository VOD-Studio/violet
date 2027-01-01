import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useChatUnreadTitle } from "../use-chat-unread-title";

afterEach(() => {
	cleanup();
	document.title = "";
	vi.useRealTimers();
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: "visible",
	});
});

it("未读数变化时更新标题，清零后恢复，重复挂载不叠加前缀", () => {
	document.title = "Violet";
	const { rerender, unmount } = renderHook(({ count }) => useChatUnreadTitle(count), {
		initialProps: { count: 0 },
		wrapper: StrictMode,
	});
	expect(document.title).toBe("Violet");
	rerender({ count: 3 });
	expect(document.title).toBe("(3 条未读) Violet");
	rerender({ count: 120 });
	expect(document.title).toBe("(99+ 条未读) Violet");
	rerender({ count: 0 });
	expect(document.title).toBe("Violet");
	rerender({ count: 2 });
	unmount();
	expect(document.title).toBe("Violet");
});

it("路由替换标题节点或文本时保留未读提示，卸载恢复最新页面标题", async () => {
	document.title = "Violet";
	const { unmount } = renderHook(() => useChatUnreadTitle(1), { wrapper: StrictMode });
	expect(document.title).toBe("(1 条未读) Violet");
	act(() => {
		const title = document.createElement("title");
		title.textContent = "图集";
		document.querySelector("title")?.replaceWith(title);
	});
	await waitFor(() => expect(document.title).toBe("(1 条未读) 图集"));
	act(() => {
		const text = document.querySelector("title")?.firstChild;
		if (text) text.nodeValue = "关于";
	});
	await waitFor(() => expect(document.title).toBe("(1 条未读) 关于"));
	unmount();
	expect(document.title).toBe("关于");
});

it("标签页切到后台且有未读时交替闪烁提示（被提及显示「有人@你」），切回前台停止闪烁", () => {
	vi.useFakeTimers();
	document.title = "Violet";
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: "hidden",
	});
	const { rerender, unmount } = renderHook(
		({ count, mention }) => useChatUnreadTitle(count, mention),
		{ initialProps: { count: 2, mention: false } },
	);
	expect(document.title).toBe("(2 条未读) Violet");
	act(() => vi.advanceTimersByTime(1000));
	expect(document.title).toBe("【新消息】Violet");
	act(() => vi.advanceTimersByTime(1000));
	expect(document.title).toBe("(2 条未读) Violet");

	rerender({ count: 2, mention: true });
	act(() => vi.advanceTimersByTime(1000));
	expect(document.title).toBe("【有人@你】Violet");

	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: "visible",
	});
	act(() => {
		document.dispatchEvent(new Event("visibilitychange"));
	});
	expect(document.title).toBe("(2 条未读) Violet");
	act(() => vi.advanceTimersByTime(3000));
	expect(document.title).toBe("(2 条未读) Violet");

	unmount();
	expect(document.title).toBe("Violet");
});

it("同时挂着两份时由后一份接管，标题不会越加越长", async () => {
	document.title = "Violet";
	const first = renderHook(() => useChatUnreadTitle(1));
	const second = renderHook(() => useChatUnreadTitle(2));
	expect(document.title).toBe("(2 条未读) Violet");
	act(() => {
		document.title = "聊天";
	});
	await waitFor(() => expect(document.title).toBe("(2 条未读) 聊天"));
	first.unmount();
	expect(document.title).toBe("(2 条未读) 聊天");
	second.unmount();
	expect(document.title).toBe("聊天");
});
