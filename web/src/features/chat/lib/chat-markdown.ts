/// <reference types="remark-parse" />

/**
 * 聊天消息 Markdown 渲染管线的自定义 remark/rehype 插件。
 *
 * remarkChatInline 只挂载 GFM 的删除线 + 自动链接两个子扩展，不引入 remark-gfm
 * 整包（表格/任务列表/脚注/HTML 标签过滤）——聊天气泡宽度不适合渲染表格/任务
 * 列表，产品决策已明确排除；不挂载对应扩展即可让这两种语法保持字面文本，
 * 无需再在渲染层做额外的组件覆盖去抑制它们。
 *
 * rehypeChatEmoji 在 markdown 渲染出的 hast 树上做表情替换：[name] 占位符可能
 * 嵌在粗体/斜体标记内部，必须在解析后的树上按文本节点处理，不能像
 * EmojiText 那样对原始字符串做正则替换（会被 Markdown 解析打断）。
 *
 * rehypeChatMention 同理在 hast 上把 `@(username:id)` 占位符换成 data-mention 节点，
 * 渲染成什么由 ChatMessageContent 的 span 覆盖决定（提及要跳用户主页，插件里造不出路由链接）。
 */
import type { CommentEmoteRef } from "@entities/comment/model/types";
import { MENTION_ALL, mentionTokenPattern } from "@shared/lib/mention-token";
import { isImageURL } from "@shared/lib/url";
import { emojiMotionSrc, emojiSizeClass, emojiStillSrc } from "@shared/ui/emoji-text";
import type { Element, ElementContent, Root as HastRoot, Text as HastText } from "hast";
import type {
	Link as MdastLink,
	Root as MdastRoot,
	Text as MdastText,
	PhrasingContent,
} from "mdast";
import type { Extension as FromMarkdownExtension } from "mdast-util-from-markdown";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import type {
	Code,
	Construct,
	Extension as MicromarkExtension,
	State,
	Tokenizer,
} from "micromark-util-types";
import type { Processor } from "unified";
import { visit } from "unist-util-visit";
import type { ChatUser } from "../model/types";

declare module "micromark-util-types" {
	interface TokenTypeMap {
		chatInlineImage: "chatInlineImage";
		chatInlineImageMarker: "chatInlineImageMarker";
		chatInlineImageId: "chatInlineImageId";
	}
}

const INLINE_IMAGE_PREFIX = "![img:";
const CHAR_BANG = 33;
const CHAR_RBRACKET = 93;
const CHAR_LPAREN = 40;
const INLINE_IMAGE_CLASS = [
	"inline-block",
	"size-16",
	"rounded-lg",
	"object-cover",
	"align-text-bottom",
];

/**
 * 在 micromark 词法阶段优先识别 `![img:<id>]`，避免联邦媒体 ID（含 `@domain` 或 `_`）
 * 先被 gfmAutolinkLiteral 拆成 mailto 链接或被下划线强调打碎。
 */
const tokenizeChatInlineImage: Tokenizer = (effects, ok, nok) => {
	let prefixIndex = 0;
	let idLength = 0;

	const start: State = (code: Code) => {
		if (code !== CHAR_BANG) return nok(code);
		effects.enter("chatInlineImage");
		effects.enter("chatInlineImageMarker");
		effects.consume(code);
		prefixIndex = 1;
		return matchPrefix;
	};

	const matchPrefix: State = (code: Code) => {
		if (code !== INLINE_IMAGE_PREFIX.charCodeAt(prefixIndex)) return nok(code);
		effects.consume(code);
		prefixIndex++;
		if (prefixIndex === INLINE_IMAGE_PREFIX.length) {
			effects.exit("chatInlineImageMarker");
			effects.enter("chatInlineImageId");
			return matchId;
		}
		return matchPrefix;
	};

	const matchId: State = (code: Code) => {
		if (code === null || code <= 32) return nok(code);
		if (code === CHAR_RBRACKET) {
			if (idLength === 0) return nok(code);
			effects.exit("chatInlineImageId");
			effects.enter("chatInlineImageMarker");
			effects.consume(code);
			effects.exit("chatInlineImageMarker");
			return afterClose;
		}
		idLength++;
		effects.consume(code);
		return matchId;
	};

	const afterClose: State = (code: Code) => {
		// 紧跟 `(` 说明是普通 Markdown 图片语法 `![img:foo](url)`，交回原生解析走外链降级。
		if (code === CHAR_LPAREN) return nok(code);
		effects.exit("chatInlineImage");
		return ok(code);
	};

	return start;
};

