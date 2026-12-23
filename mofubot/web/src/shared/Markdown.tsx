import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import { type Block, type Inline, parse } from "./markdown.ts";

type OnLink = ((event: MouseEvent, href: string) => void) | undefined;

function inline(nodes: Inline[], onLink: OnLink): ComponentChildren {
	return nodes.map((node, i) => {
		switch (node.type) {
			case "text":
				return node.text;
			case "code":
				return <code key={i}>{node.text}</code>;
			case "break":
				return <br key={i} />;
			case "link":
				return (
					<a key={i} href={node.href} rel="noopener noreferrer nofollow" onClick={(event) => onLink?.(event, node.href)}>
						{inline(node.children, onLink)}
					</a>
				);
			case "strong":
				return <strong key={i}>{inline(node.children, onLink)}</strong>;
			case "em":
				return <em key={i}>{inline(node.children, onLink)}</em>;
			case "del":
				return <del key={i}>{inline(node.children, onLink)}</del>;
		}
	});
}

function blocks(nodes: Block[], onLink: OnLink): ComponentChildren {
	return nodes.map((node, i) => {
		switch (node.type) {
			case "paragraph":
				return <p key={i}>{inline(node.children, onLink)}</p>;
			case "heading": {
				// 窗口自身的标题是 h2，回答里的标题从 h3 开始。
				const Tag = `h${Math.min(node.level + 2, 6)}` as "h3";
				return (
					<Tag key={i} class="heading">
						{inline(node.children, onLink)}
					</Tag>
				);
			}
			case "code":
				return (
					<pre key={i} tabIndex={0}>
						<code>{node.text}</code>
					</pre>
				);
			case "quote":
				return <blockquote key={i}>{blocks(node.children, onLink)}</blockquote>;
			case "rule":
				return <hr key={i} />;
			case "table":
				return (
					<div key={i} class="table">
						<table>
							<thead>
								<tr>
									{node.head.map((cell, n) => (
										<th key={n}>{inline(cell, onLink)}</th>
									))}
								</tr>
							</thead>
							<tbody>
								{node.rows.map((row, n) => (
									<tr key={n}>
										{row.map((cell, m) => (
											<td key={m}>{inline(cell, onLink)}</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				);
			case "list": {
				const items = node.items.map((item, n) => {
					// 只有一段文字的条目不套段落，行距才紧凑。
					const [first, ...rest] = item;
					return (
						<li key={n}>
							{first?.type === "paragraph" ? inline(first.children, onLink) : blocks(first ? [first] : [], onLink)}
							{blocks(rest, onLink)}
						</li>
					);
				});
				return node.ordered ? (
					<ol key={i} start={node.start}>
						{items}
					</ol>
				) : (
					<ul key={i}>{items}</ul>
				);
			}
		}
	});
}

export function Markdown({ text, onLink }: { text: string; onLink?: OnLink }) {
	const tree = useMemo(() => parse(text), [text]);
	return <div class="markdown">{blocks(tree, onLink)}</div>;
}
