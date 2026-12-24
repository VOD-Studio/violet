import { mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { useState } from "react";
import { sourceHost } from "../lib/bot-process";
import type { BotSource } from "../model/types";

/** 来源网站图标的参数。 */
export interface BotSourceIconProps {
	/** 来源网页的网址。 */
	url: string;
	className?: string;
}

/**
 * 来源网站的图标，由 MofuBot 代取，读者的浏览器不会连接那个网站。
 * 取到之前和取不到时显示域名的首字。
 */
export function BotSourceIcon({ url, className }: BotSourceIconProps) {
	const host = URL.canParse(url) ? new URL(url).hostname : "";
	const { data: embed } = useQuery(mofuBotEmbedQuery);
	const [state, setState] = useState<"loading" | "shown" | "gone">("loading");
	return (
		<span
			aria-hidden="true"
			className={cn(
				"relative inline-flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] leading-none font-semibold text-muted-foreground",
				className,
			)}
		>
			{state !== "shown" && sourceHost(url).charAt(0).toUpperCase()}
			{embed?.icon_url && host && state !== "gone" && (
				<img
					src={embed.icon_url + encodeURIComponent(host)}
					alt=""
					loading="lazy"
					onLoad={() => setState("shown")}
					onError={() => setState("gone")}
					className={cn(
						"absolute inset-0 size-full bg-background object-cover dark:bg-foreground",
						state !== "shown" && "opacity-0",
					)}
				/>
			)}
		</span>
	);
}

/** 来源网页的列表。 */
export interface BotSourceListProps {
	sources: BotSource[];
	className?: string;
}

/** 列出来源网页，点击在新标签页打开。 */
export function BotSourceList({ sources, className }: BotSourceListProps) {
	return (
		<ul className={cn("flex flex-col rounded-lg bg-muted/60 p-1", className)}>
			{sources.map((source) => (
				<li key={source.url}>
					<a
						href={source.url}
						target="_blank"
						rel="noopener noreferrer"
						className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
					>
						<BotSourceIcon url={source.url} className="bg-background" />
						<span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-3">
							<span className="min-w-0 truncate text-foreground sm:flex-1">
								{source.title || sourceHost(source.url)}
							</span>
							<span className="min-w-0 truncate text-xs sm:max-w-2/5 sm:shrink-0">
								{sourceHost(source.url)}
							</span>
						</span>
					</a>
				</li>
			))}
		</ul>
	);
}
