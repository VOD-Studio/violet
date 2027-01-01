import { NOTE_TYPES, type PublicNote, type PublicNoteListQuery } from "./types";

/** 手记时间线的筛选类型：「进展」是仓库活动的汇总视图，不是作者可选的手记类型。 */
export const JOURNAL_TYPES = [...NOTE_TYPES, "progress"] as const;

export type JournalType = (typeof JOURNAL_TYPES)[number];

/** 进展日卡关联的公开项目。 */
export interface JournalProject {
	id: string;
	title: string;
	slug: string;
}

/** 默认分支上的一条提交，时间为提交者时间。 */
export interface JournalCommit {
	sha: string;
	title: string;
	url: string;
	occurred_at: string;
}

/** 一次公开发布，时间为实际发布时刻。 */
export interface JournalRelease {
	tag: string;
	title: string;
	url: string;
	occurred_at: string;
}

/** 某个项目在一个上海日历日内的仓库进展。 */
export interface JournalProgressDay {
	day: string;
	project: JournalProject;
	first_at: string;
	last_at: string;
	commit_count: number;
	release_count: number;
	/** 按提交标题的 feat、fix 前缀计数，包含没展示的提交。 */
	feature_count: number;
	fix_count: number;
	/** 上海时间一天 48 个半小时各有多少次提交。 */
	commit_slots: number[];
	summary: string;
	/** 时间线最多六条；日卡详情返回当天全部提交。 */
	commits: JournalCommit[];
	releases: JournalRelease[];
}

export type JournalProgressState =
	| "unconfigured"
	| "syncing"
	| "ready"
	| "stale"
	| "limited"
	| "failed";

/** 仓库进展的后台同步状态。 */
export interface JournalProgressHealth {
	state: JournalProgressState;
	reason: string | null;
	last_synced_at: string | null;
}

export type JournalEntry =
	| { kind: "note"; note: PublicNote }
	| { kind: "progress"; progress: JournalProgressDay };

/** 手记时间线的一页。 */
export interface JournalPage {
	entries: JournalEntry[];
	next_cursor: string | null;
	/** 只筛手写手记时为 null。 */
	progress: JournalProgressHealth | null;
}

export interface JournalQuery extends Omit<PublicNoteListQuery, "type"> {
	type?: JournalType;
}

/** 时间线条目的稳定键：手记用 id，进展按项目与日期。 */
export function journalEntryKey(entry: JournalEntry): string {
	return entry.kind === "note"
		? `note:${entry.note.id}`
		: `progress:${entry.progress.project.id}:${entry.progress.day}`;
}
