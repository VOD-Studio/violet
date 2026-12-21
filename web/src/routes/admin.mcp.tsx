import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePATs } from "@features/admin-mcp/api/queries";
import type { PATDTO, PATScope } from "@features/admin-mcp/model/types";
import { ClientConnectPanel } from "@features/admin-mcp/ui/ClientConnectPanel";
import { PATDialog } from "@features/admin-mcp/ui/PATDialog";
import { PATTable } from "@features/admin-mcp/ui/PATTable";
import { SettingsFrame } from "@features/admin-settings/ui/SettingsFrame";
import { SettingsSection } from "@features/admin-settings/ui/settings-fields";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { createFileRoute } from "@tanstack/react-router";
import { Button, iconProps } from "@violet/ui";
import { Plus } from "lucide-react";
import * as React from "react";

export const Route = createFileRoute("/admin/mcp")({
	component: AdminMCPPage,
});

function AdminMCPPage() {
	const { data: paged, isLoading, pagination } = usePagedQuery(usePATs);
	const tokens = paged?.data ?? [];
	const [dialogOpen, setDialogOpen] = React.useState(false);
	const [editingToken, setEditingToken] = React.useState<PATDTO | null>(null);
	// 刚创建或刚按需回显的明文令牌；收起或切换上下文后立即从内存清除
	const [revealed, setRevealed] = React.useState<{
		id: string;
		name: string;
		token: string;
		viewable: boolean;
	} | null>(null);
	// 接入区的 scope 上下文；null 表示展示全部 server
	const [activeScopes, setActiveScopes] = React.useState<readonly PATScope[] | null>(null);
	const [activeTokenId, setActiveTokenId] = React.useState<string | null>(null);
	const connectRef = React.useRef<HTMLDivElement>(null);
	const scrollToConnect = () =>
		connectRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
	const showToken = (token: PATDTO) => {
		setRevealed(
			token.token
				? {
						id: token.id,
						name: token.name,
						token: token.token,
						viewable: token.token_viewable,
					}
				: null,
		);
		setActiveTokenId(token.id);
		setActiveScopes(token.scopes);
		scrollToConnect();
	};

	return (
		<SettingsFrame>
			<PageShell title="MCP 接入" description="让 Claude Code 等客户端用令牌读写站点内容">
				<PermissionGuard permission="mcp:manage-tokens">
					<div className="space-y-8">
						<SettingsSection title="访问令牌" note="每个客户端一枚；吊销后立刻失效">
							<PATTable
								tokens={tokens}
								pagination={pagination}
								loading={isLoading}
								onConnect={(token) => {
									setRevealed(null);
									setActiveTokenId(token.id);
									setActiveScopes(token.scopes);
									scrollToConnect();
								}}
								onReveal={showToken}
								onEdit={(token) => {
									setRevealed(null);
									setEditingToken(token);
									setDialogOpen(true);
								}}
								onDeleted={(id) => {
									setRevealed((prev) => (prev?.id === id ? null : prev));
									if (activeTokenId === id) {
										setActiveTokenId(null);
										setActiveScopes(null);
									}
								}}
							/>
							<div className="pt-3">
								<Button
									size="sm"
									onClick={() => {
										setRevealed(null);
										setEditingToken(null);
										setDialogOpen(true);
									}}
								>
									<Plus {...iconProps(14)} />
									新建令牌
								</Button>
							</div>
						</SettingsSection>
						<div ref={connectRef} className="scroll-mt-6">
							<ClientConnectPanel
								token={revealed?.token ?? null}
								tokenName={revealed?.name ?? null}
								tokenViewable={revealed?.viewable ?? false}
								onDismissToken={() => setRevealed(null)}
								scopes={activeScopes}
							/>
						</div>
					</div>
				</PermissionGuard>

				<PATDialog
					open={dialogOpen}
					onOpenChange={setDialogOpen}
					token={editingToken}
					onCreated={(token) => {
						setDialogOpen(false);
						showToken(token);
					}}
					onUpdated={(token) => {
						setDialogOpen(false);
						setRevealed(null);
						if (activeTokenId === token.id) setActiveScopes(token.scopes);
					}}
				/>
			</PageShell>
		</SettingsFrame>
	);
}
