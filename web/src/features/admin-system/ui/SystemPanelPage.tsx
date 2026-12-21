import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	iconProps,
	Segmented,
	type SegmentedItem,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@violet/ui";

import {
	Activity,
	ArchiveRestore,
	Database,
	FileDown,
	ScrollText,
	SquareTerminal,
	Wrench,
} from "lucide-react";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { AuditLogsTab } from "./AuditLogsTab";
import { BackupRestoreTab } from "./BackupRestoreTab";
import { DatabaseStatusTab } from "./DatabaseStatusTab";
import { DataExportTab } from "./DataExportTab";
import { RuntimeOverviewTab } from "./RuntimeOverviewTab";
import { SQLConsoleTab } from "./SQLConsoleTab";
import { DEFAULT_SYSTEM_SQL } from "./sql-templates";

/** 系统页的四个页签；地址上的 ?tab= 用同一组值。 */
export const SYSTEM_TABS = ["overview", "database", "maintain", "logs"] as const;
export type SystemTab = (typeof SYSTEM_TABS)[number];

/** 「维护」页签里的三件工具，用分段按钮切换。 */
type MaintainTool = "sql" | "export" | "backup";

const TAB_META: Record<SystemTab, { label: string; icon: ReactNode }> = {
	overview: { label: "运行状态", icon: <Activity {...iconProps(14)} /> },
	database: { label: "数据库", icon: <Database {...iconProps(14)} /> },
	maintain: { label: "维护", icon: <Wrench {...iconProps(14)} /> },
	logs: { label: "操作日志", icon: <ScrollText {...iconProps(14)} /> },
};

const maintainTools: SegmentedItem<MaintainTool>[] = [
	{
		value: "sql",
		label: (
			<>
				<SquareTerminal {...iconProps(14)} />
				SQL 控制台
			</>
		),
	},
	{
		value: "export",
		label: (
			<>
				<FileDown {...iconProps(14)} />
				数据导出
			</>
		),
	},
	{
		value: "backup",
		label: (
			<>
				<ArchiveRestore {...iconProps(14)} />
				备份与恢复
			</>
		),
	},
];

/**
 * 管理后台「系统」页：运行状态、数据库、维护、操作日志四个页签，各按权限出现。
 *
 * 只读诊断要 system:view，维护（SQL、导出、备份）要 system:manage，操作日志要 log:view；
 * 只有 log:view 的账号进来直接落在操作日志。`tab` 由路由的 ?tab= 传入，缺省时自己记。
 */
export function SystemPanelPage({
	tab,
	onTabChange,
}: {
	tab?: SystemTab;
	onTabChange?: (tab: SystemTab) => void;
} = {}) {
	const canView = useHasPermission("system:view");
	const canManage = useHasPermission("system:manage");
	const canAudit = useHasPermission("log:view");
	const { data: me } = useMe();
	const [localTab, setLocalTab] = useState<SystemTab>("overview");
	const [tool, setTool] = useState<MaintainTool>("sql");
	const sqlDraftRef = useRef(DEFAULT_SYSTEM_SQL);
	const selectedTab = tab ?? localTab;
	const selectTab = useCallback(
		(next: SystemTab) => {
			setLocalTab(next);
			onTabChange?.(next);
		},
		[onTabChange],
	);
	const handleSQLChange = useCallback((sql: string) => {
		sqlDraftRef.current = sql;
	}, []);
	const handleUseQuery = useCallback(
		(sql: string) => {
			sqlDraftRef.current = sql;
			setTool("sql");
			selectTab("maintain");
		},
		[selectTab],
	);
	const tabs = SYSTEM_TABS.filter((value) =>
		value === "overview" || value === "database"
			? canView
			: value === "maintain"
				? canManage
				: canAudit,
	);
	const activeTab = tabs.includes(selectedTab) ? selectedTab : (tabs[0] ?? "overview");

	if (tabs.length === 0) {
		return (
			<PageShell title="系统">
				<div className="text-muted-foreground flex flex-1 items-center justify-center py-20 text-sm">
					当前账号没有系统页权限
				</div>
			</PageShell>
		);
	}

	return (
		<Tabs
			value={activeTab}
			onValueChange={(next) => selectTab(next as SystemTab)}
			className="h-full min-w-0"
		>
			<PageShell
				title="系统"
				description="服务器、数据库与维护操作；维护页签里的操作需要单独的运维权限。"
				sticky={
					tabs.length > 1 ? (
						<div className="border-b border-edge-hairline">
							<TabsList aria-label="系统" className="-mb-px border-b-0">
								{tabs.map((value) => (
									<TabsTrigger key={value} value={value}>
										{TAB_META[value].icon}
										{TAB_META[value].label}
									</TabsTrigger>
								))}
							</TabsList>
						</div>
					) : undefined
				}
			>
				<TabsContent value={activeTab} className="min-w-0">
					<SystemPanelContent
						tab={activeTab}
						tool={tool}
						onToolChange={setTool}
						userId={me?.id ?? ""}
						canManage={canManage}
						sqlDraft={sqlDraftRef.current}
						onSQLChange={handleSQLChange}
						onUseQuery={handleUseQuery}
					/>
				</TabsContent>
			</PageShell>
		</Tabs>
	);
}

interface SystemPanelContentProps {
	tab: SystemTab;
	tool: MaintainTool;
	onToolChange: (tool: MaintainTool) => void;
	userId: string;
	canManage: boolean;
	sqlDraft: string;
	onSQLChange: (sql: string) => void;
	onUseQuery: (sql: string) => void;
}

function SystemPanelContent({
	tab,
	tool,
	onToolChange,
	userId,
	canManage,
	sqlDraft,
	onSQLChange,
	onUseQuery,
}: SystemPanelContentProps) {
	switch (tab) {
		case "overview":
			return <RuntimeOverviewTab userId={userId} />;
		case "database":
			return <DatabaseStatusTab onUseQuery={canManage ? onUseQuery : undefined} />;
		case "maintain":
			return (
				<div className="space-y-4 pt-5">
					<div className="overflow-x-auto pb-0.5">
						<Segmented
							aria-label="维护工具"
							value={tool}
							onValueChange={onToolChange}
							segments={maintainTools}
						/>
					</div>
					{tool === "sql" ? (
						<SQLConsoleTab initialSQL={sqlDraft} onSQLChange={onSQLChange} />
					) : tool === "export" ? (
						<DataExportTab />
					) : (
						<BackupRestoreTab />
					)}
				</div>
			);
		case "logs":
			return <AuditLogsTab />;
	}
}
