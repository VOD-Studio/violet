/**
 * 「聊天 Bot」页签：左列 Bot，右侧详情（简介、命令目录、思考展示、头像、凭据与吊销）。
 */

import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import {
	useBots,
	useDeleteBot,
	useRegenerateBotToken,
	useRevealBotToken,
	useUpdateBot,
} from "@features/admin-bots/api/queries";
import { BOT_DESCRIPTION_MAX, BOT_NAME_MAX } from "@features/admin-bots/model/constants";
import type { BotDTO } from "@features/admin-bots/model/types";
import { BotTokenCard } from "@features/admin-bots/ui/BotTokenCard";
import { EditableBotText } from "@features/admin-bots/ui/EditableBotText";
import { formatDateTime } from "@shared/lib/date";
import {
	Badge,
	Button,
	ConfirmDialog,
	Empty,
	ListHighlight,
	ListHighlightItem,
	Pagination,
	Skeleton,
	Switch,
} from "@violet/ui";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { useAdminBotCommands } from "../api/bot-commands";

/** Bot 是外部程序凭据，站点通常只有几个；超过一页时用分页翻到更早的 Bot。 */
const BOT_PAGE_SIZE = 100;

/** 刚注册的 Bot 及其明文凭据；按返回的 ID 认人，显示名可以重复。 */
export interface RevealedBot {
	id: string;
	token: string;
}

export function BotPane({
	revealed,
	onRevealedDismiss,
}: {
	revealed: RevealedBot | null;
	/** 关掉新凭据卡时清掉上层保存的明文，切走再回来不会重新露出。 */
	onRevealedDismiss?: () => void;
}) {
	const [page, setPage] = useState(1);
	const bots = useBots({ page, limit: BOT_PAGE_SIZE });
	const items = bots.data?.data ?? [];
	const totalPages = Math.max(1, Math.ceil((bots.data?.pagination?.total ?? 0) / BOT_PAGE_SIZE));
	const [selectedID, setSelectedID] = useState<string | null>(null);
	const selected = items.find((bot) => bot.id === selectedID) ?? items[0] ?? null;

	useEffect(() => {
		if (!revealed) return;
		setSelectedID(revealed.id);
		setPage(1);
	}, [revealed]);

	if (bots.isLoading) return <Skeleton className="h-48 rounded-xl" />;
	if (bots.isError) return <Empty title="Bot 列表加载失败" description="稍后再试。" />;
	if (items.length === 0) {
		return (
			<Empty
				title="还没有注册 Bot"
				description="注册后外部程序就能以虚拟用户身份收发消息。"
			/>
		);
	}

	return (
		<div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
			<div className="space-y-2">
				<ListHighlight>
					<ul aria-label="聊天 Bot" className="space-y-0.5">
						{items.map((bot) => (
							<li key={bot.id}>
								<ListHighlightItem active={bot.id === selected?.id}>
									<button
										type="button"
										aria-current={bot.id === selected?.id ? "true" : undefined}
										className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 text-left"
										onClick={() => setSelectedID(bot.id)}
									>
										<span className="flex w-full items-center justify-between gap-2">
											<span className="truncate font-medium">{bot.name}</span>
											<Badge tone={bot.enabled ? "ok" : "off"}>
												{bot.enabled ? "已启用" : "已停用"}
											</Badge>
										</span>
										<span className="truncate font-mono text-xs text-muted-foreground">
											@{bot.username}
										</span>
										{bot.description && (
											<span className="w-full truncate text-xs text-muted-foreground">
												{bot.description}
											</span>
										)}
									</button>
								</ListHighlightItem>
							</li>
						))}
					</ul>
				</ListHighlight>
				{totalPages > 1 && (
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				)}
			</div>
			{selected && (
				<BotDetail
					key={selected.id}
					bot={selected}
					revealed={revealed}
					onRevealedDismiss={onRevealedDismiss}
				/>
			)}
		</div>
	);
}

