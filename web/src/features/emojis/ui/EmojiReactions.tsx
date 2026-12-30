import type { Emoji } from "@entities/emoji/model/types";
import type { AggregatedReaction } from "@entities/reaction/model/types";
import { EmojiPickerPanel, type EmojiPickerPanelProps, ReactionBar } from "@violet/ui";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useEmojiCatalog } from "../hooks/use-emoji-catalog";
import { EmojiContent } from "./EmojiContent";
import { createEmojiPickerGroups, toEmojiPickerItem } from "./emoji-picker-groups";

/** 评论与聊天共用的公开表情回应入口；私人表情不能进入回应。 */
export interface EmojiReactionsProps {
	reactions: readonly AggregatedReaction[];
	currentUserId?: string;
	isLoggedIn: boolean;
	/** 省略时不显示添加入口，适用于尚未发送成功或已删除的消息。 */
	onAdd?: (emojiId: number) => void;
	onRemove: (emojiId: number) => void;
	/** 允许从选择器再次选择本人回应以取消；默认保留评论的防重复语义。 */
	allowSelected?: boolean;
	/**
	 * 聊天传 6，超出后可展开。
	 *
	 * @default 不折叠
	 */
	collapseAfter?: number;
	/**
	 * 提交及刷新期间暂停所有回应操作。
	 *
	 * @default false
	 */
	disabled?: boolean;
	className?: string;
}

function reactionKey(reaction: AggregatedReaction): string {
	return reaction.emoji_id > 0
		? `system:${reaction.emoji_id}`
		: `remote:${reaction.emoji_name}:${reaction.emoji_url}`;
}

interface ReactionChoicesOptions
	extends Pick<
		EmojiReactionsProps,
		"reactions" | "isLoggedIn" | "onAdd" | "onRemove" | "allowSelected" | "disabled"
	> {}

/** 选回应用的常用表情、目录和提交规则；回应条与消息菜单共用。 */
export function useReactionChoices({
	reactions,
	isLoggedIn,
	onAdd,
	onRemove,
	allowSelected = false,
	disabled = false,
}: ReactionChoicesOptions) {
	const selectedIds = useMemo(
		() =>
			new Set(
				reactions.filter((reaction) => reaction.self).map((reaction) => reaction.emoji_id),
			),
		[reactions],
	);
	const catalog = useEmojiCatalog({ showMyEmojis: false, selectedIds });
	const recent = useMemo(() => {
		const emojis: Emoji[] = [];
		for (const key of catalog.recentKeys) {
			const emoji = catalog.directory.byKey.get(key);
			if (emoji && !emoji.custom_emoji_id) {
				emojis.push(emoji);
			}
		}
		return emojis;
	}, [catalog.directory, catalog.recentKeys]);
	const quickEmojis = useMemo(() => {
		if (recent.length > 0) {
			return recent;
		}
		// 没有本机最近记录时，快捷条退回系统默认分组，避免新访客只剩「更多」。
		const defaults = catalog.directory.groups.find((entry) => entry.source === "system");
		return defaults?.emojis ?? [];
	}, [catalog.directory, recent]);
	const recentItems = useMemo(
		() => quickEmojis.slice(0, 8).map((emoji) => toEmojiPickerItem(emoji, selectedIds)),
		[quickEmojis, selectedIds],
	);
	const add = (key: string) => {
		if (disabled || !isLoggedIn || !onAdd) {
			return false;
		}
		const reaction = reactions.find((entry) => `system:${entry.emoji_id}` === key);
		if (allowSelected && reaction?.self) {
			onRemove(reaction.emoji_id);
			return true;
		}
		const emoji = catalog.select(key);
		if (!emoji || emoji.custom_emoji_id) {
			return false;
		}
		onAdd(emoji.id);
		return true;
	};
	const renderPicker = (close: () => void) => (
		<LazyReactionEmojiPicker
			allowSelected={allowSelected}
			catalog={catalog}
			recent={recent}
			selectedIds={selectedIds}
			onSelect={(id) => {
				if (add(id)) {
					close();
				}
			}}
		/>
	);
	return { catalog, recentItems, add, renderPicker };
}

