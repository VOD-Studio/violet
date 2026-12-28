import { useReducedMotion } from "@shared/lib/motion";
import { useEffect, useRef, useState } from "react";

/** 约 25 帧，正文每一步都要重新排版，更密没有意义。 */
const STEP_MS = 40;
/** 每秒至少写出的字数。 */
const MIN_RATE = 30;
/** 按这个时长追上积压，比服务端大约 0.8 秒一次的更新略快，不会越落越远。 */
const CATCH_UP_SECONDS = 0.6;
/** 一个字从透明变实的时长，毫秒。 */
const FADE_MS = 420;

/** 表情、提及、图片占位符、网址和加粗标记要整个出现，写到一半会露出原始标记。 */
const WHOLE = /!?\[[^\]\n]*\](?:\([^)\n]*\))?|@\([^)\n]*\)|https?:\/\/\S+|\*\*/g;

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

/** 加粗和行内代码写到一半时先补上结尾，免得露出星号和反引号。 */
function closeMarks(text: string): string {
	if (text.split("```").length % 2 === 0) return text;
	const start = text.lastIndexOf("\n\n") + 1;
	let tail = text.slice(start);
	for (const mark of ["`", "**"]) {
		if (tail.split(mark).length % 2 !== 0) continue;
		const body = tail.trimEnd();
		// 刚写出开头的标记，后面还没有字
		tail = body.endsWith(mark) ? body.slice(0, -mark.length) : body + mark;
	}
	return text.slice(0, start) + tail;
}

/** 写到某个位置的时刻。 */
interface Mark {
	at: number;
	length: number;
}

/** 末尾还没变实的字的不透明度，从最后一个字往前排。`marks` 按时间先后记录写到了哪里。 */
function fadeOf(marks: readonly Mark[], now: number): number[] {
	const fade: number[] = [];
	for (let m = marks.length - 1; m > 0; m--) {
		const [from, to] = [marks[m - 1], marks[m]];
		for (let i = Math.floor(to.length) - 1; i >= Math.floor(from.length); i--) {
			// 同一步写出的几个字也有先后，按位置估计各自出现的时刻
			const part = Math.min(
				1,
				Math.max(0, (i + 1 - from.length) / (to.length - from.length)),
			);
			const age = now - (from.at + (to.at - from.at) * part);
			if (age >= FADE_MS) return fade;
			fade.push(Math.max(0, age / FADE_MS));
		}
	}
	return fade;
}

interface StreamedText {
	text: string;
	/** 末尾还没变实的字的不透明度，从最后一个字往前排；全部变实时为空。 */
	fade: readonly number[];
	/** 还有内容没有写出来。 */
	writing: boolean;
}

const SOLID: readonly number[] = [];

/**
 * 把一段段到达的正文平滑地写出来，刚写出的字逐个由透明变实。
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
	const [fade, setFade] = useState(SOLID);
	const position = useRef(shown);
	const marks = useRef<Mark[]>([]);
	const textRef = useRef(text);
	const liveRef = useRef(live);
	const frameRef = useRef(0);
	const lastRef = useRef(0);
	textRef.current = text;
	liveRef.current = live;
	if (live && !streaming) setStreaming(true);

	useEffect(() => {
		if (!streaming) return;
		if (reduced) {
			position.current = textRef.current.length;
			marks.current = [];
			setShown(position.current);
			setFade(SOLID);
			if (!liveRef.current) setStreaming(false);
			return;
		}
		return () => {
			if (frameRef.current) {
				cancelAnimationFrame(frameRef.current);
				frameRef.current = 0;
			}
		};
	}, [streaming, reduced]);

	useEffect(() => {
		if (!streaming || reduced || frameRef.current !== 0) return;
		if (position.current >= text.length && marks.current.length === 0 && live) return;
		lastRef.current = performance.now();
		let fading = marks.current.length > 0;
		const step = (now: number) => {
			frameRef.current = 0;
			const currentText = textRef.current;
			const elapsed = now - lastRef.current;
			if (elapsed >= STEP_MS) {
				const begin = { at: lastRef.current, length: position.current };
				lastRef.current = now;
				const rate = Math.max(
					MIN_RATE,
					(currentText.length - position.current) / CATCH_UP_SECONDS,
				);
				position.current = Math.min(
					currentText.length,
					position.current + (rate * elapsed) / 1000,
				);
				setShown(Math.floor(position.current));
				if (position.current > begin.length) {
					// 停顿过后接着写，从这一刻起算，不把停顿也算进去
					if (marks.current.at(-1)?.at !== begin.at) marks.current.push(begin);
					marks.current.push({ at: now, length: position.current });
				} else if (position.current < begin.length) {
					marks.current = [];
				}
				while (marks.current.length > 1 && now - marks.current[1].at >= FADE_MS) {
					marks.current.shift();
				}
				const next = fadeOf(marks.current, now);
				fading = next.length > 0;
				if (!fading) marks.current = [];
				setFade(fading ? next : SOLID);
			}
			if (position.current < textRef.current.length || fading) {
				frameRef.current = requestAnimationFrame(step);
			} else if (!liveRef.current) {
				setStreaming(false);
			}
		};
		frameRef.current = requestAnimationFrame(step);
	}, [text, live, streaming, reduced]);

	if (!streaming || reduced) return { text, fade: SOLID, writing: false };
	const length = visibleLength(text, shown);
	return { text: closeMarks(text.slice(0, length)), fade, writing: length < text.length };
}
