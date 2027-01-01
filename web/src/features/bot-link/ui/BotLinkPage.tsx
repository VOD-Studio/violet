import {
	type MofuBotLinkChannel,
	mofuBotLinkStartQuery,
	mofuBotLinksQuery,
} from "@entities/mofubot/api/links";
import { onPlatform } from "@entities/mofubot/lib/on-platform";
import { LinkedAccounts } from "@entities/mofubot/ui/LinkedAccounts";
import { getDisplayName } from "@entities/user/model/display-name";
import type { UserDTO } from "@entities/user/model/types";
import { useMe } from "@features/auth/api/queries";
import { copyText } from "@shared/lib/clipboard";
import { Shimmer } from "@shared/ui/lake-page";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Avatar, Card, WaterButton } from "@violet/ui";
import { ArrowUpRight, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** 绑好的那一刻只能从列表里看出来，等待期间隔几秒读一次。 */
const WAITING_INTERVAL = 3000;

/**
 * 把其他聊天平台的账号绑到当前登录的账号。
 *
 * 核对登录的是谁 → 打开平台上的私聊 → 机器人请本人确认，确认后才算绑好。
 *
 * @param channel - 从哪个平台过来，省略或找不到时由用户挑一个
 */
export function BotLinkPage({ channel }: { channel?: string }) {
	const { data: user } = useMe();
	const { data, error, refetch } = useQuery(mofuBotLinksQuery);

	if (error && !data)
		return (
			<Card className="items-center gap-4 rounded-[40px] p-8 text-center">
				<p role="alert" className="text-sm text-muted-foreground">
					没有读到能绑定的平台：{error.message}
				</p>
				<WaterButton variant="soft" onClick={() => refetch()}>
					重试
				</WaterButton>
			</Card>
		);
	if (!data || !user) return <Shimmer className="h-72 w-full rounded-[40px]" />;
	const current = data.find((c) => c.id === channel);
	if (current) return <Bind key={current.id} channel={current} user={user} />;
	return <Pick channels={data} missing={channel !== undefined} />;
}

function Pick({ channels, missing }: { channels: MofuBotLinkChannel[]; missing: boolean }) {
	if (channels.length === 0)
		return (
			<Card className="rounded-[40px] p-8 text-center text-sm text-muted-foreground">
				现在没有可以绑定的聊天平台。
			</Card>
		);
	return (
		<Card className="gap-4 rounded-[40px] p-8">
			<div>
				<h1 className="text-lg font-semibold">绑定聊天平台</h1>
				<p className="mt-1 text-sm text-muted-foreground">
					{missing ? "刚才那个平台已经不在了，换一个吧。" : "挑一个你在用的，各绑各的。"}
				</p>
			</div>
			<ul className="-mx-2">
				{channels.map((c) => (
					<li key={c.id}>
						<Link
							to="/link-account"
							search={{ channel: c.id }}
							className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
						>
							<Avatar
								src={c.avatar || undefined}
								name={c.name}
								alt=""
								shape="square"
							/>
							<span className="min-w-0 flex-1">
								<span className="block truncate text-sm font-medium">
									{c.platform}
								</span>
								<span className="block truncate text-xs text-muted-foreground">
									{c.name}
									{c.links.length > 0
										? "，已绑定"
										: c.available
											? ""
											: "，没有连上"}
								</span>
							</span>
							<ChevronRight aria-hidden className="size-4 text-muted-foreground" />
						</Link>
					</li>
				))}
			</ul>
		</Card>
	);
}

function Bind({ channel, user }: { channel: MofuBotLinkChannel; user: UserDTO }) {
	const [known] = useState(() => new Set(channel.links.map((l) => l.created_at + l.person)));
	const [again, setAgain] = useState(false);
	const fresh = channel.links.some((l) => !known.has(l.created_at + l.person));
	const showLinks = fresh || (channel.links.length > 0 && !again);
	const name = getDisplayName(user);
	return (
		<Card className="items-center gap-5 rounded-[40px] p-8 text-center">
			<Avatar
				src={channel.avatar || undefined}
				name={channel.name}
				alt=""
				size={64}
				shape="square"
			/>
			<h1 className="text-lg font-semibold">
				{fresh
					? "绑好了"
					: `${showLinks ? "已绑定" : "绑定"}${onPlatform(channel.platform)}的${channel.name}`}
			</h1>
			{showLinks ? (
				<>
					<p className="text-sm text-balance text-muted-foreground">
						在{onPlatform(channel.platform)}私聊时，{channel.name}
						会想起你在这里说过的事。
					</p>
					<div className="w-full rounded-2xl bg-muted px-4 py-2 text-left">
						<LinkedAccounts channel={channel} />
					</div>
					{fresh ? (
						<WaterButton asChild variant="soft">
							<Link to="/settings">去设置里看看</Link>
						</WaterButton>
					) : (
						channel.available && (
							<WaterButton variant="soft" onClick={() => setAgain(true)}>
								再绑一个账号
							</WaterButton>
						)
					)}
				</>
			) : (
				<>
					<div className="w-full rounded-2xl bg-muted px-4 py-3 text-sm">
						<p className="text-muted-foreground">你现在登录的是</p>
						<p className="mt-0.5 truncate font-medium">
							{name}
							{name !== user.username && (
								<span className="font-normal text-muted-foreground">
									（{user.username}）
								</span>
							)}
						</p>
					</div>
					<p className="text-sm text-balance text-muted-foreground">
						绑好后，在{onPlatform(channel.platform)}私聊时，{channel.name}
						会想起你在这里说过的事。
					</p>
					{channel.available ? (
						<Start channel={channel} />
					) : (
						<p role="status" className="text-sm">
							{`${channel.name}现在没有连上${onPlatform(channel.platform).trimEnd()}，过一会儿再来。`}
						</p>
					)}
				</>
			)}
		</Card>
	);
}

function Start({ channel }: { channel: MofuBotLinkChannel }) {
	const { data, error, isFetching, refetch } = useQuery(mofuBotLinkStartQuery(channel.id));
	// 已经去平台上了
	const [left, setLeft] = useState(false);
	useQuery({ ...mofuBotLinksQuery, refetchInterval: left ? WAITING_INTERVAL : false });
	if (error)
		return (
			<>
				<p role="alert" className="text-sm text-destructive">
					{error.message}
				</p>
				<WaterButton variant="soft" loading={isFetching} onClick={() => refetch()}>
					重试
				</WaterButton>
			</>
		);
	if (!data) return <Shimmer className="h-10 w-full" />;
	return (
		<>
			{data.url ? (
				<WaterButton asChild className="w-full">
					<a
						href={data.url}
						target="_blank"
						rel="noreferrer"
						onClick={() => setLeft(true)}
					>
						{`打开${onPlatform(channel.platform).trimEnd()}`}
						<ArrowUpRight aria-hidden className="size-4" />
					</a>
				</WaterButton>
			) : (
				<div className="w-full space-y-3">
					<code className="block rounded-2xl bg-muted px-4 py-3 font-mono text-sm break-all">
						{data.text}
					</code>
					<WaterButton
						className="w-full"
						onClick={async () => {
							if (await copyText(data.text)) {
								toast.success(
									`已复制，去${onPlatform(channel.platform)}发给${channel.name}`,
								);
								setLeft(true);
							} else toast.error("没有复制成功，请选中上面的文字复制");
						}}
					>
						<Copy aria-hidden="true" />
						复制
					</WaterButton>
					<p className="text-sm text-balance text-muted-foreground">
						{`打开${onPlatform(channel.platform).trimEnd()}，私聊${channel.name}，粘贴发给它。`}
					</p>
				</div>
			)}
			<p role="status" className="text-xs text-muted-foreground">
				{left
					? `等你在${onPlatform(channel.platform)}里确认，绑好后这里会告诉你。`
					: "10 分钟内有效，只能用一次。"}
			</p>
			{left && (
				<WaterButton
					variant="ghost"
					size="sm"
					loading={isFetching}
					onClick={async () => {
						await refetch();
						setLeft(false);
					}}
				>
					没有成功？换一个新的
				</WaterButton>
			)}
		</>
	);
}
