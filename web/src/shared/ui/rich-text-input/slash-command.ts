/** 输入框能提示的一个 `/` 命令；命令仍以普通文本提交，由接收方执行。 */
export interface SlashCommandCandidate {
	id: string;
	/** 不含开头的斜杠 */
	name: string;
	/** 同样能用的其他写法，参与筛选 */
	aliases?: readonly string[];
	description?: string;
	/** 谁提供的，显示在行尾 */
	source: string;
	/** 执行它的成员；正文开头提及了它时，只提示它的命令 */
	owner: SlashCommandOwner;
	/** 要同时提及 `owner` 才会执行，选中后自动补上 */
	requiresMention?: boolean;
	/** 只有管理员能用 */
	admin?: boolean;
}

/** 执行命令的成员，字段与提及节点一致。 */
export interface SlashCommandOwner {
	id: string;
	username: string;
	displayName: string;
}

/** 光标前正在输入的命令。 */
export interface SlashCommandQuery {
	/** `/` 后到光标之间的输入，可能为空串 */
	text: string;
	/** 命令前面已经提及的用户 ID */
	mention?: string;
}

/** 命令名称的长度上限，超过后不再当作命令。 */
const QUERY_LIMIT = 32;
const TRIGGER_PATTERN = new RegExp(`^\\s*/([^\\s/]{0,${QUERY_LIMIT}})$`);

/** 选项的 DOM id，输入框的 `aria-activedescendant` 指向它。 */
export const slashCommandOptionId = (listboxId: string, commandId: string) =>
	`${listboxId}-${commandId}`;

/**
 * 解析光标处的命令。命令必须在正文开头，前面只允许有一个提及和空白，路径与网址里的 `/` 不会触发。
 */
export function activeSlashCommand(root: HTMLElement): SlashCommandQuery | null {
	const selection = window.getSelection();
	if (!selection?.isCollapsed || selection.rangeCount === 0) return null;
	const { startContainer, startOffset } = selection.getRangeAt(0);
	if (!(startContainer instanceof Text) || startContainer.parentNode !== root) return null;
	const match = TRIGGER_PATTERN.exec(startContainer.data.slice(0, startOffset));
	if (!match) return null;
	let mention: string | undefined;
	for (let node = startContainer.previousSibling; node; node = node.previousSibling) {
		if (node instanceof Text) {
			if (node.data.trim()) return null;
		} else if (node instanceof HTMLElement && node.dataset.mention && !mention) {
			mention = node.dataset.mention;
		} else {
			return null;
		}
	}
	return { text: match[1], mention };
}

/**
 * 按输入筛选命令，提及了提供方时只留它的，提及了别人时去掉还要另外提及的。
 *
 * 名称或别名以它开头的排在前面，其余包含它的随后，同组保持传入顺序。
 */
export function filterSlashCommands(
	candidates: readonly SlashCommandCandidate[],
	query: SlashCommandQuery,
): SlashCommandCandidate[] {
	const addressed = candidates.filter((item) => item.owner.id === query.mention);
	const pool =
		addressed.length > 0
			? addressed
			: candidates.filter((item) => !query.mention || !item.requiresMention);
	const needle = query.text.toLowerCase();
	const names = (item: SlashCommandCandidate) =>
		[item.name, ...(item.aliases ?? [])].map((name) => name.toLowerCase());
	const leading = pool.filter((item) => names(item).some((name) => name.startsWith(needle)));
	const rest = pool.filter(
		(item) => !leading.includes(item) && names(item).some((name) => name.includes(needle)),
	);
	return [...leading, ...rest];
}

/** 已经写全、可以直接发送：名称或别名完全一致，需要的提及也在。 */
export function isCompleteSlashCommand(
	candidate: SlashCommandCandidate,
	query: SlashCommandQuery,
): boolean {
	const text = query.text.toLowerCase();
	return (
		[candidate.name, ...(candidate.aliases ?? [])].some(
			(name) => name.toLowerCase() === text,
		) &&
		(!candidate.requiresMention || query.mention === candidate.owner.id)
	);
}
