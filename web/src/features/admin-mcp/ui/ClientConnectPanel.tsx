import { type ConfigContext, MCP_CLIENTS } from "@features/admin-mcp/model/clients";
import { MCP_SERVERS, serversForScopes } from "@features/admin-mcp/model/types";
import { ClientInstallView } from "@features/admin-mcp/ui/ClientInstallView";
import { copyText } from "@shared/lib/clipboard";
import {
	Button,
	iconProps,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";

import { cn } from "cn";
import { Check, Copy, Globe, KeyRound, X } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

export interface ClientConnectPanelProps {
	/** 刚创建或刚回显的明文令牌；null 时配置以 <TOKEN> 占位 */
	token: string | null;
	/** 当前明文令牌的名称，用于横幅标题 */
	tokenName?: string | null;
	/**
	 * 当前令牌是否已加密落库可反复查看；false 时按一次性展示提示。
	 *
	 * @default false
	 */
	tokenViewable?: boolean;
	/** 收起明文横幅时回调，由页面同步清除内存中的明文 */
	onDismissToken?: () => void;
	/** 限定令牌的 scope；null 表示展示全部 server */
	scopes: readonly string[] | null;
}

/** ClientConnectPanel - 客户端接入区：令牌横幅 + server 开关 + 纵向客户端切换 + 安装方式 */
export function ClientConnectPanel({
	token,
	tokenName,
	tokenViewable = false,
	onDismissToken,
	scopes,
}: ClientConnectPanelProps) {
	const available = React.useMemo(
		() => (scopes ? serversForScopes(scopes) : MCP_SERVERS),
		[scopes],
	);
	const availKey = available.map((s) => s.key).join(",");

	// server 开关默认全开（= scope 推导结果），scopes 上下文变化时重置
	const [enabled, setEnabled] = React.useState<ReadonlySet<string>>(
		() => new Set(available.map((s) => s.key)),
	);
	const [prevAvailKey, setPrevAvailKey] = React.useState(availKey);
	if (prevAvailKey !== availKey) {
		setPrevAvailKey(availKey);
		setEnabled(new Set(available.map((s) => s.key)));
	}

	const [clientKey, setClientKey] = React.useState(MCP_CLIENTS[0].key);
	const [prevToken, setPrevToken] = React.useState<string | null>(token);
	const [dismissed, setDismissed] = React.useState(false);
	if (token !== prevToken) {
		setPrevToken(token);
		setDismissed(false);
	}
	const showBanner = token !== null && !dismissed;
	const effectiveToken = showBanner ? token : null;
	const dismissBanner = () => {
		if (onDismissToken) {
			onDismissToken();
		} else {
			setDismissed(true);
		}
	};

	const activeServers = available.filter((s) => enabled.has(s.key));
	const origin = typeof window !== "undefined" ? window.location.origin : "";
	const ctx: ConfigContext = { origin, token: effectiveToken, servers: activeServers };
	const client = MCP_CLIENTS.find((c) => c.key === clientKey) ?? MCP_CLIENTS[0];
	const primary = client.primary(ctx);
	const fallback = client.fallback?.(ctx);
	// 占位符模式下 primary 可能已退化为 fallback 同款（如 Cursor），避免重复展示
	const showFallback =
		fallback !== undefined && JSON.stringify(fallback) !== JSON.stringify(primary);

	const toggleServer = (key: string) => {
		setEnabled((prev) => {
			const next = new Set(prev);
			if (next.has(key)) {
				next.delete(key);
			} else {
				next.add(key);
			}
			return next;
		});
	};

	return (
		<section className="space-y-4 rounded-md border p-4">
			<div className="space-y-1">
				<div className="flex items-center gap-2">
					<KeyRound className="size-4 text-muted-foreground" />
					<h3 className="font-medium">客户端接入</h3>
				</div>
				<p className="text-sm text-muted-foreground">
					选择你的 AI 客户端，按其方式安装本站 MCP server。
				</p>
			</div>

			{showBanner ? (
				<TokenBanner
					token={token}
					tokenName={tokenName ?? undefined}
					viewable={tokenViewable}
					onDismiss={dismissBanner}
				/>
			) : null}

			<div className="flex flex-wrap items-center gap-2">
				<span className="text-sm text-muted-foreground">包含 server:</span>
				{available.map((s) => {
					const on = enabled.has(s.key);
					return (
						<button
							key={s.key}
							type="button"
							title={
								s.anonymous
									? `${s.description}（公开·无需令牌）`
									: `${s.description}（${s.scopes.join(", ")}）`
							}
							onClick={() => toggleServer(s.key)}
							className={cn(
								"inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
								on
									? "border-primary/50 bg-primary/10 text-primary"
									: "text-muted-foreground hover:bg-muted",
							)}
						>
							{on ? <Check {...iconProps(12)} /> : null}
							{s.label}
							{s.anonymous ? (
								<span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
									<Globe {...iconProps(12)} />
									公开
								</span>
							) : null}
						</button>
					);
				})}
			</div>

			<div className="flex gap-4">
				<TooltipProvider>
					<nav className="flex w-11 shrink-0 flex-col gap-1 md:w-44">
						{MCP_CLIENTS.map((c) => {
							const Icon = c.icon;
							const selected = c.key === client.key;
							return (
								<Tooltip key={c.key}>
									<TooltipTrigger asChild>
										<button
											type="button"
											aria-label={c.label}
											onClick={() => setClientKey(c.key)}
											className={cn(
												"flex items-center justify-center gap-2 rounded-md p-2 text-sm transition-colors md:justify-start",
												selected
													? "bg-accent font-medium text-accent-foreground"
													: "text-muted-foreground hover:bg-muted",
											)}
										>
											<Icon className="size-4 shrink-0" />
											<span className="hidden truncate md:inline">
												{c.label}
											</span>
										</button>
									</TooltipTrigger>
									<TooltipContent side="right" className="md:hidden">
										{c.label}
									</TooltipContent>
								</Tooltip>
							);
						})}
					</nav>
				</TooltipProvider>

				<div className="min-w-0 flex-1 space-y-3">
					<h4 className="text-sm font-medium">{client.label}</h4>
					{activeServers.length === 0 ? (
						<p className="text-sm text-muted-foreground">至少启用一个 server。</p>
					) : (
						<>
							<ClientInstallView view={primary} />
							{showFallback ? (
								<details className="group">
									<summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
										备选安装方式
									</summary>
									<div className="mt-2">
										<ClientInstallView view={fallback} />
									</div>
								</details>
							) : null}
						</>
					)}
				</div>
			</div>
		</section>
	);
}

export interface TokenBannerProps {
	/** 待展示的明文令牌 */
	token: string;
	/** 令牌显示名，用于可回看横幅标题 */
	tokenName?: string;
	/** 是否已加密落库可反复查看；false 时按一次性告警样式提示 */
	viewable: boolean;
	onDismiss: () => void;
}

function TokenBanner({ token, tokenName, viewable, onDismiss }: TokenBannerProps) {
	const [copiedToken, setCopiedToken] = React.useState<string | null>(null);
	const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	React.useEffect(
		() => () => {
			if (copyTimer.current !== null) {
				clearTimeout(copyTimer.current);
				copyTimer.current = null;
			}
		},
		[],
	);
	const copied = copiedToken === token;
	const dismissLabel = viewable ? "收起明文" : "我已保存，关闭提示";

	return (
		<div
			className={cn(
				"flex items-start gap-3 rounded-md border p-3",
				viewable ? "border-border bg-muted/40" : "border-warning/50 bg-warning/10",
			)}
		>
			<KeyRound
				className={cn(
					"mt-0.5 size-4 shrink-0",
					viewable ? "text-muted-foreground" : "text-warning",
				)}
			/>
			<div className="min-w-0 flex-1 space-y-1.5">
				<p className="text-sm font-medium">
					{viewable
						? tokenName
							? `令牌「${tokenName}」`
							: "当前令牌"
						: "令牌已创建，仅此一次完整显示"}
				</p>
				<div className="flex items-center gap-2">
					<code className="min-w-0 break-all rounded bg-background/80 px-2 py-1 font-mono text-xs select-all">
						{token}
					</code>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="shrink-0"
						onClick={async () => {
							const ok = await copyText(token);
							if (ok) {
								if (copyTimer.current !== null) {
									clearTimeout(copyTimer.current);
								}
								setCopiedToken(token);
								toast.success("令牌已复制");
								copyTimer.current = setTimeout(() => {
									copyTimer.current = null;
									setCopiedToken(null);
								}, 2000);
							} else {
								toast.error("复制失败");
							}
						}}
					>
						{copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />}
						{copied ? "已复制" : "复制"}
					</Button>
				</div>
				<p className="text-xs text-muted-foreground">
					{viewable
						? "凭据已加密保存，收起后随时可在列表中重新查看。下方安装命令已填入该令牌。"
						: "当前未启用密文存储，关闭或刷新页面后将无法再次查看，请立即保存。下方安装命令已填入该令牌。"}
				</p>
			</div>
			<Button
				iconOnly
				type="button"
				variant="ghost"
				size="sm"
				className="shrink-0"
				aria-label={dismissLabel}
				title={dismissLabel}
				onClick={onDismiss}
			>
				<X className="size-4" />
			</Button>
		</div>
	);
}
