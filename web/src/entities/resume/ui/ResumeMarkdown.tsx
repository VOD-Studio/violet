import type { ReactNode } from "react";
import { isSafeResumeHref } from "../model/helpers";

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

function renderInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
	const parts = line.split(INLINE_TOKEN_RE);
	return parts.map((part, idx) => {
		const key = `${keyPrefix}-${idx}`;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
			return (
				<strong key={key} className="font-semibold text-neutral-900">
					{part.slice(2, -2)}
				</strong>
			);
		}
		if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
			return (
				<em key={key} className="italic">
					{part.slice(1, -1)}
				</em>
			);
		}
		if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
			return (
				<code
					key={key}
					className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.88em] text-neutral-800"
				>
					{part.slice(1, -1)}
				</code>
			);
		}
		const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
		if (linkMatch) {
			const [, label, href] = linkMatch;
			if (isSafeResumeHref(href)) {
				return (
					<a
						key={key}
						href={href}
						target="_blank"
						rel="noopener noreferrer"
						className="underline decoration-neutral-400 underline-offset-2 hover:text-neutral-950"
					>
						{label}
					</a>
				);
			}
			return label;
		}
		return part;
	});
}

/**
 * 简历安全 Markdown 子集渲染器（纯 React 节点树，无 innerHTML）。
 *
 * 仅支持段落、无序/有序列表、粗体、斜体、行内代码与安全链接（http/https/mailto）。
 */
export function ResumeMarkdown({ content, className }: { content: string; className?: string }) {
	const raw = content.trim();
	if (!raw) {
		return null;
	}

	const lines = raw.split(/\r?\n/);
	const blocks: ReactNode[] = [];
	let listBuffer: { ordered: boolean; items: string[] } | null = null;
	let paraBuffer: string[] = [];

	const flushParagraph = (index: number) => {
		if (paraBuffer.length === 0) return;
		const text = paraBuffer.join(" ").trim();
		if (text) {
			blocks.push(
				<p key={`p-${index}`} className="leading-relaxed">
					{renderInlineMarkdown(text, `p-${index}`)}
				</p>,
			);
		}
		paraBuffer = [];
	};

	const flushList = (index: number) => {
		if (!listBuffer || listBuffer.items.length === 0) return;
		const ListTag = listBuffer.ordered ? "ol" : "ul";
		blocks.push(
			<ListTag
				key={`list-${index}`}
				className={
					listBuffer.ordered
						? "list-decimal space-y-1 pl-4 leading-relaxed"
						: "list-disc space-y-1 pl-4 leading-relaxed"
				}
			>
				{listBuffer.items.map((item, itemIdx) => (
					<li key={`li-${index}-${itemIdx}`}>
						{renderInlineMarkdown(item, `li-${index}-${itemIdx}`)}
					</li>
				))}
			</ListTag>,
		);
		listBuffer = null;
	};

	lines.forEach((rawLine, idx) => {
		const line = rawLine.trim();
		if (!line) {
			flushParagraph(idx);
			flushList(idx);
			return;
		}
		const ulMatch = line.match(/^[-*+]\s+(.+)$/);
		if (ulMatch) {
			flushParagraph(idx);
			if (!listBuffer || listBuffer.ordered) {
				flushList(idx);
				listBuffer = { ordered: false, items: [] };
			}
			listBuffer.items.push(ulMatch[1]);
			return;
		}
		const olMatch = line.match(/^\d+\.\s+(.+)$/);
		if (olMatch) {
			flushParagraph(idx);
			if (!listBuffer?.ordered) {
				flushList(idx);
				listBuffer = { ordered: true, items: [] };
			}
			listBuffer.items.push(olMatch[1]);
			return;
		}
		flushList(idx);
		paraBuffer.push(line);
	});
	flushParagraph(lines.length);
	flushList(lines.length);

	return <div className={className ? `space-y-1.5 ${className}` : "space-y-1.5"}>{blocks}</div>;
}