const chatInlineImageConstruct: Construct = {
	name: "chatInlineImage",
	tokenize: tokenizeChatInlineImage,
};

function chatInlineImageSyntax(): MicromarkExtension {
	return {
		text: { [CHAR_BANG]: chatInlineImageConstruct },
	};
}

function chatInlineImageFromMarkdown(): FromMarkdownExtension {
	return {
		enter: {
			chatInlineImage(token) {
				this.enter(
					{
						type: "chatInlineImage",
						data: { hName: "img", hProperties: {} },
					} as unknown as PhrasingContent,
					token,
				);
			},
		},
		exit: {
			chatInlineImageId(token) {
				const id = this.sliceSerialize(token);
				const node = this.stack[this.stack.length - 1] as {
					data?: { hProperties?: Record<string, unknown> };
				};
				if (node?.data) {
					node.data.hProperties = {
						alt: "聊天图片",
						"data-image": id,
						className: INLINE_IMAGE_CLASS,
						loading: "lazy",
					};
				}
			},
			chatInlineImage(token) {
				this.exit(token);
			},
		},
	};
}

export function remarkChatInline(this: unknown): void {
	const self = this as Processor<MdastRoot>;
	const data = self.data();
	data.micromarkExtensions ??= [];
	data.fromMarkdownExtensions ??= [];
	const micromarkExtensions = data.micromarkExtensions;
	const fromMarkdownExtensions = data.fromMarkdownExtensions;
	micromarkExtensions.push(chatInlineImageSyntax(), gfmStrikethrough(), gfmAutolinkLiteral());
	fromMarkdownExtensions.push(
		chatInlineImageFromMarkdown(),
		gfmStrikethroughFromMarkdown(),
		gfmAutolinkLiteralFromMarkdown(),
	);
}

