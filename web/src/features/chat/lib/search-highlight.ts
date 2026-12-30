const NAME = "chat-search";

/**
 * 把命中的文字描出来，不改动消息的 DOM。
 *
 * @param term - 小写的关键字，空字符串时什么都不描
 * @returns 去掉描色的清理函数；浏览器不支持时什么也不做
 */
export function highlightMatches(term: string, messageIDs: readonly string[]) {
	if (!term || typeof Highlight === "undefined" || !CSS.highlights) return;
	const ranges: Range[] = [];
	for (const id of messageIDs) {
		const body = document.querySelector(
			`[data-testid="chat-message-${CSS.escape(id)}"] [data-chat-message-body]`,
		);
		if (!body) continue;
		const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
		for (let node = texts.nextNode(); node; node = texts.nextNode()) {
			const text = node.textContent?.toLocaleLowerCase() ?? "";
			for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) {
				const range = new Range();
				range.setStart(node, at);
				range.setEnd(node, at + term.length);
				ranges.push(range);
			}
		}
	}
	CSS.highlights.set(NAME, new Highlight(...ranges));
	return () => {
		CSS.highlights.delete(NAME);
	};
}
