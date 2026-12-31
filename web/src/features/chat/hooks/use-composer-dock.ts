import { type CSSProperties, useCallback, useState } from "react";

/** 上一个会话的输入栏高度。换会话时先用它，量出来多半一样，不必整列消息再排一遍。 */
let lastHeight = "5.5rem";

/**
 * 输入栏浮在消息上面，把它占的高度写进 `--chat-dock`，消息列表据此在底部留白。
 *
 * @returns `ref` 和 `style` 挂在同时装着消息列表和输入栏的元素上；输入栏换成禁言说明时自动改量新的
 */
export function useComposerDock() {
	const [style] = useState(() => ({ "--chat-dock": lastHeight }) as CSSProperties);
	const ref = useCallback((host: HTMLElement | null) => {
		if (!host || typeof ResizeObserver === "undefined") return;
		let dock: HTMLElement | null = null;
		const measure = () => {
			if (!dock) return;
			const height = `${dock.offsetHeight}px`;
			// 这个变量会继承到每条消息，没变就不写
			if (host.style.getPropertyValue("--chat-dock") === height) return;
			host.style.setProperty("--chat-dock", height);
			lastHeight = height;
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
	return { ref, style };
}
