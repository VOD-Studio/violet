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
function BotSourceIcon({ url, className }: BotSourceIconProps) {
	const host = URL.canParse(url) ? new URL(url).hostname : "";
	const { data: embed } = useQuery(mofuBotEmbedQuery);
	const [state, setState] = useState<"loading" | "shown" | "gone">("loading");
	return (
		<span
			aria-hidden="true"
			className={cn(
				"relative inline-flex size-5.5 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-selected text-[11px] leading-none font-semibold text-muted-foreground",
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

export interface BotSiteStackProps {
	sources: BotSource[];
	/** 最多几个，多的不显示。 */
	limit: number;
	/** 显示最后几个，不是最前几个。 */
	latest?: boolean;
}

/** 来源网站的小图标叠成一排，同一个网站只出现一次。 */
export function BotSiteStack({ sources, limit, latest = false }: BotSiteStackProps) {
	const sites = [...new Map(sources.map(({ url }) => [sourceHost(url), url] as const)).entries()];
	if (sites.length === 0) return null;
	return (
		<span className="flex shrink-0 -space-x-1">
			{(latest ? sites.slice(-limit) : sites.slice(0, limit)).map(([host, url]) => (
				<BotSourceIcon key={host} url={url} className="size-4 rounded-full text-[9.5px]" />
			))}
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
		<ul className={cn("flex flex-col gap-0.5", className)}>
			{sources.map((source) => (
				<li key={source.url}>
					<a
						href={source.url}
						target="_blank"
						rel="noopener noreferrer"
						className="-mx-2 flex min-h-9.5 min-w-0 items-center gap-2.5 rounded-xl px-2 py-0.5 transition-colors hover:bg-(--chat-quote,var(--secondary)) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
					>
						<BotSourceIcon url={source.url} />
						<span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-3">
							<span className="min-w-0 truncate text-sm font-medium text-foreground sm:flex-1">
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