function BotDetail({
	bot,
	revealed,
	onRevealedDismiss,
}: {
	bot: BotDTO;
	revealed: RevealedBot | null;
	onRevealedDismiss?: () => void;
}) {
	const update = useUpdateBot();
	const reveal = useRevealBotToken();
	const rotate = useRegenerateBotToken();
	const del = useDeleteBot();
	const commands = useAdminBotCommands(bot.id);
	const [token, setToken] = useState<string | null>(
		revealed && revealed.id === bot.id ? revealed.token : null,
	);
	const [confirm, setConfirm] = useState<"rotate" | "delete" | null>(null);
	const patch = (body: Parameters<typeof update.mutate>[0]["body"]) =>
		update.mutate({ id: bot.id, body });

	return (
		<section aria-label={`${bot.name} 详情`} className="space-y-6 rounded-xl border p-5">
			<header className="flex flex-wrap items-start gap-4">
				<AvatarPicker
					value={bot.avatar_url ?? ""}
					alt={bot.name}
					sizeClassName="size-14"
					pickerTitle={`选择「${bot.name}」的头像`}
					disabled={update.isPending}
					onChange={(file) => patch({ avatar_id: file?.id ?? "" })}
				/>
				<div className="min-w-0 flex-1 space-y-1">
					<EditableBotText
						value={bot.name}
						label="改名"
						title="点击改名"
						maxLength={BOT_NAME_MAX}
						className="text-lg font-semibold"
						disabled={update.isPending}
						onCommit={(name) => patch({ name })}
					/>
					<p className="text-xs text-muted-foreground">
						@{bot.username} · 虚拟用户 · 注册于 {formatDateTime(bot.created_at)}
					</p>
				</div>
				<div className="flex items-center gap-2 text-sm">
					<Switch
						checked={bot.enabled}
						disabled={update.isPending}
						aria-label={`${bot.enabled ? "停用" : "启用"} ${bot.name}`}
						onCheckedChange={(enabled) => patch({ enabled })}
					/>
					{bot.enabled ? "已启用" : "已停用"}
				</div>
			</header>

			<DetailSection title="简介" hint="显示在会话的「在场的角色」里">
				<EditableBotText
					value={bot.description}
					label="添加简介"
					title="点击编辑简介"
					maxLength={BOT_DESCRIPTION_MAX}
					allowEmpty
					className="text-sm"
					disabled={update.isPending}
					onCommit={(description) => patch({ description })}
				/>
			</DetailSection>

			<DetailSection
				title="斜杠命令"
				hint={
					commands.data?.revision
						? `目录由 Bot 通过接口发布 · 修订 ${commands.data.revision.slice(0, 7)}${
								commands.data.updated_at
									? ` · ${formatDateTime(commands.data.updated_at)}`
									: ""
							}`
						: "目录由 Bot 通过接口发布"
				}
			>
				{commands.isLoading ? (
					<Skeleton className="h-10 rounded-lg" />
				) : commands.isError ? (
					<p className="text-sm text-destructive">命令目录读取失败，稍后再试。</p>
				) : (commands.data?.commands ?? []).length === 0 ? (
					<p className="text-sm text-muted-foreground">这个 Bot 还没有发布命令目录。</p>
				) : (
					<ul className="divide-y rounded-lg border text-sm">
						{commands.data?.commands.map((command) => (
							<li
								key={command.id}
								className="flex flex-wrap items-baseline gap-x-3 px-3 py-2"
							>
								<code className="font-mono">
									/{command.path.join(" ")}
									{command.arguments.map((arg) => (
										<span key={arg.name} className="text-muted-foreground">
											{" "}
											{arg.required ? `<${arg.name}>` : `[${arg.name}]`}
										</span>
									))}
								</code>
								<span className="min-w-0 flex-1 text-muted-foreground">
									{command.description}
								</span>
								<Badge tone="neutral">
									{command.scope === "global" ? "跨会话" : "本会话"}
								</Badge>
							</li>
						))}
					</ul>
				)}
			</DetailSection>

			<DetailSection title="思考过程">
				<div className="space-y-2 text-sm">
					<div className="flex items-center justify-between gap-4">
						<span>
							展示思考
							<span className="block text-xs text-muted-foreground">
								回复前的思考过程以折叠块显示给读者
							</span>
						</span>
						<Switch
							checked={bot.show_thinking}
							disabled={update.isPending}
							aria-label="展示思考"
							onCheckedChange={(show_thinking) => patch({ show_thinking })}
						/>
					</div>
					<div
						className={cn(
							"flex items-center justify-between gap-4",
							!bot.show_thinking && "opacity-60",
						)}
					>
						<span>
							默认展开
							<span className="block text-xs text-muted-foreground">
								关闭时读者需要点开才能看到
							</span>
						</span>
						<Switch
							checked={bot.thinking_default_expanded}
							disabled={update.isPending || !bot.show_thinking}
							aria-label="默认展开思考过程"
							onCheckedChange={(thinking_default_expanded) =>
								patch({ thinking_default_expanded })
							}
						/>
					</div>
				</div>
			</DetailSection>

			<DetailSection title="凭据">
				<div className="space-y-3">
					<BotTokenCard
						token={token}
						botName={bot.name}
						onDismiss={() => {
							setToken(null);
							if (revealed?.id === bot.id) onRevealedDismiss?.();
						}}
					/>
					<p className="text-xs text-muted-foreground">
						外部程序带 <code>Authorization: Bearer &lt;token&gt;</code> 调用
						/api/v1/chat/bot/*：先 GET /profile 拿到自己的用户 ID，再订阅消息。
					</p>
					{bot.federation_address && (
						<p className="text-xs">
							联邦地址：<code className="font-mono">{bot.federation_address}</code>
						</p>
					)}
					<div className="flex flex-wrap gap-2">
						{bot.token_viewable && !token && (
							<Button
								size="sm"
								variant="outline"
								loading={reveal.isPending}
								onClick={() =>
									reveal.mutate(bot.id, {
										onSuccess: (next) => setToken(next.token ?? null),
									})
								}
							>
								查看 token
							</Button>
						)}
						<Button size="sm" variant="outline" onClick={() => setConfirm("rotate")}>
							重置 token
						</Button>
						<Button
							size="sm"
							variant="destructive"
							onClick={() => setConfirm("delete")}
						>
							吊销 Bot
						</Button>
					</div>
				</div>
			</DetailSection>

			<ConfirmDialog
				open={confirm !== null}
				onOpenChange={(open) => !open && setConfirm(null)}
				title={
					confirm === "rotate" ? `重置「${bot.name}」的 token？` : `吊销「${bot.name}」？`
				}
				description={
					confirm === "rotate"
						? "旧 token 立即失效，正在用它的程序会当场鉴权失败，需要换上新 token。"
						: "删除凭据并停用虚拟用户。历史消息保留，停用后它不会再出现在联系人搜索里。"
				}
				confirmLabel={confirm === "rotate" ? "重置 token" : "吊销 Bot"}
				destructive={confirm === "delete"}
				loading={rotate.isPending || del.isPending}
				onConfirm={() => {
					if (confirm === "rotate") {
						rotate.mutate(bot.id, {
							onSuccess: (next) => {
								setToken(next.token ?? null);
								setConfirm(null);
							},
						});
					} else {
						del.mutate(bot.id, { onSettled: () => setConfirm(null) });
					}
				}}
			/>
		</section>
	);
}

function DetailSection({
	title,
	hint,
	children,
}: {
	title: string;
	hint?: string;
	children: React.ReactNode;
}) {
	return (
		<section className="space-y-2">
			<div className="flex flex-wrap items-baseline justify-between gap-2">
				<h3 className="text-sm font-semibold">{title}</h3>
				{hint && <p className="text-xs text-muted-foreground">{hint}</p>}
			</div>
			{children}
		</section>
	);
}
