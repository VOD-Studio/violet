import { PageShell } from "@features/admin-layout/ui/PageShell";
import { BlacklistTab } from "@features/admin-moderation/ui/BlacklistTab";
import { ScenePoliciesTab } from "@features/admin-moderation/ui/ScenePoliciesTab";
import { TermsTab } from "@features/admin-moderation/ui/TermsTab";
import { TestSandboxTab } from "@features/admin-moderation/ui/TestSandboxTab";
import { createFileRoute } from "@tanstack/react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@violet/ui";

/**
 * /admin/moderation - 已接入场景的策略、词库与黑名单管理及只读试测。
 */
function AdminModerationPage() {
	return (
		<PageShell
			title="内容风控"
			description="当前仅对文章评论、批注与回复生效（Comments only）。可配置词库、正则、外链与黑名单规则。"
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
