import { type ConfigContext, MCP_CLIENTS } from "@features/admin-mcp/model/clients";
import {
	defaultEnabledServerKeys,
	MCP_SERVERS,
	modulesForScopes,
	serversForScopes,
} from "@features/admin-mcp/model/types";
import { ClientInstallView } from "@features/admin-mcp/ui/ClientInstallView";
import { Disclosure } from "@shared/ui/disclosure";
import { CopyableValue, Field, SettingsSection } from "@shared/ui/settings-form";
import { Alert, iconProps, Segmented, ToggleGroup, ToggleGroupItem } from "@violet/ui";
import { Globe } from "lucide-react";
import * as React from "react";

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
	const unlockedModules = React.useMemo(
		() => (scopes ? modulesForScopes(scopes) : null),
		[scopes],
	);
	const availKey = available.map((s) => s.key).join(",");

	// 统一入口已含公开阅读资源，有鉴权入口时默认只勾选一条统一配置；scopes 上下文变化时重置
	const [enabled, setEnabled] = React.useState<ReadonlySet<string>>(() =>
		defaultEnabledServerKeys(available),
	);
	const [prevAvailKey, setPrevAvailKey] = React.useState(availKey);
	if (prevAvailKey !== availKey) {
		setPrevAvailKey(availKey);
		setEnabled(defaultEnabledServerKeys(available));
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

	const serverDescription =
		unlockedModules === null
			? "统一入口按令牌权限自动暴露对应模块与公开阅读，只需添加一条；标着「公开」的用于无令牌匿名只读"
			: unlockedModules.length > 0
				? `当前令牌已启用：${unlockedModules.map((m) => m.label).join("、")}（统一入口已含公开阅读，无需重复添加）`
				: "当前令牌不含 MCP 模块权限；可使用下方匿名公开只读通道";

	return (
		<SettingsSection
			title="客户端接入"
			note="只需配置一条统一入口，后端按令牌权限自动裁剪可用工具"
		>
			{showBanner ? (
				<TokenBanner
					token={token}
					tokenName={tokenName ?? undefined}
					viewable={tokenViewable}
					onDismiss={dismissBanner}
				/>
			) : null}

			<Field label="包含的 server" description={serverDescription}>
				<ToggleGroup
					type="multiple"
					aria-label="包含的 server"
					value={available.filter((s) => enabled.has(s.key)).map((s) => s.key)}
					onValueChange={(keys) => setEnabled(new Set(keys))}
					variant="bare"
					className="flex-wrap"
				>
					{available.map((s) => (
						<ToggleGroupItem
							key={s.key}
							value={s.key}
							title={
								s.anonymous
									? `${s.description}（公开·无需令牌）`
									: `${s.description}（${s.scopes.join(", ")}）`
							}
						>
							{s.label}
							{s.anonymous ? (
								<span className="ml-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
									<Globe {...iconProps(12)} />
									公开
								</span>
							) : null}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</Field>

			<div className="flex flex-col gap-4 pt-3 md:flex-row">
				<Segmented
					aria-label="客户端"
					orientation="vertical"
					className="shrink-0 md:w-44"
					value={client.key}
					onValueChange={setClientKey}
					segments={MCP_CLIENTS.map((c) => {
						const Icon = c.icon;
						return { value: c.key, label: c.label, icon: <Icon {...iconProps(16)} /> };
					})}
				/>

				<div className="min-w-0 flex-1 space-y-3">
					<h4 className="text-sm font-medium">{client.label}</h4>
					{activeServers.length === 0 ? (
						<p className="text-sm text-muted-foreground">至少启用一个 server。</p>
					) : (
						<>
							<ClientInstallView view={primary} />
							{showFallback ? (
								<Disclosure summary="备选安装方式">
									<ClientInstallView view={fallback} />
								</Disclosure>
							) : null}
						</>
					)}
				</div>
			</div>
		</SettingsSection>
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
	const dismissLabel = viewable ? "收起明文" : "我已保存，关闭提示";
	return (
		<Alert
			tone={viewable ? "info" : "warning"}
			title={
				viewable
					? tokenName
						? `令牌「${tokenName}」`
						: "当前令牌"
					: "令牌已创建，仅此一次完整显示"
			}
			description={
				<div className="space-y-1.5">
					<CopyableValue
						value={token}
						aria-label="令牌"
						copyLabel="复制令牌"
						copiedToast="令牌已复制"
					/>
					<p>
						{viewable
							? "凭据已加密保存，收起后随时可在列表中重新查看。下方安装命令已填入该令牌。"
							: "当前未启用密文存储，关闭或刷新页面后将无法再次查看，请立即保存。下方安装命令已填入该令牌。"}
					</p>
				</div>
			}
			action={{ label: dismissLabel, onClick: onDismiss }}
		/>
	);
}
