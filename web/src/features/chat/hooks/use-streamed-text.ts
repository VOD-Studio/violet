import { useReducedMotion } from "@shared/lib/motion";
import { useEffect, useRef, useState } from "react";

/** 约 25 帧，正文每一步都要重新排版，更密没有意义。 */
const STEP_MS = 40;
/** 每秒至少写出的字数。 */
const MIN_RATE = 30;
/** 按这个时长追上积压，比服务端大约 0.8 秒一次的更新略快，不会越落越远。 */
const CATCH_UP_SECONDS = 0.6;

/** 表情、提及、图片占位符和网址要整个出现，写到一半会露出原始标记。 */
const WHOLE = /!?\[[^\]\n]*\](?:\([^)\n]*\))?|@\([^)\n]*\)|https?:\/\/\S+/g;

function visibleLength(text: string, length: number): number {
	if (length >= text.length) return text.length;
	for (const match of text.matchAll(WHOLE)) {
		if (match.index >= length) break;
		const end = match.index + match[0].length;
		if (end > length) return end;
	}
	const code = text.charCodeAt(length - 1);
	return code >= 0xd800 && code <= 0xdbff ? length + 1 : length;
}

interface StreamedText {
	text: string;
	/** 还有内容没有写出来。 */
	writing: boolean;
}

/**
 * 把一段段到达的正文平滑地写出来。
 *
 * @param text - 到目前为止的全文
 * @param live - 后面还会有更新
 * @param fromStart - 从头写出；为 false 时已有的部分直接显示，只写后面新增的
 * @returns 当前应显示的部分；从未 live 且不从头写出，或用户要求减少动态效果时始终是全文
 */
export function useStreamedText(text: string, live: boolean, fromStart: boolean): StreamedText {
	const reduced = useReducedMotion();
	const [streaming, setStreaming] = useState(live || fromStart);
	const [shown, setShown] = useState(fromStart ? 0 : text.length);
	const position = useRef(shown);
	if (live && !streaming) setStreaming(true);

	useEffect(() => {
		if (!streaming) return;
		let last = performance.now();
		let frame = 0;
		const step = (now: number) => {
			const elapsed = now - last;
			if (elapsed >= STEP_MS || position.current >= text.length) {
				last = now;
				const rate = Math.max(
					MIN_RATE,
					(text.length - position.current) / CATCH_UP_SECONDS,
				);
				position.current = Math.min(
					text.length,
					position.current + (rate * elapsed) / 1000,
				);
				setShown(Math.floor(position.current));
			}
			if (position.current < text.length) frame = requestAnimationFrame(step);
			else if (!live) setStreaming(false);
		};
		if (reduced) position.current = text.length;
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [text, live, streaming, reduced]);

	if (!streaming || reduced) return { text, writing: false };
	const length = visibleLength(text, shown);
	return { text: text.slice(0, length), writing: length < text.length };
}
