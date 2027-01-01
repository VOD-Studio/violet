import type { JournalCommit } from "@entities/note/model/journal";

const CONVENTIONAL = /^([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/i;

function splitCommit(title: string): { kind: string; subject: string } {
	const match = CONVENTIONAL.exec(title.trim());
	return match
		? { kind: match[1].toLowerCase(), subject: match[2] }
		: { kind: "", subject: title.trim() };
}

/** 一条提交：左列 feat/fix 等类型，右侧链接到提交页。 */
export function CommitRow({ commit }: { commit: JournalCommit }) {
	const { kind, subject } = splitCommit(commit.title);
	return (
		<li className="flex items-baseline gap-2.5 py-1 text-[0.84375rem] leading-relaxed">
			<span className="w-14 flex-none truncate font-mono text-xs text-muted-foreground">
				{kind}
			</span>
			<a
				href={commit.url}
				target="_blank"
				rel="noreferrer"
				className="min-w-0 wrap-anywhere underline-offset-4 hover:underline"
			>
				{subject}
			</a>
		</li>
	);
}