const HTTP_URL_START = /https?:\/\//gi;
const CJK_OR_FULLWIDTH_PUNCT = /[\u3000-\u303F\uFF00-\uFFEF\u2014-\u206F]/;
const AUTOLINK_STOP_ASCII = /[\s<>"'`\\]/;
const TRAILING_ASCII_PUNCT = /[.,;:!?~]+$/;

/** 在一段文本的 `start`（指向 http(s)://）处寻找干净的自动链接边界。 */
function findAutolinkEnd(text: string, start: number): number {
	const schemeEnd = text.indexOf("://", start);
	if (schemeEnd < 0) return start;
	let pos = schemeEnd + 3;
	let inHost = true;
	let parenDepth = 0;
	let bracketDepth = 0;
	let braceDepth = 0;

	while (pos < text.length) {
		const ch = text[pos];
		const code = ch.charCodeAt(0);
		if (AUTOLINK_STOP_ASCII.test(ch) || CJK_OR_FULLWIDTH_PUNCT.test(ch)) {
			break;
		}
		if (inHost) {
			if (ch === "/" || ch === "?" || ch === "#") {
				inHost = false;
			} else if (code > 0x7e) {
				// 裸域名的主机段不允许直接拼接中文正文，如 `https://example.com的主页`
				break;
			}
		}
		if (ch === "(") {
			parenDepth++;
		} else if (ch === ")") {
			if (parenDepth === 0) break;
			parenDepth--;
		} else if (ch === "[") {
			bracketDepth++;
		} else if (ch === "]") {
			if (bracketDepth === 0) break;
			bracketDepth--;
		} else if (ch === "{") {
			braceDepth++;
		} else if (ch === "}") {
			if (braceDepth === 0) break;
			braceDepth--;
		}
		pos++;
	}

	let end = pos;
	const candidate = text.slice(start, end);
	const trimmed = candidate.replace(TRAILING_ASCII_PUNCT, "");
	end = start + trimmed.length;
	return end > schemeEnd + 3 ? end : start;
}

function slicedPosition(baseStart: number | undefined, relStart: number, relEnd: number) {
	if (typeof baseStart !== "number") return undefined;
	return {
		start: { line: 1, column: 1, offset: baseStart + relStart },
		end: { line: 1, column: 1, offset: baseStart + relEnd },
	};
}

/**
 * 修正 gfmAutolinkLiteral 吞掉中文标点、全角括号或未配对右括号的问题
 * （例如 `［ArkClash](https://...)、［kizuna](https://...)`），并把被吞入同一段里的后续 URL 重新拆成独立链接节点。
 */
export function remarkTrimChatAutolinks() {
	return (tree: MdastRoot) => {
		visit(tree, "link", (node, index, parent) => {
			if (index === undefined || !parent) return;
			if (
				node.children.length !== 1 ||
				node.children[0].type !== "text" ||
				node.children[0].value !== node.url ||
				!/^https?:\/\//i.test(node.url)
			) {
				return;
			}
			const raw = node.url;
			const firstEnd = findAutolinkEnd(raw, 0);
			if (firstEnd === raw.length) return;

			const baseOffset = node.position?.start.offset;
			const replacement: PhrasingContent[] = [];
			const pushText = (relStart: number, relEnd: number) => {
				if (relEnd <= relStart) return;
				const textNode: MdastText = {
					type: "text",
					value: raw.slice(relStart, relEnd),
					position: slicedPosition(baseOffset, relStart, relEnd),
				};
				replacement.push(textNode);
			};
			const pushLink = (relStart: number, relEnd: number) => {
				const href = raw.slice(relStart, relEnd);
				const pos = slicedPosition(baseOffset, relStart, relEnd);
				const linkNode: MdastLink = {
					type: "link",
					url: href,
					title: null,
					position: pos,
					children: [{ type: "text", value: href, position: pos }],
				};
				replacement.push(linkNode);
			};

			let cursor = 0;
			if (firstEnd > 0) {
				pushLink(0, firstEnd);
				cursor = firstEnd;
			}

			HTTP_URL_START.lastIndex = cursor;
			for (
				let match = HTTP_URL_START.exec(raw);
				match !== null;
				match = HTTP_URL_START.exec(raw)
			) {
				const urlStart = match.index;
				if (urlStart < cursor) continue;
				const urlEnd = findAutolinkEnd(raw, urlStart);
				if (urlEnd <= urlStart) continue;
				pushText(cursor, urlStart);
				pushLink(urlStart, urlEnd);
				cursor = urlEnd;
				HTTP_URL_START.lastIndex = cursor;
			}
			pushText(cursor, raw.length);

			if (replacement.length > 0) {
				parent.children.splice(index, 1, ...replacement);
				return index + replacement.length;
			}
		});
	};
}
const EMOJI_TOKEN = /\[([^\]]+)\]/g;

/** 表情占位符替换插件工厂：未命中 emote 表或非图片 URL 的占位符原样保留为文本。 */
export function rehypeChatEmoji(emote: Record<string, CommentEmoteRef> | undefined) {
	return () => (tree: HastRoot) => {
		if (!emote) return;
		visit(tree, "text", (node, index, parent) => {
			if (index === undefined || !parent) return;
			const replacement = splitEmojiText(node.value, emote);
			if (replacement) parent.children.splice(index, 1, ...replacement);
		});
	};
}

function splitEmojiText(
	text: string,
	emote: Record<string, CommentEmoteRef>,
): ElementContent[] | null {
	EMOJI_TOKEN.lastIndex = 0;
	let lastIndex = 0;
	let matched = false;
	const nodes: ElementContent[] = [];
	for (let match = EMOJI_TOKEN.exec(text); match; match = EMOJI_TOKEN.exec(text)) {
		const [fullMatch] = match;
		const ref = emote[fullMatch];
		if (!ref) continue;
		matched = true;
		if (match.index > lastIndex) nodes.push(textNode(text.slice(lastIndex, match.index)));
		const src = emojiStillSrc(ref);
		nodes.push(
			src && isImageURL(src)
				? emojiImageNode(fullMatch, src, ref)
				: textNode(src || fullMatch),
		);
		lastIndex = match.index + fullMatch.length;
	}
	if (!matched) return null;
	if (lastIndex < text.length) nodes.push(textNode(text.slice(lastIndex)));
	return nodes;
}

