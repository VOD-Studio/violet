import { cn } from "cn";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { neckPath } from "./bubble-path";
import styles from "./LakeBubble.module.css";
import { lakeTintRef } from "./lake-tint";

/** 默认气泡：没有描边，圆角 18，组内最后一条靠发送者的一角收小。 */
export interface LakeBubbleProps {
	mine: boolean;
	children: ReactNode;
	/** 组内最后一条，且下面没有挂回应。 */
	tail?: boolean;
}

export function LakeBubble({ mine, children, tail = true }: LakeBubbleProps) {
	return (
		<div
			ref={mine ? lakeTintRef : undefined}
			className={cn("has-[.v-code-block]:w-full", styles.bubble, mine && styles.mine)}
			data-chat-bubble=""
			data-chat-bubble-theme="lake"
			data-side={mine ? "outgoing" : "incoming"}
			data-tail={tail}
		>
			{children}
		</div>
	);
}

/** 两条消息的正文都是默认气泡时才能相连；媒体、卡片和贴图主题各自独立。 */
function connectable(article: Element, edge: "first" | "last"): HTMLElement | null {
	const body = article.querySelector("[data-chat-message-body]");
	const bubble = body?.querySelector<HTMLElement>("[data-chat-bubble-theme='lake']");
	if (!body || !bubble) return null;
	const bodyBox = body.getBoundingClientRect();
	const box = bubble.getBoundingClientRect();
	const flush = edge === "first" ? box.top - bodyBox.top < 1 : bodyBox.bottom - box.bottom < 1;
	return flush ? bubble : null;
}

function measureNecks(group: HTMLElement, mine: boolean): string {
	const origin = group.getBoundingClientRect();
	const boxOf = (bubble: HTMLElement) => {
		const box = bubble.getBoundingClientRect();
		return {
			x: box.left - origin.left,
			y: box.top - origin.top,
			width: box.width,
			height: box.height,
		};
	};
	const articles = [...group.querySelectorAll(":scope > article")];
	return articles
		.slice(1)
		.map((article, index) => {
			const above = connectable(articles[index], "last");
			const below = connectable(article, "first");
			return above && below ? neckPath(boxOf(above), boxOf(below), mine) : "";
		})
		.join("");
}

/** 连着说的几条消息之间的水颈，垫在气泡后面；直接放进消息组里。 */
export function BubbleNecks({
	mine,
	count,
}: {
	mine: boolean;
	/** 组内消息数，变化时重新找气泡。 */
	count: number;
}) {
	const ref = useRef<HTMLDivElement>(null);
	const [path, setPath] = useState("");
	useLayoutEffect(() => {
		// 子组件的 effect 先于父元素的 ref，只能从自己往上找
		const group = ref.current?.parentElement;
		if (!group || count < 2 || typeof ResizeObserver === "undefined") {
			setPath("");
			return;
		}
		const update = () => setPath(measureNecks(group, mine));
		update();
		const observer = new ResizeObserver(update);
		observer.observe(group);
		for (const body of group.querySelectorAll("[data-chat-message-body]")) {
			observer.observe(body);
		}
		return () => observer.disconnect();
	}, [mine, count]);
	useLayoutEffect(() => (mine && path ? lakeTintRef(ref.current) : undefined), [mine, path]);
	return (
		<div
			ref={ref}
			aria-hidden="true"
			data-chat-bubble-necks=""
			hidden={!path}
			className={cn(styles.necks, mine && styles.mine)}
			style={path ? { clipPath: `path("${path}")` } : undefined}
		/>
	);
}
