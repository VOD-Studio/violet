import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { iconProps, Segmented, type SegmentedItem } from "@violet/ui";

import {
	Activity,
	ArchiveRestore,
	Database,
	FileDown,
	ScrollText,
	SquareTerminal,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { BackupRestoreTab } from "./BackupRestoreTab";
import { DatabaseStatusTab } from "./DatabaseStatusTab";
import { DataExportTab } from "./DataExportTab";
import { RecentAuditLogsTab } from "./RecentAuditLogsTab";
import { RuntimeOverviewTab } from "./RuntimeOverviewTab";
import { SQLConsoleTab } from "./SQLConsoleTab";
import { DEFAULT_SYSTEM_SQL } from "./sql-templates";

type SystemPanelTab = "overview" | "database" | "sql" | "export" | "backup" | "logs";

const viewTabs: SegmentedItem<SystemPanelTab>[] = [
	{
		value: "overview",
		label: (
			<>
				<Activity {...iconProps(14)} />
				运行状态
			</>
		),
	},
	{
		value: "database",
		label: (
			<>
				<Database {...iconProps(14)} />
				数据库
			</>
		),
	},
];

const manageTabs: SegmentedItem<SystemPanelTab>[] = [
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

const auditTabs: SegmentedItem<SystemPanelTab>[] = [
	{
		value: "logs",
		label: (
			<>
				<ScrollText {...iconProps(14)} />
				操作日志
			</>
		),
	},
];

/** 管理后台系统面板，按权限展示只读诊断与高风险维护页签。 */
export function SystemPanelPage() {
	const canView = useHasPermission("system:view");
	const canManage = useHasPermission("system:manage");
	const canAudit = useHasPermission("log:view");
	const { data: me } = useMe();
	const [selectedTab, setSelectedTab] = useState<SystemPanelTab>("overview");
	const sqlDraftRef = useRef(DEFAULT_SYSTEM_SQL);
	const handleSQLChange = useCallback((sql: string) => {
		sqlDraftRef.current = sql;
	}, []);
	const handleUseQuery = useCallback((sql: string) => {
		sqlDraftRef.current = sql;
		setSelectedTab("sql");
	}, []);
	// 系统只读、运维、审计三种权限各自决定页签，只读账号看不到任何维护入口。
	// 本页路由要求 system:view 或 system:manage；只有 log:view 的账号走独立的操作日志页。
	const canOpenPage = canView || canManage;
	const tabs = [
		...(canView ? viewTabs : []),
		...(canManage ? manageTabs : []),
		...(canAudit && canOpenPage ? auditTabs : []),
	];
	const activeTab = tabs.some((tab) => tab.value === selectedTab)
		? selectedTab
		: (tabs[0]?.value ?? "overview");

	return (
		<PageShell
			title="系统"
			description="查看运行状态与操作记录；数据库维护按各自权限单独开放。"
			sticky={
				tabs.length > 0 ? (
					<div className="mt-3 overflow-x-auto pb-0.5">
						<Segmented
							value={activeTab}
							onValueChange={setSelectedTab}
							segments={tabs}
							size="default"
						/>
					</div>
				) : undefined
			}
		>
			{tabs.length === 0 ? (
				<div className="text-muted-foreground flex flex-1 items-center justify-center py-20 text-sm">
					当前账号没有系统页权限
				</div>
			) : (
				<SystemPanelContent
					tab={activeTab}
					userId={me?.id ?? ""}
					canManage={canManage}
					sqlDraft={sqlDraftRef.current}
					onSQLChange={handleSQLChange}
					onUseQuery={handleUseQuery}
				/>
			)}
		</PageShell>
	);
}

interface SystemPanelContentProps {
	tab: SystemPanelTab;
	userId: string;
	canManage: boolean;
	sqlDraft: string;
	onSQLChange: (sql: string) => void;
	onUseQuery: (sql: string) => void;
}

function SystemPanelContent({
	tab,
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
		case "sql":
			return <SQLConsoleTab initialSQL={sqlDraft} onSQLChange={onSQLChange} />;
		case "export":
			return <DataExportTab />;
		case "backup":
			return <BackupRestoreTab />;
		case "logs":
			return <RecentAuditLogsTab />;
	}
}
