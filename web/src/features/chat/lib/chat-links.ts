import { normalizeLinkUrl } from "@shared/lib/linkify";
import type { Link, Paragraph, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { remarkChatInline, remarkTrimChatAutolinks } from "./chat-markdown";

/** 聊天链接保留原始跳转地址，key 只用于卡片去重与查询缓存。 */
export type ChatLink =
	| { kind: "github"; href: string; key: string; repo: string }
	| { kind: "tweet"; href: string; key: string; sourceID: string }
	| { kind: "music"; href: string; key: string; trackID: string }
	| { kind: "bilibili"; href: string; key: string; ref: string; page?: number; start?: number }
	| { kind: "zhihu"; href: string; key: string; label: string; id: string }
	| { kind: "confirmation"; href: string; key: string; id: string }
	| { kind: "mofubot-action"; href: string; key: string; id: string }
	| { kind: "mofubot-app"; href: string; key: string; path: string }
	| { kind: "web"; href: string; key: string };

const chatParser = unified().use(remarkParse).use(remarkChatInline).use(remarkTrimChatAutolinks);
const botParser = unified().use(remarkParse).use(remarkGfm).use(remarkTrimChatAutolinks);
const tweetHosts: Record<string, true> = {
	"x.com": true,
	"www.x.com": true,
	"mobile.x.com": true,
	"twitter.com": true,
	"www.twitter.com": true,
	"mobile.twitter.com": true,
};
const tweetPath =
	/^\/(?:[A-Za-z0-9_]{1,15}\/status|i\/status|i\/web\/status)\/([1-9][0-9]{0,19})(?:\/(?:photo|video)\/[1-9][0-9]*)?\/?$/;
const repoPath = /^\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/?$/;
const musicHosts: Record<string, true> = {
	"music.163.com": true,
	"www.music.163.com": true,
	"m.music.163.com": true,
	"y.music.163.com": true,
};
const neteaseSongIDPattern = /^[1-9][0-9]{0,19}$/;

function extractSongIDFromRoute(pathname: string, search: string): string | null {
	const pathMatch = /^\/(?:m\/)?song\/([1-9][0-9]{0,19})\/?$/i.exec(pathname);
	if (pathMatch) return pathMatch[1];
	if (/^\/(?:m\/)?song\/?$/i.test(pathname)) {
		const id = new URLSearchParams(search).get("id")?.trim() ?? "";
		if (neteaseSongIDPattern.test(id)) return id;
	}
	return null;
}

/** 从网易云单曲链接提取歌曲 ID；支持常规路径与 `#/song?id=` 哈希路由。 */
export function extractNeteaseSongID(raw: string): string | null {
	const trimmed = raw.trim();
	if (!/^https?:\/\//i.test(trimmed)) return null;
	if (!normalizeLinkUrl(trimmed)) return null;
	let parsed: URL;
	try {
		parsed = new URL(trimmed);
	} catch {
		return null;
	}
	if (parsed.port || !musicHosts[parsed.hostname.toLowerCase()]) return null;

	const direct = extractSongIDFromRoute(parsed.pathname, parsed.search);
	if (direct) return direct;

	if (parsed.hash.startsWith("#/")) {
		const hashRoute = parsed.hash.slice(1);
		const queryIndex = hashRoute.indexOf("?");
		const hashPath = queryIndex >= 0 ? hashRoute.slice(0, queryIndex) : hashRoute;
		const hashSearch = queryIndex >= 0 ? hashRoute.slice(queryIndex) : "";
		return extractSongIDFromRoute(hashPath, hashSearch);
	}
	return null;
}

function playbackPosition(value: string | null) {
	if (!value || !/^\d+$/.test(value)) return undefined;
	const n = Number(value);
	return n > 0 && n <= 2_147_483_647 ? n : undefined;
}

function bilibiliLink(url: URL, href: string): ChatLink | null {
	let ref: string | undefined;
	if (url.hostname === "b23.tv") {
		const code = /^\/([a-zA-Z0-9_-]{1,64})\/?$/.exec(url.pathname)?.[1];
		if (code) ref = `b23.tv/${code}`;
	} else if (/^(?:www\.|m\.)?bilibili\.com$/.test(url.hostname)) {
		ref = /^\/video\/(BV[a-zA-Z0-9]{10}|av[1-9]\d{0,18})\/?$/.exec(url.pathname)?.[1];
	}
	if (!ref) return null;
	const page = playbackPosition(url.searchParams.get("p"));
	const start = playbackPosition(url.searchParams.get("t"));
	// 同一视频的分 P 和定位分享不能合并；短链接本身也可能携带默认分 P。
	const key = `bilibili:${ref}:${page ?? ""}:${start ?? ""}`;
	return { kind: "bilibili", href, key, ref, page, start };
}

function zhihuLink(url: URL, href: string): ChatLink | null {
	if (url.hostname === "zhuanlan.zhihu.com") {
		const id = /^\/p\/([1-9]\d*)\/?$/.exec(url.pathname)?.[1];
		if (!id) return null;
		return {
			kind: "zhihu",
			href,
			key: `https://zhuanlan.zhihu.com/p/${id}`,
			label: "知乎专栏",
			id,
		};
	}
	if (url.hostname !== "www.zhihu.com" && url.hostname !== "zhihu.com") return null;
	const match = /^\/question\/([1-9]\d*)(?:\/answer\/([1-9]\d*))?\/?$/.exec(url.pathname);
	if (!match) return null;
	const [, question, answer] = match;
	return {
		kind: "zhihu",
		href,
		key: `https://www.zhihu.com/question/${question}${answer ? `/answer/${answer}` : ""}`,
		label: answer ? "知乎回答" : "知乎问题",
		id: answer ?? question,
	};
}

/** 仅识别 HTTP(S) 链接，保留原始跳转目标，按平台内容和播放位置去重。 */
export function classifyChatLink(href: string): ChatLink | null {
	if (!/^https?:\/\//i.test(href)) return null;
	const normalized = normalizeLinkUrl(href);
	if (!normalized) return null;
	const url = new URL(normalized);
	// 只认本站的确认链接，其他站点的确认要到那里去做。
	const confirmation = /^\/chat\/confirm\/([0-9a-f]{32})$/.exec(url.pathname)?.[1];
	if (confirmation && typeof window !== "undefined" && url.origin === window.location.origin) {
		return {
			kind: "confirmation",
			href,
			key: `confirmation:${confirmation}`,
			id: confirmation,
		};
	}
	// 只认本站的私聊交互卡片链接，仅发起者本人可查看提交。
	const action = /^\/chat\/action\/([0-9a-f]{32})$/.exec(url.pathname)?.[1];
	if (action && typeof window !== "undefined" && url.origin === window.location.origin) {
		return {
			kind: "mofubot-action",
			href,
			key: `mofubot-action:${action}`,
			id: action,
		};
	}
	// 只认本站首页的 MofuBot 应用链接（至少包含 /插件/界面 两段路径），normalizeLinkUrl 会去掉锚点，因此从原链接读取 hash。
	if (
		typeof window !== "undefined" &&
		url.origin === window.location.origin &&
		url.pathname === "/"
	) {
		try {
			const rawHash = new URL(href).hash;
			const appPath = new URLSearchParams(rawHash.slice(1)).get("mofubot-app")?.trim();
			if (appPath && !appPath.startsWith("//") && /^\/[^/?#]+\/[^/?#]+/.test(appPath)) {
				return {
					kind: "mofubot-app",
					href,
					key: `mofubot-app:${appPath}`,
					path: appPath,
				};
			}
		} catch {
			// 忽略无法解析的原链接
		}
	}
	if (!url.port) {
		const platform = bilibiliLink(url, href) ?? zhihuLink(url, href);
		if (platform) return platform;
	}
	if (!url.port && tweetHosts[url.hostname]) {
		const match = tweetPath.exec(url.pathname);
		if (match)
			return {
				kind: "tweet",
				href,
				sourceID: match[1],
				key: `https://x.com/i/status/${match[1]}`,
			};
	}
	if (!url.port && (url.hostname === "github.com" || url.hostname === "www.github.com")) {
		const match = repoPath.exec(url.pathname);
		if (match && match[2] !== "." && match[2] !== "..") {
			const repo = `${match[1]}/${match[2]}`;
			return { kind: "github", href, repo, key: `https://github.com/${repo.toLowerCase()}` };
		}
	}
	const trackID = extractNeteaseSongID(href);
	if (trackID) {
		return {
			kind: "music",
			href,
			trackID,
			key: `https://music.163.com/song?id=${trackID}`,
		};
	}
	return { kind: "web", href, key: normalized };
}

function isBareChatLink(node: Link): boolean {
	return (
		classifyChatLink(node.url) !== null &&
		node.children.length === 1 &&
		node.children[0].type === "text" &&
		node.children[0].value === node.url
	);
}

interface OffsetRange {
	start: number;
	end: number;
}

/**
 * 仅剥离独占一行的顶层裸 URL（及其产生的空行）；
 * 嵌在句子中间的裸 URL 保留在正文里可点击，同时下方继续展示链接卡片，避免破坏自然语序。
 */
function stripBareLinkRanges(content: string, ranges: readonly OffsetRange[]): string {
	if (ranges.length === 0) return content;
	const sorted = [...ranges].sort((a, b) => a.start - b.start);
	const lines = content.split("\n");
	const lineStarts: number[] = [];
	let pos = 0;
	for (const line of lines) {
		lineStarts.push(pos);
		pos += line.length + 1;
	}

	const outputLines: string[] = [];
	let rangeIndex = 0;
	for (let i = 0; i < lines.length; i++) {
		const rawLine = lines[i];
		const lineStart = lineStarts[i];
		const lineEnd = lineStart + rawLine.length;
		const hadNonSpace = rawLine.trim() !== "";

		let rebuilt = "";
		let cursor = lineStart;
		let touched = false;
		while (rangeIndex < sorted.length && sorted[rangeIndex].end <= lineStart) {
			rangeIndex++;
		}
		let idx = rangeIndex;
		while (idx < sorted.length && sorted[idx].start < lineEnd) {
			const overlapStart = Math.max(sorted[idx].start, lineStart);
			const overlapEnd = Math.min(sorted[idx].end, lineEnd);
			if (overlapStart > cursor) {
				rebuilt += content.slice(cursor, overlapStart);
			}
			cursor = Math.max(cursor, overlapEnd);
			touched = true;
			idx++;
		}
		if (cursor < lineEnd) {
			rebuilt += content.slice(cursor, lineEnd);
		}
		if (!touched) {
			outputLines.push(rawLine);
			continue;
		}
		// 只有整行完全由裸 URL 组成时才剥离该行；句中带文字的行完整保留原句
		if (hadNonSpace && rebuilt.trim() === "") {
			continue;
		}
		outputLines.push(rawLine);
	}

	// 去掉首尾因剥离整行 URL 暴露出的孤立空行，正文中间原有空行保持不变
	let first = 0;
	while (first < outputLines.length && outputLines[first].trim() === "") first++;
	let last = outputLines.length - 1;
	while (last >= first && outputLines[last].trim() === "") last--;
	return outputLines.slice(first, last + 1).join("\n");
}

function collectTopLevelBareLinkRanges(root: Root): OffsetRange[] {
	const ranges: OffsetRange[] = [];
	for (const block of root.children) {
		if (block.type !== "paragraph") continue;
		for (const child of (block as Paragraph).children) {
			if (child.type !== "link" || !isBareChatLink(child)) continue;
			const start = child.position?.start.offset;
			const end = child.position?.end.offset;
			if (typeof start === "number" && typeof end === "number" && end > start) {
				ranges.push({ start, end });
			}
		}
	}
	return ranges;
}

const EMPTY_CHAT_LINKS: ChatLink[] = [];
const HAS_HTTP_URL = /https?:\/\//i;

/**
 * 按 Markdown 语义提取预览，代码、图片和未引用的定义不参与解析。
 *
 * @returns 去重后的卡片、正文是否仅由裸 URL 构成，以及剥离已转卡片裸 URL 后的展示正文。
 */
export function parseChatLinks(
	content: string,
	variant: "chat" | "bot" = "chat",
): { links: ChatLink[]; linkOnly: boolean; displayContent: string } {
	// classifyChatLink 仅识别 http(s):// 链接，无协议前缀的纯文本直接跳过 Markdown AST 解析。
	if (!content || !HAS_HTTP_URL.test(content)) {
		return { links: EMPTY_CHAT_LINKS, linkOnly: false, displayContent: content };
	}
	const parser = variant === "bot" ? botParser : chatParser;
	const root = parser.runSync(parser.parse(content)) as Root;
	const definitions = new Map<string, string>();
	visit(root, "definition", (node) => {
		definitions.set(node.identifier.toLowerCase(), node.url);
	});
	const links = new Map<string, ChatLink>();
	visit(root, (node) => {
		const href =
			node.type === "link"
				? node.url
				: node.type === "linkReference"
					? definitions.get(node.identifier.toLowerCase())
					: undefined;
		if (!href) return;
		const link = classifyChatLink(href);
		if (link && !links.has(link.key)) links.set(link.key, link);
	});
	const linkOnly =
		links.size > 0 &&
		root.children.every(
			(node) =>
				node.type === "definition" ||
				(node.type === "paragraph" &&
					node.children.every(
						(child) =>
							child.type === "break" ||
							(child.type === "text" && child.value.trim() === "") ||
							(child.type === "link" && isBareChatLink(child)),
					)),
		);
	const displayContent = linkOnly
		? ""
		: links.size > 0
			? stripBareLinkRanges(content, collectTopLevelBareLinkRanges(root))
			: content;
	return { links: [...links.values()], linkOnly, displayContent };
}
