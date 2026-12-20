import type { CommentEmoteRef } from "@entities/comment/model/types";
import { toEmojiToken } from "@entities/emoji/model/token";
import type { Emoji, EmojiGroup } from "@entities/emoji/model/types";
import { EmojiText } from "@shared/ui/emoji-text/EmojiText";
import { useMemo } from "react";

interface EmojiPackPreviewProps {
	group: EmojiGroup;
	/** 当前档位；切换后服务端会同步到组内表情，这里先按新档位预览 */
	size: 1 | 2;
}

/** 预览只取前两个能显示成图的表情，颜文字直接按文字放进句子 */
function sampleEmojis(group: EmojiGroup): Emoji[] {
	return group.emojis.slice(0, 2);
}

/**
 * EmojiPackPreview - 表情包在聊天与评论里的实际效果
 *
 * 用前台同一个 EmojiText 渲染：只发表情（不超过 4 个）时放大、不套气泡；
 * 夹在文字里时跟字号走。尺寸不在这里另写一套，所见即前台所得。
 */
export function EmojiPackPreview({ group, size }: EmojiPackPreviewProps) {
	const samples = useMemo(() => sampleEmojis(group), [group]);
	const emote = useMemo(() => {
		const map: Record<string, CommentEmoteRef> = {};
		for (const emoji of samples) {
			map[toEmojiToken(emoji)] = {
				url: emoji.url || emoji.text_content || "",
				gif_url: emoji.gif_url,
				size,
			};
		}
		return map;
	}, [samples, size]);

	if (samples.length === 0) return null;
	const first = toEmojiToken(samples[0]);
	const second = toEmojiToken(samples[1] ?? samples[0]);

	return (
		<div className="grid gap-3 md:grid-cols-2">
			<figure className="space-y-2 rounded-xl border p-3">
				<figcaption className="text-xs text-muted-foreground">在聊天里</figcaption>
				<div className="flex flex-col items-end gap-2 text-sm">
					<p className="max-w-[85%] rounded-2xl bg-muted px-3 py-2">
						<EmojiText text={`今天骑完独库最后一段了 ${first}`} emote={emote} />
					</p>
					<EmojiText text={first} emote={emote} />
					<EmojiText text={`${first}${second}`} emote={emote} />
				</div>
				<p className="text-xs text-muted-foreground">
					只发表情（不超过 4 个）时不套气泡、直接放大；混着文字时照常在气泡里。
				</p>
			</figure>
			<figure className="space-y-2 rounded-xl border p-3">
				<figcaption className="text-xs text-muted-foreground">在评论里</figcaption>
				<div className="space-y-2 text-sm">
					<p>
						<span className="mr-2 font-medium">林间</span>
						<EmojiText text={`这段写得太好了 ${first}`} emote={emote} />
					</p>
					<p className="flex items-center gap-2">
						<span className="font-medium">Momo</span>
						<EmojiText text={second} emote={emote} />
					</p>
				</div>
				<p className="text-xs text-muted-foreground">
					评论区同一规则：单发放大，夹在文字里跟字号对齐。
				</p>
			</figure>
		</div>
	);
}
