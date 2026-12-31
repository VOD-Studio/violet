import { TEXT_EMOJI_TYPE } from "@entities/emoji/model/combinable";
import { emojiKey } from "@entities/emoji/model/recent";
import { emojiDisplayName, toEmojiToken } from "@entities/emoji/model/token";
import type { Emoji, EmojiGroup } from "@entities/emoji/model/types";
import { contentImageUrl } from "@shared/lib/image-url";
import { isImageURL } from "@shared/lib/url";
import type { EmojiPickerGroup, EmojiPickerItem, EmojiPickerSection } from "@violet/ui";
import { Clock, Heart } from "lucide-react";
import type { ReactNode } from "react";
import {
	type EmojiDirectory,
	getEmojiGroupDensity,
	getEmojiUnavailableReason,
} from "../model/emoji-catalog";
import { EmojiContent, type EmojiContentProps } from "./EmojiContent";

interface PickerGroupOptions {
	selectedIds?: ReadonlySet<number>;
	uploadAction?: ReactNode;
	/** 收藏没加载出来时的说明和重试，代替空状态。 */
	personalError?: ReactNode;
}

/** 占位符与实际插入共用实体编码，禁用原因与选择规则共用目录策略。 */
export function toEmojiPickerItem(
	emoji: Emoji,
	selectedIds?: ReadonlySet<number>,
	size?: EmojiContentProps["size"],
): EmojiPickerItem {
	return {
		id: emojiKey(emoji),
		name: emojiDisplayName(emoji),
		content: <EmojiContent emoji={emoji} size={size} />,
		placeholder: toEmojiToken(emoji),
		aliases: emoji.meta?.alias?.split(/[\s,，]+/).filter(Boolean),
		selected: selectedIds?.has(emoji.id),
		disabledReason: getEmojiUnavailableReason(emoji),
	};
}

function createRecentGroup(
	recent: readonly Emoji[],
	selectedIds?: ReadonlySet<number>,
): EmojiPickerGroup {
	const isText = (emoji: Emoji) => emoji.meta?.type === TEXT_EMOJI_TYPE;
	const toItem = (emoji: Emoji) => toEmojiPickerItem(emoji, selectedIds);
	const texts = recent.filter(isText).map(toItem);
	const sections: EmojiPickerSection[] = [
		{
			id: "recent",
			label: "最近用过",
			density: "small",
			items: recent.filter((emoji) => !isText(emoji)).map(toItem),
			emptyMessage: texts.length === 0 ? "用过的表情会出现在这里" : undefined,
		},
	];
	// 颜文字塞不进小格，另起一段
	if (texts.length > 0) {
		sections.push({ id: "recent-text", label: "最近的颜文字", density: "text", items: texts });
	}
	return {
		id: "recent",
		label: "最近用过",
		icon: <Clock strokeWidth={1.8} />,
		sections,
	};
}

function createPersonalGroup(
	personal: NonNullable<EmojiDirectory["personal"]>,
	options: PickerGroupOptions,
): EmojiPickerGroup {
	const { owned, favorited, limit } = personal;
	const used = owned.length + favorited.length;
	const full = limit !== undefined && used >= limit;
	const toItem = (emoji: Emoji) => toEmojiPickerItem(emoji, options.selectedIds, "large");
	const sections: EmojiPickerSection[] = [
		{
			id: "owned",
			label: "我上传的",
			note: limit === undefined ? undefined : `${used} / ${limit}`,
			density: "large",
			items: owned.map(toItem),
			action: full || options.personalError ? undefined : options.uploadAction,
			footnote: full ? "放满了，删掉几个才能再加" : options.personalError,
		},
		{
			id: "favorites",
			label: "我收藏的",
			density: "large",
			items: favorited.map(toItem),
			emptyMessage: options.personalError ? undefined : "看到别人发的喜欢，右键就能收进来",
		},
	];
	return {
		id: "mine",
		label: "收藏",
		icon: <Heart strokeWidth={1.8} />,
		sections,
	};
}

function createPublicGroup(group: EmojiGroup, selectedIds?: ReadonlySet<number>): EmojiPickerGroup {
	const id = String(group.id);
	const cover = group.cover_url;
	const density = getEmojiGroupDensity(group);
	// 没有封面的分组用自己的第一张表情
	let icon: ReactNode;
	if (cover && isImageURL(cover)) {
		icon = <img src={contentImageUrl(cover, { width: 96 })} alt="" />;
	} else if (density === "text") {
		icon = "^^";
	}
	return {
		id,
		label: group.name,
		note: group.source === "bilibili" ? "来自 B 站" : undefined,
		icon,
		sections: [
			{
				id,
				label: group.name,
				density,
				items: group.emojis.map((emoji) =>
					toEmojiPickerItem(emoji, selectedIds, density === "large" ? "large" : "small"),
				),
			},
		],
	};
}

/** 只做展示投影；请求、最近记录写入与登录状态由宿主管理。 */
export function createEmojiPickerGroups(
	directory: EmojiDirectory,
	recent: readonly Emoji[],
	options: PickerGroupOptions,
): EmojiPickerGroup[] {
	const groups = [createRecentGroup(recent, options.selectedIds)];
	if (directory.personal) {
		groups.push(createPersonalGroup(directory.personal, options));
	}
	for (const group of directory.groups) {
		groups.push(createPublicGroup(group, options.selectedIds));
	}
	return groups;
}
