/**
 * ChatMessageContent - 聊天消息 Markdown 渲染
 *
 * 普通聊天气泡使用轻量 Markdown；Bot 卡片追加标题、表格与任务列表。
 * Bot 卡片还会排版公式，KaTeX 用到才加载；两者都不启用 mermaid 与可运行代码块。
 *
 * 单换行走 remark-breaks 转成 <br>：保留旧版 whitespace-pre-wrap 的折行体验，
 * 否则 CommonMark 默认的段落合并规则会吃掉用户在 composer 里按 Shift+Enter
 * 换的每一行，且历史消息没法补空行来适配新规则。
 *
 * Markdown 图片语法 ![]() 降级为链接，不渲染 <img>：私聊场景下任意第三方图片
 * URL 会在打开消息时静默发起请求，泄露 IP/在线状态，这里没有图片代理能挡；
 * 真正的图片分享走既有的图片消息类型（上传 + 缩略图）。
 *
 * @ 提及渲染成跳用户主页的行内药丸：提到本人时加深底色（`data-mention-self`），
 * 与「谁在叫我」这一唯一需要视觉抢眼的信息对应。
 */

import type { CommentEmoteRef } from "@entities/comment/model/types";
import { useImageRetry } from "@shared/hooks/use-image-retry";
import { MENTION_ALL } from "@shared/lib/mention-token";
import { tierSizeClass } from "@shared/ui/emoji-text";
import { Link } from "@tanstack/react-router";
import { CodeBlock, InlineCode } from "@violet/ui";
import { cn } from "cn";
import type { ElementContent } from "hast";
import {
	type ComponentProps,
	createContext,
	lazy,
	memo,
	type ReactElement,
	type ReactNode,
	Suspense,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import ReactMarkdown, { type Components, type ExtraProps, type Options } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { parseChatLinks } from "../lib/chat-links";
import {
	rehypeChatCaret,
	rehypeChatEmoji,
	rehypeChatFade,
	rehypeChatInlineImage,
	rehypeChatMention,
	remarkChatInline,
	remarkTrimChatAutolinks,
} from "../lib/chat-markdown";
import { normalizeChatMath } from "../lib/chat-math";
import type { ChatMedia, ChatUser } from "../model/types";
import { ChatEmojiImage } from "./ChatEmojiImage";
import { ChatLinkCards } from "./ChatLinkCards";
import { ChatLinkContextMenu } from "./ChatLinkContextMenu";

const REMARK_PLUGINS = [remarkChatInline, remarkTrimChatAutolinks, remarkBreaks];
/** 单个 `$` 多半是价钱，行内公式只认 `$$…$$`，别的写法先由 `normalizeChatMath` 换过来。 */
const BOT_REMARK_PLUGINS: NonNullable<Options["remarkPlugins"]> = [
	remarkGfm,
	[remarkMath, { singleDollarTextMath: false }],
	remarkTrimChatAutolinks,
	remarkBreaks,
];

const InlineMath = lazy(() =>
	import("@shared/ui/katex").then((katex) => ({ default: katex.InlineMathFormula })),
);
const BlockMath = lazy(() =>
	import("@shared/ui/katex").then((katex) => ({ default: katex.BlockMathFormula })),
);

/** 一条公式，排好之前显示原文。长公式在自己那一行里横着滚。 */
function ChatMath({ latex, display }: { latex: string; display: boolean }) {
	const Formula = display ? BlockMath : InlineMath;
	return (
		<span
			className={cn(
				"max-w-full overflow-x-auto overflow-y-hidden",
				display ? "my-1.5 block" : "inline-block align-middle",
			)}
		>
			<Suspense fallback={latex}>
				<Formula latex={latex} />
			</Suspense>
		</span>
	);
}

/** 把 react-markdown 传入的子节点递归拼成纯文本（围栏代码块取源码用） */
function nodeToText(node: ReactNode): string {
	if (node == null || typeof node === "boolean") return "";
	if (typeof node === "string" || typeof node === "number") return String(node);
	if (Array.isArray(node)) return node.map(nodeToText).join("");
	if (typeof node === "object" && "props" in node) {
		const props = (node as ReactElement<{ children?: ReactNode }>).props;
		return nodeToText(props.children);
	}
	return "";
}

function HeadingFallback({ children }: { children?: ReactNode }) {
	return <strong className="font-semibold">{children}</strong>;
}

function ChatMarkdownLink({
	children,
	href,
}: ComponentProps<NonNullable<Exclude<Components["a"], string>>>) {
	const link = (
		<a
			href={href}
			target="_blank"
			rel="noopener noreferrer"
			className="underline underline-offset-2 hover:opacity-80"
		>
			{children}
		</a>
	);
	if (!href || !/^https?:\/\//i.test(href)) return link;
	return <ChatLinkContextMenu href={href}>{link}</ChatLinkContextMenu>;
}

/** Markdown 图片语法 ![]() 降级为链接，不加载：见文件头注释的隐私考虑。 */
function chatImg({
	src,
	alt,
	onImage,
	...rest
}: ComponentProps<NonNullable<Exclude<Components["img"], string>>> & {
	onImage?: ChatMessageContentProps["onImage"];
}) {
	const props = rest as Record<string, unknown>;
	if (props["data-emoji"]) {
		const combinable = props["data-emoji-combinable"] === "true";
		const attr = (name: string) =>
			typeof props[name] === "string" ? (props[name] as string) : undefined;
		const className = props.className as string | undefined;
		return (
			<ChatEmojiImage
				src={typeof src === "string" ? src : ""}
				motionSrc={attr("data-emoji-motion")}
				alt={alt ?? ""}
				combinable={combinable}
				customEmojiID={attr("data-custom-emoji-id")}
				relation={attr("data-relation")}
				className={
					combinable
						? onImage
							? "block h-10 w-auto"
							: "inline-block h-10 w-auto align-bottom"
						: className
				}
				buttonClassName={
					combinable ? "inline-block border-0 p-0 leading-none align-bottom" : className
				}
				onOpen={typeof src === "string" && src !== "" ? onImage : undefined}
			/>
		);
	}
	// 内联图片占位符 ![img:id] 未命中 inlineMedia（如文本消息）时不渲染，避免占位符泄漏
	if (props["data-image"]) return null;
	return (
		<ChatMarkdownLink href={typeof src === "string" ? src : undefined}>
			{alt || src}
		</ChatMarkdownLink>
	);
}

/**
 * data-mention 节点（见 chat-markdown.ts）渲染成跳用户主页的行内药丸；
 * 其余 span 原样透传（表情兜底文本节点等）。
 */
function chatSpan({
	children,
	node: _node,
	...rest
}: ComponentProps<NonNullable<Exclude<Components["span"], string>>> & ExtraProps) {
	const props = rest as Record<string, unknown>;
	if (props["data-mention"] === MENTION_ALL.id) {
		return (
			<span className="rounded bg-current/10 px-1 font-medium" data-mention={MENTION_ALL.id}>
				{children}
			</span>
		);
	}
	const username = props["data-mention-username"];
	if (typeof username !== "string") return <span {...rest}>{children}</span>;
	const self = props["data-mention-self"] === "true";
	return (
		<Link
			className={cn(
				"rounded px-1 font-medium transition-colors hover:bg-current/20",
				self ? "bg-current/25 font-semibold" : "bg-current/10",
			)}
			data-mention={props["data-mention"] as string | undefined}
			data-mention-self={self ? "true" : undefined}
			params={{ username }}
			to="/users/$username"
		>
			{children}
		</Link>
	);
}

/** 行内代码和代码块。 */
function ChatCode({ className, children }: ComponentProps<"code">) {
	const cls = className || "";
	const code = nodeToText(children).replace(/\n$/, "");
	const match = /language-(\S+)/.exec(cls);
	const language = match?.[1] ?? "";
	const isFenced = !!match || code.includes("\n");
	if (!isFenced) return <InlineCode>{children}</InlineCode>;
	return <ChatCodeBlock code={code} language={language} />;
}

/** 正在写的正文，写完以后为空；用来认出还没写完的代码块。 */
const WritingContext = createContext("");

/** 代码超过这么多行时先收起来。 */
const CODE_LINES = 15;

/** 代码块：长的先收起；还在写的时候停在最后一行，写完再给按钮。 */
function ChatCodeBlock({ code, language }: { code: string; language: string }) {
	const unfinished = useContext(WritingContext).trimEnd().endsWith(code.trimEnd());
	const ref = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 每多一段代码都要再滚到底
	useLayoutEffect(() => {
		const body = ref.current?.querySelector("[data-folded]");
		if (body) body.scrollTop = unfinished ? body.scrollHeight : 0;
	}, [unfinished, code]);
	return (
		<div
			ref={ref}
			className={cn(
				"my-1.5 [&_[data-folded]]:max-h-63!",
				unfinished && "[&_.v-code-block__more]:hidden [&_[data-folded]]:after:hidden",
			)}
		>
			<CodeBlock code={code} language={language} collapseLines={CODE_LINES} />
		</div>
	);
}

/** 列数超过这么多时横着滑，不再挤窄每一列。 */
const TABLE_COLUMNS = 4;

/** 表格：列多时横着滑，第一列留在原处，右边淡出说明后面还有。 */
function BotTable({ children, node }: ComponentProps<"table"> & ExtraProps) {
	const ref = useRef<HTMLElement>(null);
	const [more, setMore] = useState(false);
	const wide = countColumns(node) > TABLE_COLUMNS;
	useEffect(() => {
		const scroller = ref.current;
		const table = scroller?.firstElementChild;
		if (!scroller || !table) return;
		const check = () =>
			setMore(scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 2);
		const observer = new ResizeObserver(check);
		observer.observe(scroller);
		observer.observe(table);
		scroller.addEventListener("scroll", check, { passive: true });
		return () => {
			observer.disconnect();
			scroller.removeEventListener("scroll", check);
		};
	}, []);
	return (
		<section
			ref={ref}
			aria-label="表格"
			tabIndex={wide ? 0 : undefined}
			className={cn(
				"my-2 max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-ring",
				more && "mask-r-from-[calc(100%-2.875rem)]",
			)}
		>
			<table
				className={cn(
					"w-full border-collapse text-left text-sm",
					wide &&
						"whitespace-nowrap [&_:is(td,th):first-child]:sticky [&_:is(td,th):first-child]:left-0 [&_:is(td,th):first-child]:bg-(--lake-bubble)",
				)}
			>
				{children}
			</table>
		</section>
	);
}

function countColumns(table: ExtraProps["node"]): number {
	const count = (node: ElementContent): number =>
		node.type !== "element"
			? 0
			: node.tagName === "th"
				? 1
				: node.children.reduce((sum, child) => sum + count(child), 0);
	return table ? count(table) : 0;
}

const chatMarkdownComponents: Components = {
	p: ({ children }) => <p className="my-1 first:mt-0 last:mb-0">{children}</p>,
	a: ChatMarkdownLink,
	strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
	em: ({ children }) => <em className="italic">{children}</em>,
	del: ({ children }) => <del className="line-through opacity-80">{children}</del>,
	blockquote: ({ children }) => (
		<blockquote className="my-1.5 border-l-2 border-current/30 pl-3 opacity-90">
			{children}
		</blockquote>
	),
	ul: ({ children }) => <ul className="my-1 list-disc space-y-0.5 pl-5">{children}</ul>,
	ol: ({ children }) => <ol className="my-1 list-decimal space-y-0.5 pl-5">{children}</ol>,
	li: ({ children }) => <li>{children}</li>,
	hr: () => <hr className="my-2 border-current/20" />,
	// 标题：气泡宽度不适合渲染大字号标题，降级为加粗行内文本
	h1: HeadingFallback,
	h2: HeadingFallback,
	h3: HeadingFallback,
	h4: HeadingFallback,
	h5: HeadingFallback,
	h6: HeadingFallback,
	// 表情占位符替换出的 img（带 data-emoji 标记，见 chat-markdown.ts）不受影响，正常渲染。
	img: chatImg,
	// 提及占位符替换出的 span（带 data-mention 标记，见 chat-markdown.ts）渲染成用户主页链接。
	span: chatSpan,
	pre: ({ children }) => <>{children}</>,
	code: ChatCode,
};

const botMarkdownComponents: Components = {
	...chatMarkdownComponents,
	code: (props) => {
		if (!props.className?.includes("language-math")) return <ChatCode {...props} />;
		return (
			<ChatMath
				latex={nodeToText(props.children).trim()}
				display={props.className.includes("math-display")}
			/>
		);
	},
	h1: ({ children }) => <h3 className="my-2 text-base font-semibold">{children}</h3>,
	h2: ({ children }) => <h4 className="my-2 text-sm font-semibold">{children}</h4>,
	h3: ({ children }) => <h5 className="my-2 text-sm font-semibold">{children}</h5>,
	table: BotTable,
	th: ({ children }) => (
		<th className="border-b border-border py-1.5 pr-4 font-medium text-muted-foreground">
			{children}
		</th>
	),
	td: ({ children }) => (
		<td className="border-b border-border py-1.5 pr-4 tabular-nums in-[tr:last-child]:border-b-0">
			{children}
		</td>
	),
	input: ({ checked }) => (
		<input aria-label="任务状态" type="checkbox" checked={checked} disabled readOnly />
	),
};

export interface ChatMessageContentProps {
	/** 消息正文（Markdown 源文本） */
	content: string;
	/** 表情映射表，key 为 "[name]" */
	emote?: Record<string, CommentEmoteRef>;
	/** 提及映射表，key 为完整占位符 "@(username:id)"；缺省时占位符退化为 @username 文本 */
	mentions?: Record<string, ChatUser>;
	/** 当前查看者 ID，用于把提到本人的药丸标成 data-mention-self */
	viewerID?: string;
	className?: string;
	/** 消息自带的上传媒体列表：`![img:id]` 占位符命中任一 id 时还原为内联图片 */
	inlineMedia?: ChatMedia[];
	/** 图片与表情的原图信息及当前触发元素，用于预览开合定位。 */
	onImage?: (
		media: Pick<ChatMedia, "url" | "thumbnail" | "width" | "height">,
		triggerElement: HTMLElement,
	) => void;
	/** bot 启用标题、表格与任务列表。 */
	variant?: "chat" | "bot";
	/** 外层另行展示预览时复用已解析链接，正文仍按纯链接消息规则渲染。 */
	separateLinkCards?: ReturnType<typeof parseChatLinks>;
	/** 末尾正在变实的字的不透明度，从最后一个字往前排。 */
	fade?: readonly number[];
	/** 还在写，末尾带光标。 */
	caret?: boolean;
}

interface InlineImageProps {
	src: string;
	alt: string;
	className?: string;
	/** 预览按钮的说明。 */
	label: string;
	/** 不传时图片不可点。 */
	onOpen?: (triggerElement: HTMLElement) => void;
}

/** 夹在文字里的图片。自动重试用完后，点开预览的同时再取一次。 */
function InlineImage({ src, alt, className, label, onOpen }: InlineImageProps) {
	const { attempt, waiting, failed, onError, retry } = useImageRetry();
	const img = (
		<img
			key={attempt}
			src={src}
			alt={alt}
			className={cn(className, waiting && "invisible")}
			loading="lazy"
			draggable={false}
			onError={onError}
		/>
	);
	if (!onOpen) return img;
	return (
		<button
			aria-label={label}
			className="inline-block align-text-bottom focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
			onClick={(event) => {
				if (failed) retry();
				onOpen(event.currentTarget);
			}}
			type="button"
		>
			{img}
		</button>
	);
}

export const ChatMessageContent = memo(function ChatMessageContent({
	content,
	emote,
	mentions,
	viewerID,
	className,
	inlineMedia,
	onImage,
	variant = "chat",
	separateLinkCards,
	fade,
	caret = false,
}: ChatMessageContentProps) {
	const { links, linkOnly, displayContent } = useMemo(
		() => separateLinkCards ?? parseChatLinks(content, variant),
		[content, variant, separateLinkCards],
	);
	const rehypePlugins = useMemo(
		() => [
			rehypeChatEmoji(emote),
			rehypeChatInlineImage(),
			rehypeChatMention(mentions, viewerID),
			...(fade?.length ? [rehypeChatFade(fade)] : []),
			...(caret ? [rehypeChatCaret] : []),
		],
		[emote, mentions, viewerID, fade, caret],
	);
	const components = useMemo<Components>(() => {
		const base = variant === "bot" ? botMarkdownComponents : chatMarkdownComponents;
		if (!inlineMedia?.length && !onImage) return base;
		const mediaByID: Record<string, ChatMedia> = {};
		for (const media of inlineMedia ?? []) mediaByID[media.id] = media;
		return {
			...base,
			img: ({ src, alt, ...rest }) => {
				const props = rest as Record<string, unknown>;
				const imageID = props["data-image"];
				const media = typeof imageID === "string" ? mediaByID[imageID] : undefined;
				if (!media) {
					return chatImg({ src, alt, ...rest, onImage });
				}
				const emoji = media.emoji_size !== undefined;
				return (
					<InlineImage
						src={media.thumbnail || media.url}
						alt={media.alt || alt || "聊天图片"}
						className={
							emoji
								? cn(
										"inline-block object-contain align-text-bottom",
										tierSizeClass(
											media.emoji_size === "sticker" ? "sticker" : "small",
											"inline",
										),
									)
								: (props.className as string | undefined)
						}
						label={emoji && media.alt ? `查看表情 ${media.alt}` : "查看图片"}
						onOpen={onImage && ((trigger) => onImage(media, trigger))}
					/>
				);
			},
		};
	}, [inlineMedia, onImage, variant]);
	const hasTextBody = !linkOnly && displayContent !== "";
	if (separateLinkCards && !hasTextBody) {
		return null;
	}
	// min-w-0：本体是气泡（flex 容器）的子项，代码块的 min-content 撑不小，
	// 不解除自动最小尺寸就会把气泡顶宽，而不是让代码块自己横向滚动。
	return (
		<div className={cn("min-w-0", className)}>
			{hasTextBody && (
				<WritingContext value={caret ? displayContent : ""}>
					<ReactMarkdown
						remarkPlugins={variant === "bot" ? BOT_REMARK_PLUGINS : REMARK_PLUGINS}
						rehypePlugins={rehypePlugins}
						components={components}
					>
						{variant === "bot" ? normalizeChatMath(displayContent) : displayContent}
					</ReactMarkdown>
				</WritingContext>
			)}
			{!separateLinkCards && <ChatLinkCards links={links} inBubble={!linkOnly} />}
		</div>
	);
});