function textNode(value: string): HastText {
	return { type: "text", value };
}

function emojiImageNode(alt: string, src: string, ref: CommentEmoteRef): Element {
	// 气泡里的表情一律是行内尺寸；只发表情的消息不走这里，见 resolveStandaloneChatMedia
	const className = [
		"inline-block",
		ref.combinable ? "align-bottom" : "align-text-bottom",
		...emojiSizeClass(ref, "inline").split(" "),
	];
	const motion = emojiMotionSrc(ref);
	return {
		type: "element",
		tagName: "img",
		properties: {
			src,
			alt,
			// 与 Markdown 图片语法 ![]() 的 img 区分：那类降级为链接不加载，见 img 组件覆盖
			"data-emoji": "true",
			...(motion ? { "data-emoji-motion": motion } : {}),
			...(ref.combinable ? { "data-emoji-combinable": "true" } : {}),
			...(ref.custom_emoji_id
				? {
						"data-custom-emoji-id": ref.custom_emoji_id,
						"data-relation": ref.relation ?? "none",
					}
				: {}),
			className,
			loading: "lazy",
		},
		children: [],
	};
}

const INLINE_IMAGE_TOKEN = /!\[img:([^\]]+)\]/g;

/**
 * 内联图片占位符替换插件：`![img:id]` 转为带 data-image 的 img 节点（不含 src）。
 * 真实 URL 由渲染端组件按 id 解析自家上传媒体填充——第三方 URL 仍走 img 组件
 * 降级为链接的隐私决策不受影响。
 */
export function rehypeChatInlineImage() {
	return () => (tree: HastRoot) => {
		visit(tree, "text", (node, index, parent) => {
			if (index === undefined || !parent) return;
			if (
				parent.type === "element" &&
				(parent.tagName === "code" || parent.tagName === "pre")
			) {
				return;
			}
			const replacement = splitInlineImageText(node.value);
			if (replacement) parent.children.splice(index, 1, ...replacement);
		});
	};
}

function splitInlineImageText(text: string): ElementContent[] | null {
	INLINE_IMAGE_TOKEN.lastIndex = 0;
	let lastIndex = 0;
	let matched = false;
	const nodes: ElementContent[] = [];
	for (let match = INLINE_IMAGE_TOKEN.exec(text); match; match = INLINE_IMAGE_TOKEN.exec(text)) {
		const [fullMatch, id] = match;
		if (!id) continue;
		matched = true;
		if (match.index > lastIndex) nodes.push(textNode(text.slice(lastIndex, match.index)));
		nodes.push(inlineImageNode(id));
		lastIndex = match.index + fullMatch.length;
	}
	if (!matched) return null;
	if (lastIndex < text.length) nodes.push(textNode(text.slice(lastIndex)));
	return nodes;
}

function inlineImageNode(id: string): Element {
	return {
		type: "element",
		tagName: "img",
		properties: {
			alt: "聊天图片",
			"data-image": id,
			// 与输入框内联图片节点同尺寸同形态（见 use-rich-text-input createImageElement）
			className: [
				"inline-block",
				"size-16",
				"rounded-lg",
				"object-cover",
				"align-text-bottom",
			],
			loading: "lazy",
		},
		children: [],
	};
}

const MENTION_TOKEN = mentionTokenPattern();

/**
 * 提及占位符替换插件工厂：`@(username:id)` 转为带 data-mention 的 span 节点。
 *
 * mentions 里查不到该 token（用户已注销）时退化成 `@username` 纯文本——占位符原样
 * 吐出来不可读，而 username 段本身就是可读的。
 */
export function rehypeChatMention(
	mentions: Record<string, ChatUser> | undefined,
	viewerID: string | undefined,
) {
	return () => (tree: HastRoot) => {
		visit(tree, "text", (node, index, parent) => {
			if (index === undefined || !parent) return;
			const replacement = splitMentionText(node.value, mentions, viewerID);
			if (replacement) parent.children.splice(index, 1, ...replacement);
		});
	};
}

