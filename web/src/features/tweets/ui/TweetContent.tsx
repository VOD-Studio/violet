import type { TweetEmoteRef } from "@entities/tweet/model/types";
import { displayUrl, tokenizeLinks } from "@shared/lib/linkify";
import { prefersReducedMotion } from "@shared/lib/spring";
import { EmojiText } from "@shared/ui/emoji-text";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { shouldCollapseTweet } from "../lib/tweet-weight";
import styles from "./TweetCard.module.css";

/** 固定的顶栏加一点空。 */
const HEADER_ROOM = 88;
/** 收起来时露出多高，与 `.folded` 一致。 */
const FOLDED_HEIGHT = 173;

export const HASHTAG_REGEX = /#([^#\r\n]{1,50})#/g;

export interface TweetContentProps {
	/** 推文正文 */
	content: string;
	/** 表情映射表，key 为 [name]，value 为表情图片 URL */
	emote?: Record<string, TweetEmoteRef>;
	className?: string;
	/**
	 * 时间线超出短推阈值时折叠，点击原地展开或收起。
	 * @default false
	 */
	collapsible?: boolean;
}

/**
 * 正文三级切分：URL > `#话题#` > `[emote]`。
 *
 * 先切 URL（fragment 里的 `#` 不被话题吞并），URL 之外的文本块再走话题切分，
 * 话题之外的纯文本交给 EmojiText 做表情替换。
 */
export function TweetContent({
	content,
	emote,
	className,
	collapsible = false,
}: TweetContentProps) {
	if (!content) return null;

	const elements: React.ReactNode[] = [];
	let cursor = 0;
	for (const link of tokenizeLinks(content)) {
		if (link.start > cursor) {
			elements.push(...renderChunk(content.slice(cursor, link.start), cursor, emote));
		}
		elements.push(
			<a
				key={`link-${link.start}`}
				href={link.href}
				target="_blank"
				rel="noopener noreferrer nofollow"
				onClick={(e) => e.stopPropagation()}
			>
				{displayUrl(link.text)}
			</a>,
		);
		cursor = link.end;
	}
	if (cursor < content.length) {
		elements.push(...renderChunk(content.slice(cursor), cursor, emote));
	}

	return (
		<FoldableText foldable={collapsible && shouldCollapseTweet(content)} className={className}>
			{elements}
		</FoldableText>
	);
}

interface FoldableTextProps {
	foldable: boolean;
	className?: string;
	children: React.ReactNode;
}

/** 正文。长的先收起来；量过以后没有藏起什么，就不给按钮。 */
function FoldableText({ foldable, className, children }: FoldableTextProps) {
	const textRef = useRef<HTMLParagraphElement>(null);
	const [expanded, setExpanded] = useState(false);
	const [fits, setFits] = useState(false);
	const folded = foldable && !expanded;

	useEffect(() => {
		const text = textRef.current;
		if (!folded || !text || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => {
			setFits(text.scrollHeight > 0 && text.scrollHeight <= FOLDED_HEIGHT + 1);
		});
		observer.observe(text);
		return () => observer.disconnect();
	}, [folded]);

	const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		const card = event.currentTarget.closest("article");
		flushSync(() => setExpanded(!expanded));
		// 收起一条很长的以后，它的开头可能还在屏幕上方
		if (expanded && card && card.getBoundingClientRect().top < HEADER_ROOM) {
			card.style.scrollMarginTop = `${HEADER_ROOM}px`;
			card.scrollIntoView({
				block: "start",
				behavior: prefersReducedMotion() ? "auto" : "smooth",
			});
		}
	};

	return (
		<div>
			<p
				ref={textRef}
				className={cn(styles.text, folded && !fits && styles.folded, className)}
			>
				{children}
			</p>
			{foldable && (expanded || !fits) && (
				<button
					type="button"
					aria-expanded={expanded}
					onClick={toggle}
					className={styles.unfold}
				>
					{expanded ? "收起" : "显示更多"}
				</button>
			)}
		</div>
	);
}

/** 单个非 URL 文本块的 `#话题#` 切分；话题之外的文本支持表情。 */
function renderChunk(
	chunk: string,
	base: number,
	emote?: Record<string, TweetEmoteRef>,
): React.ReactNode[] {
	const elements: React.ReactNode[] = [];
	let lastIndex = 0;
	// 共享正则实例，进入前重置 lastIndex，避免上一次调用残留游标
	HASHTAG_REGEX.lastIndex = 0;
	let match: RegExpExecArray | null = HASHTAG_REGEX.exec(chunk);

	while (match !== null) {
		const matchStart = match.index;
		const matchEnd = match.index + match[0].length;
		const fullMatch = match[0];
		const tagName = match[1];

		if (matchStart > lastIndex) {
			elements.push(
				<EmojiText
					key={`text-${base + lastIndex}`}
					text={chunk.slice(lastIndex, matchStart)}
					emote={emote}
				/>,
			);
		}
		elements.push(
			<Link
				key={`tag-${base + matchStart}-${tagName}`}
				to="/tweets/topics/$tag"
				params={{ tag: tagName }}
				onClick={(e) => e.stopPropagation()}
			>
				{fullMatch}
			</Link>,
		);

		lastIndex = matchEnd;
		match = HASHTAG_REGEX.exec(chunk);
	}
	if (lastIndex < chunk.length) {
		elements.push(
			<EmojiText
				key={`text-${base + lastIndex}`}
				text={chunk.slice(lastIndex)}
				emote={emote}
			/>,
		);
	}
	return elements;
}

export default TweetContent;
