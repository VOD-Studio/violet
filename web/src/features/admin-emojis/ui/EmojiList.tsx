import type { Emoji } from "@entities/emoji/model/types";
import { Button, Pagination } from "@violet/ui";
import { CheckSquare, Images, Search, Square } from "lucide-react";
import { useMemo } from "react";
import { EmojiCard, type EmojiCardDensity } from "./EmojiCard";
import { emojiMatches } from "./emoji-pack";

export const PAGE_SIZE = 40;

interface EmojiListProps {
	emojis: Emoji[];
	searchQuery: string;
	currentPage: number;
	onPageChange: (page: number) => void;
	isSelectMode: boolean;
	selectedIds: Set<number>;
	onToggleSelect: (id: number) => void;
	onToggleSelectAll: () => void;
	onEdit?: (emoji: Emoji) => void;
	onDelete?: (id: number) => void;
	/** 网格档位：小表情密排、贴纸适中放大、颜文字按文字宽度 */
	density?: EmojiCardDensity;
	/** 空态提示，随能否上传而不同 */
	emptyHint?: string;
}

export const GRID_CLASS: Record<EmojiCardDensity, string> = {
	small: "grid-cols-4 sm:grid-cols-6 md:grid-cols-7 xl:grid-cols-9 2xl:grid-cols-10",
	large: "grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6",
	text: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5",
};

/**
 * EmojiList - 表情网格列表
 *
 * 按统一搜索词过滤后分页，每页 PAGE_SIZE 项。
 * 批量模式下提供当前页全选，空态区分无数据与无搜索结果。
 */
export function EmojiList({
	emojis,
	searchQuery,
	currentPage,
	onPageChange,
	isSelectMode,
	selectedIds,
	onToggleSelect,
	onToggleSelectAll,
	onEdit,
	onDelete,
	density = "small",
	emptyHint,
}: EmojiListProps) {
	const filteredEmojis = useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) return emojis;
		return emojis.filter((emoji) => emojiMatches(emoji, query));
	}, [emojis, searchQuery]);

	const totalPages = Math.ceil(filteredEmojis.length / PAGE_SIZE);
	const paginatedEmojis = useMemo(() => {
		const start = (currentPage - 1) * PAGE_SIZE;
		return filteredEmojis.slice(start, start + PAGE_SIZE);
	}, [filteredEmojis, currentPage]);

	if (paginatedEmojis.length === 0) {
		if (searchQuery) {
			return (
				<div className="flex flex-col items-center justify-center py-14 text-muted-foreground">
					<Search className="mb-2 size-5 opacity-70" />
					<p className="text-sm">未找到匹配的表情</p>
				</div>
			);
		}
		return (
			<div className="flex flex-col items-center justify-center py-14 text-muted-foreground">
				<Images className="mb-2 size-5 opacity-70" />
				<p className="text-sm">暂无表情</p>
				{emptyHint ? <p className="mt-1 text-xs">{emptyHint}</p> : null}
			</div>
		);
	}

	const allSelected = paginatedEmojis.every((e) => selectedIds.has(e.id));

	return (
		<>
			{isSelectMode && (
				<div className="mb-3 flex items-center gap-2">
					<Button variant="ghost" size="sm" onClick={onToggleSelectAll}>
						{allSelected ? (
							<>
								<CheckSquare className="size-4" />
								取消全选当前页
							</>
						) : (
							<>
								<Square className="size-4" />
								全选当前页
							</>
						)}
					</Button>
					<span className="text-xs text-muted-foreground">
						已选择 {selectedIds.size} 个
					</span>
				</div>
			)}

			<div className={`grid gap-2.5 ${GRID_CLASS[density]}`}>
				{paginatedEmojis.map((emoji) => (
					<EmojiCard
						key={emoji.id}
						emoji={emoji}
						density={density}
						isSelectMode={isSelectMode}
						isSelected={selectedIds.has(emoji.id)}
						onToggleSelect={() => onToggleSelect(emoji.id)}
						onEdit={onEdit ? () => onEdit(emoji) : undefined}
						onDelete={onDelete ? () => onDelete(emoji.id) : undefined}
					/>
				))}
			</div>

			{totalPages > 1 && (
				<div className="mt-5 flex justify-center">
					<Pagination
						page={currentPage}
						totalPages={totalPages}
						onPageChange={onPageChange}
					/>
				</div>
			)}
		</>
	);
}