function splitMentionText(
	text: string,
	mentions: Record<string, ChatUser> | undefined,
	viewerID: string | undefined,
): ElementContent[] | null {
	MENTION_TOKEN.lastIndex = 0;
	let lastIndex = 0;
	let matched = false;
	const nodes: ElementContent[] = [];
	for (let match = MENTION_TOKEN.exec(text); match; match = MENTION_TOKEN.exec(text)) {
		const [fullMatch, username, userID] = match;
		matched = true;
		if (match.index > lastIndex) nodes.push(textNode(text.slice(lastIndex, match.index)));
		if (userID === MENTION_ALL.id) {
			nodes.push(
				mentionNode(MENTION_ALL.id, MENTION_ALL.username, MENTION_ALL.displayName, false),
			);
			lastIndex = match.index + fullMatch.length;
			continue;
		}
		const user = mentions?.[fullMatch];
		nodes.push(
			mentionNode(
				user?.id ?? userID,
				user?.username ?? username,
				user?.display_name || username,
				!!viewerID && (user?.id ?? userID) === viewerID,
			),
		);
		lastIndex = match.index + fullMatch.length;
	}
	if (!matched) return null;
	if (lastIndex < text.length) nodes.push(textNode(text.slice(lastIndex)));
	return nodes;
}

function mentionNode(userID: string, username: string, label: string, self: boolean): Element {
	return {
		type: "element",
		tagName: "span",
		properties: {
			"data-mention": userID,
			"data-mention-username": username,
			...(self ? { "data-mention-self": "true" } : {}),
		},
		children: [textNode(`@${label}`)],
	};
}

/** 把一段文字按不透明度切开，`fade` 从最后一个字往前排。 */
function fadeText(value: string, fade: readonly number[]): ElementContent[] {
	const parts: { text: string; opacity: number }[] = [];
	let left = value.length;
	for (const char of [...value].reverse()) {
		// 差别很小的相邻字合在一起，少建节点
		const opacity = Math.round((fade[value.length - left] ?? 1) * 20) / 20;
		left -= char.length;
		const last = parts.at(-1);
		if (last?.opacity === opacity) last.text = char + last.text;
		else parts.push({ text: char, opacity });
	}
	return parts.reverse().map(({ text, opacity }) => {
		const node: HastText = { type: "text", value: text };
		return opacity === 1
			? node
			: {
					type: "element",
					tagName: "span",
					properties: { style: `opacity:${opacity}` },
					children: [node],
				};
	});
}

/**
 * 让末尾刚写出的字带上不透明度，要放在其他插件之后。
 *
 * @param fade - 从最后一个字往前的不透明度。按渲染后的文字数，Markdown 标记和表情会让它略有偏移，看不出来
 */
export function rehypeChatFade(fade: readonly number[]) {
	return () => (tree: HastRoot) => {
		let used = 0;
		const walk = (parent: HastRoot | Element) => {
			for (let i = parent.children.length - 1; i >= 0 && used < fade.length; i--) {
				const child = parent.children[i];
				// 代码块整段交给高亮，不再让渐变波跨过代码块反向扫到前面的正文
				if (child.type === "element" && child.tagName === "pre") {
					used = fade.length;
					return;
				}
				if (child.type === "element") walk(child);
				// 块之间的换行是渲染时补的，不算字，也不能包起来：列表和表格里放 span 不合法
				if (child.type !== "text" || child.value.trim() === "") continue;
				parent.children.splice(i, 1, ...fadeText(child.value, fade.slice(used)));
				used += child.value.length;
			}
		};
		walk(tree);
	};
}

/** 末尾可以接着写字的元素。 */
const WRITABLE = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "blockquote"]);

/** 在最后一个字后面放一个光标，代码块后面不放。 */
export function rehypeChatCaret() {
	return (tree: HastRoot) => {
		let host: Element | undefined;
		let parent: HastRoot | Element = tree;
		for (;;) {
			const elements: Element[] = parent.children.flatMap((child) =>
				child.type === "element" ? [child] : [],
			);
			const last = elements.at(-1);
			if (!last || last.tagName === "pre") break;
			if (WRITABLE.has(last.tagName)) host = last;
			else if (host) break;
			parent = last;
		}
		host?.children.push({
			type: "element",
			tagName: "span",
			properties: { className: ["chat-caret"], ariaHidden: "true" },
			children: [],
		});
	};
}
