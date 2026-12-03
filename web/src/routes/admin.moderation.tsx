import { PageShell } from "@features/admin-layout/ui/PageShell";
import { BlacklistTab } from "@features/admin-moderation/ui/BlacklistTab";
import { ScenePoliciesTab } from "@features/admin-moderation/ui/ScenePoliciesTab";
import { TermsTab } from "@features/admin-moderation/ui/TermsTab";
import { TestSandboxTab } from "@features/admin-moderation/ui/TestSandboxTab";
import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@violet/ui";

/**
 * /admin/moderation - 全站内容风控：场景策略、敏感词与白名单、黑名单及试测沙箱。
 */
function AdminModerationPage() {
	return (
		<PageShell
			title="内容风控"
			description="统一管理全站敏感词库、白名单、广告特征正则、黑名单与各 UGC 场景处置策略。"
		>
			<Tabs defaultValue="policies" className="space-y-4">
				<TabsList>
					<TabsTrigger value="policies">场景策略</TabsTrigger>
					<TabsTrigger value="terms">词库与正则</TabsTrigger>
					<TabsTrigger value="blacklist">黑名单</TabsTrigger>
					<TabsTrigger value="sandbox">试测沙箱</TabsTrigger>
				</TabsList>
				<TabsContent value="policies">
					<ScenePoliciesTab />
				</TabsContent>
				<TabsContent value="terms">
					<TermsTab />
				</TabsContent>
				<TabsContent value="blacklist">
					<BlacklistTab />
				</TabsContent>
				<TabsContent value="sandbox">
					<TestSandboxTab />
				</TabsContent>
			</Tabs>
		</PageShell>
	);
}

export const Route = createFileRoute("/admin/moderation")({
	component: AdminModerationPage,
});
