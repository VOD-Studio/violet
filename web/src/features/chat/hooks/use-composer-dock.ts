import { useCallback } from "react";

/**
 * 输入栏浮在消息上面，把它占的高度写进 `--chat-dock`，消息列表据此在底部留白。
 *
 * @returns 挂在同时装着消息列表和输入栏的元素上；输入栏换成禁言说明时自动改量新的
 */
export function useComposerDock() {
	return useCallback((host: HTMLElement | null) => {
		if (!host || typeof ResizeObserver === "undefined") return;
		let dock: HTMLElement | null = null;
		const measure = () => {
			if (dock) host.style.setProperty("--chat-dock", `${dock.offsetHeight}px`);
		};
		const resized = new ResizeObserver(measure);
		const find = () => {
			const next = host.querySelector<HTMLElement>(":scope > [data-chat-composer]");
			if (next === dock) return;
			if (dock) resized.unobserve(dock);
			dock = next;
			if (dock) resized.observe(dock);
			measure();
		};
		find();
		const swapped = new MutationObserver(find);
		swapped.observe(host, { childList: true });
		return () => {
			resized.disconnect();
			swapped.disconnect();
		};
	}, []);
}