export function EmojiReactions({
	reactions,
	currentUserId,
	isLoggedIn,
	onAdd,
	onRemove,
	allowSelected = false,
	collapseAfter,
	disabled = false,
	className,
}: EmojiReactionsProps) {
	const { catalog, recentItems, add, renderPicker } = useReactionChoices({
		reactions,
		isLoggedIn,
		onAdd,
		onRemove,
		allowSelected,
		disabled,
	});
	const items = useMemo(
		() =>
			reactions.map((reaction) => {
				const catalogEmoji =
					reaction.emoji_id > 0
						? catalog.directory.byKey.get(`system:${reaction.emoji_id}`)
						: undefined;
				const emoji: Emoji = {
					...catalogEmoji,
					id: reaction.emoji_id,
					name: reaction.emoji_name,
					url: reaction.emoji_url,
					gif_url: reaction.gif_url,
				};
				const name = reaction.emoji_name.replace(/^\[|\]$/g, "");
				return {
					id: reactionKey(reaction),
					name,
					content: <EmojiContent emoji={emoji} />,
					count: reaction.count,
					self: reaction.self,
					recentUsers: reaction.recent_users.map((user) => ({
						name: user.name,
						self: user.id === currentUserId,
					})),
				};
			}),
		[reactions, currentUserId, catalog.directory],
	);
	const toggle = (key: string) => {
		if (!isLoggedIn) {
			toast.info("登录后可以回应");
			return;
		}
		const reaction = reactions.find((entry) => reactionKey(entry) === key);
		if (!reaction || disabled) {
			return;
		}
		if (reaction.emoji_id <= 0) {
			toast.info("来自远端站点的表情暂不支持直接点选");
			return;
		}
		if (reaction.self) {
			onRemove(reaction.emoji_id);
			return;
		}
		if (!onAdd) {
			return;
		}
		catalog.select(key);
		onAdd(reaction.emoji_id);
	};
	return (
		<ReactionBar
			className={className}
			items={items}
			recentItems={recentItems}
			onToggle={toggle}
			onAdd={isLoggedIn && onAdd ? add : undefined}
			allowSelected={allowSelected}
			collapseAfter={collapseAfter}
			disabled={disabled}
			renderPicker={({ close }) => renderPicker(close)}
		/>
	);
}

/** 仅在用户实际打开「更多表情」面板时才构造全量分组与表情节点，避免聊天室切换时为每条消息同步构建整套表情目录。 */
function LazyReactionEmojiPicker({
	allowSelected,
	catalog,
	recent,
	selectedIds,
	onSelect,
}: {
	allowSelected: boolean;
	catalog: ReturnType<typeof useEmojiCatalog>;
	recent: readonly Emoji[];
	selectedIds: ReadonlySet<number>;
	onSelect: (id: string) => void;
}) {
	const groups = useMemo(
		() => createEmojiPickerGroups(catalog.directory, recent, { selectedIds }),
		[catalog.directory, recent, selectedIds],
	);
	const [group, setGroup] = useState<string | null>(null);
	const scroll = useRef(new Map<string, number>());
	// 本机没有最近记录时直接落在第一个有表情的分组，而不是空的「最近使用」。
	const fallbackGroup =
		recent.length > 0
			? "recent"
			: (groups.find((entry) => entry.id !== "recent")?.id ?? "recent");
	const activeGroup =
		group !== null && groups.some((entry) => entry.id === group) ? group : fallbackGroup;
	let status: EmojiPickerPanelProps["status"] = "ready";
	if (catalog.publicQuery.isLoading) {
		status = "loading";
	} else if (catalog.publicQuery.isError) {
		status = "error";
	}
	return (
		<EmojiPickerPanel
			allowSelected={allowSelected}
			groups={groups}
			activeGroup={activeGroup}
			onGroupChange={setGroup}
			scrollTop={scroll.current.get(activeGroup) ?? 0}
			onScrollTopChange={(value) => scroll.current.set(activeGroup, value)}
			status={status}
			errorMessage={
				catalog.publicQuery.error instanceof Error
					? catalog.publicQuery.error.message
					: undefined
			}
			onRetry={() => void catalog.publicQuery.refetch()}
			onSelect={(item) => onSelect(item.id)}
		/>
	);
}
