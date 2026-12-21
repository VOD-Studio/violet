import type { EmojiGroup } from "@entities/emoji/model/types";
import { ListHighlight, ListHighlightItem, ScrollArea } from "@violet/ui";
import { cn } from "cn";
import { PACK_SOURCES, packMeta, TEXT_GROUP_TYPE } from "./emoji-pack";

interface EmojiPackListProps {
	groups: EmojiGroup[];
	selectedId: number | null;
	onSelect: (id: number) => void;
}

export function PackCover({ group, className }: { group: EmojiGroup; className?: string }) {
	const first = group.emojis?.[0];
	const src = group.cover_url || first?.url;
	if (group.type === TEXT_GROUP_TYPE || !src) {
		return (
			<span
				className={cn(
					"flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-card text-[10px] font-medium text-muted-foreground",
					className,
				)}
			>
				{first?.text_content ?? group.name.slice(0, 2)}
			</span>
		);
	}
	return (
		<span
			className={cn(
				"flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-card p-1",
				className,
			)}
		>
			<img src={src} alt="" className="size-full object-contain" />
		</span>
	);
}

/**
 * EmojiPackList - 左栏表情包导航列表
 *
 * 按系统、B站同步、本站上传分组展示；每项显示封面、名称与计数/档位，停用包柔化透明度。
 */
export function EmojiPackList({ groups, selectedId, onSelect }: EmojiPackListProps) {
	return (
		<ScrollArea
			aria-label="表情包列表"
			className="h-full [--v-scroll-area-padding:0.75rem_0.5rem] [--v-scroll-area-surface:var(--card)]"
		>
			<div className="space-y-4">
				{PACK_SOURCES.map((source) => {
					const packs = groups.filter(
						(g) =>
							g.source === source.key ||
							(source.key === "custom" &&
								!PACK_SOURCES.some((s) => s.key === g.source)),
					);
					if (packs.length === 0) return null;
					return (
						<section key={source.key} aria-label={source.label} className="space-y-1">
							<h3 className="px-2.5 text-[11px] font-medium tracking-wide text-muted-foreground">
								{source.label}
							</h3>
							<ListHighlight>
								<ul className="space-y-0.5">
									{packs.map((group) => {
										const active = group.id === selectedId;
										return (
											<li key={group.id}>
												<ListHighlightItem active={active}>
													<button
														type="button"
														aria-current={active ? "true" : undefined}
														className={cn(
															"flex w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-opacity",
															!group.is_enabled && "opacity-55",
														)}
														onClick={() => onSelect(group.id)}
													>
														<PackCover group={group} />
														<span className="min-w-0 flex-1">
															<span className="block truncate text-sm font-medium text-foreground">
																{group.name}
															</span>
															<span className="block truncate text-xs text-muted-foreground">
																{packMeta(group)}
															</span>
														</span>
													</button>
												</ListHighlightItem>
											</li>
										);
									})}
								</ul>
							</ListHighlight>
						</section>
					);
				})}
			</div>
		</ScrollArea>
	);
}
