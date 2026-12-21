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

function sampleEmojis(group: EmojiGroup): Emoji[] {
	return group.emojis.slice(0, 2);
}

/**
 * EmojiPackPreview - 按需弹出的实时效果预览
 *
 * 复用前台 EmojiText 渲染聊天与评论场景；收进工具栏 Popover，不再常驻挤占管理网格首屏空间。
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

	if (samples.length === 0) {
		return <p className="text-xs text-muted-foreground">暂无可用于预览的表情。</p>;
	}
	const first = toEmojiToken(samples[0]);
	const second = toEmojiToken(samples[1] ?? samples[0]);

	return (
		<div className="space-y-3">
			<figure className="space-y-2 rounded-xl border border-border/70 bg-muted/25 p-3">
				<figcaption className="text-xs font-medium text-muted-foreground">
					聊天效果
				</figcaption>
				<div className="flex flex-col items-end gap-2 text-sm">
					<p className="max-w-[88%] rounded-2xl bg-card px-3 py-1.5 shadow-soft">
						<EmojiText text={`今天骑完独库最后一段了 ${first}`} emote={emote} />
					</p>
					<EmojiText text={`${first}${second}`} emote={emote} />
				</div>
			</figure>
			<figure className="space-y-2 rounded-xl border border-border/70 bg-muted/25 p-3">
				<figcaption className="text-xs font-medium text-muted-foreground">
					评论效果
				</figcaption>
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
			</figure>
			<p className="text-[11px] leading-4 text-muted-foreground">
				{size === 2
					? "贴纸：单独发送 120px 不套气泡，夹在文字里缩到 28px。"
					: "小表情：夹在文字里 20px 对齐行高，单独发送 40px。"}
			</p>
		</div>
	);
}
