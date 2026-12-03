import {
	useAdminPublicResumes,
	useAdminResumeSettings,
	useAdminUnpublishResume,
	useUpdateAdminResumeSettings,
} from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeAdminPublicDTO } from "@entities/resume/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Card,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Input,
	Skeleton,
} from "@violet/ui";
import { ExternalLink, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/**
 * 后台简历治理页（/admin/resumes）。
 *
 * - `resume:view`：查看站点默认 `/resume` 绑定、单用户配额与全站公开主简历列表；
 * - `resume:manage`：更新治理配置、紧急下架违规公开简历（写审计日志）。
 */
export function AdminResumesPage() {
	const canView = useHasPermission("resume:view");
	const canManage = useHasPermission("resume:manage");

	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const settingsQuery = useAdminResumeSettings(canView);
	const publicQuery = useAdminPublicResumes(
		{ page, limit: 20, q: search.trim() || undefined },
		canView,
	);
	const updateSettingsMutation = useUpdateAdminResumeSettings();
	const unpublishMutation = useAdminUnpublishResume();

	const [defaultUsername, setDefaultUsername] = useState("");
	const [maxPerUser, setMaxPerUser] = useState(10);
	const [unpublishTarget, setUnpublishTarget] = useState<ResumeAdminPublicDTO | null>(null);
	const [unpublishReason, setUnpublishReason] = useState("");

	useEffect(() => {
		if (!settingsQuery.data) return;
		setDefaultUsername(settingsQuery.data.default_username);
		setMaxPerUser(settingsQuery.data.max_per_user);
	}, [settingsQuery.data]);

	if (!canView) {
		return <Empty title="无权访问简历治理" description="当前账号缺少 resume:view 权限。" />;
	}

	const handleSaveSettings = async () => {
		try {
			await updateSettingsMutation.mutateAsync({
				default_username: defaultUsername.trim(),
				max_per_user: maxPerUser,
			});
			toast.success("简历治理配置已保存");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "保存配置失败"));
		}
	};

	const handleConfirmUnpublish = async () => {
		if (!unpublishTarget) return;
		try {
			await unpublishMutation.mutateAsync({
				id: unpublishTarget.id,
				reason: unpublishReason.trim(),
			});
			toast.success(`已下架公开简历「${unpublishTarget.title}」`);
			setUnpublishTarget(null);
			setUnpublishReason("");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "下架失败"));
		}
	};

	const items = publicQuery.data?.data ?? [];
	const total = publicQuery.data?.pagination?.total ?? 0;

	return (
		<div className="space-y-6">
			<Card className="space-y-4 p-5">
				<h2 className="font-semibold text-base">站点默认入口与配额配置</h2>
				{settingsQuery.isLoading ? (
					<Skeleton className="h-24 w-full" />
				) : (
					<div className="grid gap-4 md:grid-cols-2">
						<div className="space-y-1.5">
							<label
								htmlFor="resume-default-username"
								className="text-sm font-medium"
							>
								站点 /resume 绑定用户名
							</label>
							<Input
								id="resume-default-username"
								placeholder="留空表示 /resume 未绑定"
								disabled={!canManage}
								value={defaultUsername}
								onChange={(e) => setDefaultUsername(e.target.value)}
							/>
							<p className="text-xs text-muted-foreground">
								访问 /resume 时自动展示该用户的公开主简历。
							</p>
						</div>

						<div className="space-y-1.5">
							<label htmlFor="resume-max-per-user" className="text-sm font-medium">
								单用户最大简历份数（1–100）
							</label>
							<Input
								id="resume-max-per-user"
								type="number"
								min={1}
								max={100}
								disabled={!canManage}
								value={maxPerUser}
								onChange={(e) => setMaxPerUser(Number(e.target.value))}
							/>
						</div>
					</div>
				)}
				{canManage && (
					<div className="flex justify-end">
						<Button
							size="sm"
							disabled={updateSettingsMutation.isPending}
							onClick={handleSaveSettings}
						>
							{updateSettingsMutation.isPending ? "保存中..." : "保存配置"}
						</Button>
					</div>
				)}
			</Card>

			<Card className="space-y-4 p-5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div>
						<h2 className="font-semibold text-base">全站公开主简历（{total}）</h2>
						<p className="text-xs text-muted-foreground">
							仅列出当前对外可见的公开主简历，不含用户的私密草稿。
						</p>
					</div>
					<Input
						className="max-w-64"
						placeholder="搜索简历标题或用户名..."
						value={search}
						onChange={(e) => {
							setSearch(e.target.value);
							setPage(1);
						}}
					/>
				</div>

				{publicQuery.isLoading ? (
					<Skeleton className="h-40 w-full" />
				) : items.length === 0 ? (
					<Empty title="暂无公开主简历" description="目前还没有用户公开主简历。" />
				) : (
					<div className="divide-y rounded-lg border">
						{items.map((item) => (
							<div
								key={item.id}
								className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
							>
								<div className="min-w-0 space-y-1">
									<div className="flex items-center gap-2">
										<span className="font-medium text-sm">{item.title}</span>
										<Badge tone="neutral" className="font-mono text-[11px]">
											{item.locale}
										</Badge>
									</div>
									<p className="text-xs text-muted-foreground">
										作者：{item.owner.display_name || item.owner.username} (@
										{item.owner.username})
										{item.published_at
											? ` · 发布于 ${new Date(item.published_at).toLocaleString("zh-CN")}`
											: ""}
									</p>
								</div>
								<div className="flex items-center gap-2">
									{item.owner.username && (
										<Button variant="ghost" size="sm" asChild>
											<Link
												to="/users/$username/resume"
												params={{ username: item.owner.username }}
											>
												<ExternalLink className="size-3.5" />
												查看
											</Link>
										</Button>
									)}
									{canManage && (
										<Button
											variant="destructive"
											size="sm"
											onClick={() => setUnpublishTarget(item)}
										>
											<ShieldAlert className="size-3.5" />
											下架
										</Button>
									)}
								</div>
							</div>
						))}
					</div>
				)}
			</Card>

			<Dialog
				open={Boolean(unpublishTarget)}
				onOpenChange={(open) => {
					if (!open) setUnpublishTarget(null);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>紧急下架公开简历</DialogTitle>
						<DialogDescription>
							下架后将清除「{unpublishTarget?.title}
							」的发布态与公开主简历标记，并写入操作审计日志。
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-1.5 py-2">
						<label htmlFor="unpublish-reason" className="text-sm font-medium">
							下架原因（记入审计日志）
						</label>
						<Input
							id="unpublish-reason"
							placeholder="例如：包含违规推广或隐私泄露风险"
							value={unpublishReason}
							onChange={(e) => setUnpublishReason(e.target.value)}
						/>
					</div>
					<DialogFooter>
						<Button variant="secondary" onClick={() => setUnpublishTarget(null)}>
							取消
						</Button>
						<Button
							variant="destructive"
							disabled={unpublishMutation.isPending}
							onClick={handleConfirmUnpublish}
						>
							{unpublishMutation.isPending ? "处理中..." : "确认下架"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
