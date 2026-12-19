import type { EmojiGroup } from "@entities/emoji/model/types";
import { Button, iconProps, ListHighlight, ListHighlightItem } from "@violet/ui";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { PACK_SOURCES, packMeta, TEXT_GROUP_TYPE } from "./emoji-pack";

interface EmojiPackListProps {
	groups: EmojiGroup[];
	selectedId: number | null;
	onSelect: (id: number) => void;
	onCreate?: () => void;
}

function PackCover({ group }: { group: EmojiGroup }) {
	const first = group.emojis?.[0];
	const src = group.cover_url || first?.url;
	if (group.type === TEXT_GROUP_TYPE || !src) {
		return (
			<span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-[10px]">
				{first?.text_content ?? group.name.slice(0, 2)}
			</span>
		);
	}
	return (
		<img src={src} alt="" className="size-9 shrink-0 rounded-lg bg-muted object-contain p-1" />
	);
}

/**
 * EmojiPackList - 左栏表情包列表
 *
 * 按系统、B站同步、本站上传分组；每行封面、名称、数量与档位，停用的包灰显。
 */
export function EmojiPackList({ groups, selectedId, onSelect, onCreate }: EmojiPackListProps) {
	return (
		<div className="space-y-4">
			{PACK_SOURCES.map((source) => {
				const packs = groups.filter(
					(g) =>
						g.source === source.key ||
						(source.key === "custom" && !PACK_SOURCES.some((s) => s.key === g.source)),
				);
				if (packs.length === 0) return null;
				return (
					<section key={source.key} aria-label={source.label} className="space-y-1">
						<h3 className="px-3 text-xs text-muted-foreground">{source.label}</h3>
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
														"flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left",
														!group.is_enabled && "opacity-60",
													)}
													onClick={() => onSelect(group.id)}
												>
													<PackCover group={group} />
													<span className="min-w-0">
														<span className="block truncate text-sm font-medium">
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
			{onCreate ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="w-full"
					leftIcon={<Plus {...iconProps(14)} />}
					onClick={onCreate}
				>
					新建表情包
				</Button>
			) : null}
		</div>
	);
}
