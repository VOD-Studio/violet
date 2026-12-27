import { type MofuBotLinkChannel, mofuBotLinksQuery } from "@entities/mofubot/api/links";
import { LinkedAccounts } from "@entities/mofubot/ui/LinkedAccounts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Avatar, Button } from "@violet/ui";
import { SectionCard } from "./SectionCard";

const bind = (channel: MofuBotLinkChannel) => (channel.links.length > 0 ? "再绑一个" : "绑定");

/** 其他聊天平台上的机器人，以及自己绑定的账号。没有接入时不显示。 */
export function BotLinksSection() {
	const { data } = useQuery(mofuBotLinksQuery);
	if (!data?.length) return null;
	return (
		<SectionCard title="聊天平台" description="绑好后，在那边私聊时，它会想起你在这里说过的事">
			<ul className="divide-y">
				{data.map((channel) => (
					<li key={channel.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
						<div className="flex items-center gap-3">
							<Avatar
								src={channel.avatar || undefined}
								name={channel.name}
								alt=""
								size={32}
								shape="square"
							/>
							<p className="min-w-0 flex-1 truncate text-sm">
								{channel.platform}
								<span className="ml-2 text-muted-foreground">{channel.name}</span>
							</p>
							{channel.available ? (
								<Button asChild variant="outline" size="sm">
									<Link
										to="/link-account"
										search={{ channel: channel.id }}
										aria-label={`${bind(channel)} ${channel.platform}`}
									>
										{bind(channel)}
									</Link>
								</Button>
							) : (
								<span className="text-sm text-muted-foreground">没有连上</span>
							)}
						</div>
						<LinkedAccounts channel={channel} />
					</li>
				))}
			</ul>
		</SectionCard>
	);
}
