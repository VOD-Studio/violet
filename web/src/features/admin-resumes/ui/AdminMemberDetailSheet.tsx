import { useAdminResumeMemberDetail } from "@entities/resume/api/queries";
import { getResumeTemplateName, resumeErrorMessage } from "@entities/resume/model/helpers";
import type { ResumeAdminMemberShareMetaDTO } from "@entities/resume/model/types";
import { Link } from "@tanstack/react-router";
import {
	Avatar,
	Badge,
	Button,
	Sheet,
	SheetBody,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	Skeleton,
} from "@violet/ui";
import { ExternalLink, Link2, Lock, ShieldAlert, X } from "lucide-react";

/** 后台成员详情抽屉属性 */
export interface AdminMemberDetailSheetProps {
	/** 当前选中的成员 UUID；为 `null` 时抽屉关闭 */
	userId: string | null;
	/** 站点 `/resume` 快捷入口当前绑定的用户名（用于标注 `/resume` 徽标） */
	siteDefaultUsername: string;
	/** 当前管理员是否具备 `resume:manage` 权限 */
	canManage: boolean;
	/** 关闭抽屉回调 */
	onClose: () => void;
	/** 点击底栏「下架公开简历」时回调，交由父组件弹出下架原因确认框 */
	onRequestUnpublish: (target: { id: string; title: string; activeShareCount: number }) => void;
}

/**
 * 后台成员简历治理右侧抽屉（对齐 UED `AdminResumesMember`）。
 *
 * 严格遵循后台隐私边界：只展示简历标题、发布状态与私密短链只读统计，
 * 绝不拉取或展示成员的工作稿与正文内容，也不提供单独吊销私密短链入口。
 */
export function AdminMemberDetailSheet({
	userId,
	siteDefaultUsername,
	canManage,
	onClose,
	onRequestUnpublish,
}: AdminMemberDetailSheetProps) {
	const detailQuery = useAdminResumeMemberDetail(userId, Boolean(userId));
	const detail = detailQuery.data;
	const primaryResume = detail?.resumes.find((r) => r.is_primary_public) ?? null;
	const isSiteDefault =
		Boolean(siteDefaultUsername) && detail?.owner.username === siteDefaultUsername;

	const ownerDisplayName = detail?.owner.display_name || detail?.owner.username || "成员";

	return (
		<Sheet
			open={Boolean(userId)}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<SheetContent side="right" size="lg" contentKey={userId ?? undefined}>
				<SheetHeader>
					{detailQuery.isLoading ? (
						<div className="flex items-center gap-3">
							<Skeleton className="size-9 rounded-full" />
							<div className="space-y-1.5">
								<Skeleton className="h-4 w-28" />
								<Skeleton className="h-3 w-20" />
							</div>
						</div>
					) : (
						<div className="flex min-w-0 items-center gap-3 pr-8">
							<Avatar
								size={40}
								src={detail?.owner.avatar_url || undefined}
								name={ownerDisplayName}
								alt={ownerDisplayName}
							/>
							<div className="min-w-0">
								<SheetTitle>{ownerDisplayName}</SheetTitle>
								<SheetDescription className="font-mono text-xs">
									{detail?.owner.username
										? `@${detail.owner.username}`
										: "成员简历详情"}
								</SheetDescription>
							</div>
						</div>
					)}
				</SheetHeader>

				<SheetBody className="space-y-6">
					{detailQuery.isLoading ? (
						<div className="space-y-4">
							<Skeleton className="h-28 w-full rounded-xl" />
							<Skeleton className="h-32 w-full rounded-xl" />
							<Skeleton className="h-32 w-full rounded-xl" />
						</div>
					) : detailQuery.isError || !detail ? (
						<div className="rounded-xl bg-destructive/10 p-4 text-xs text-destructive">
							{resumeErrorMessage(detailQuery.error, "加载成员简历详情失败")}
						</div>
					) : (
						<>
							{/* 1. 公开主简历卡片 */}
							<section className="space-y-2.5">
								<h3 className="font-medium text-xs text-muted-foreground">
									公开主简历
								</h3>
								{primaryResume ? (
									<div className="rounded-xl bg-muted/50 p-4 ring-1 ring-border/60">
										<div className="flex flex-wrap items-center gap-2">
											<span className="font-semibold text-sm text-foreground">
												{primaryResume.title}
											</span>
											{isSiteDefault && (
												<Badge
													tone="accent"
													className="font-mono text-[11px]"
												>
													/resume
												</Badge>
											)}
										</div>
										<p className="mt-1 text-xs text-muted-foreground">
											{getResumeTemplateName(primaryResume.template_id)}
											{primaryResume.published_at
												? ` · ${formatShortDate(primaryResume.published_at)} 发布`
												: ""}
											{" · "}
											{primaryResume.public_allow_pdf
												? "PDF 下载开启"
												: "仅在线浏览"}
										</p>
										{detail.owner.username && (
											<div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-2.5">
												<Link
													to="/users/$username/resume"
													params={{ username: detail.owner.username }}
													target="_blank"
													rel="noopener noreferrer"
													className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground transition-colors hover:text-primary"
												>
													<ExternalLink className="size-3.5" />
													查看公开页
												</Link>
												<span className="truncate font-mono text-xs text-muted-foreground">
													/users/{detail.owner.username}/resume
												</span>
											</div>
										)}
									</div>
								) : (
									<p className="rounded-xl border border-dashed border-border/70 px-4 py-3 text-xs text-muted-foreground">
										当前没有公开中的主简历。
									</p>
								)}
							</section>

							{/* 2. 全部简历元数据（只看标题与状态，不含正文） */}
							<section className="space-y-2.5">
								<div className="flex items-baseline justify-between">
									<h3 className="font-medium text-xs text-muted-foreground">
										全部简历
									</h3>
									<span className="font-mono text-xs text-muted-foreground">
										{detail.resumes.length} / {detail.max_per_user}
									</span>
								</div>
								{detail.resumes.length === 0 ? (
									<p className="text-xs text-muted-foreground">
										该成员尚未创建简历。
									</p>
								) : (
									<div className="divide-y divide-border/60 rounded-xl ring-1 ring-border/60">
										{detail.resumes.map((r) => (
											<div
												key={r.id}
												className="flex items-center justify-between gap-3 px-3.5 py-2.5"
											>
												<span className="min-w-0 flex-1 truncate font-medium text-sm text-foreground">
													{r.title}
												</span>
												<div className="flex shrink-0 items-center gap-2">
													{r.is_primary_public ? (
														<Badge tone="accent">公开主简历</Badge>
													) : r.is_published ? (
														<Badge tone="neutral">已发布</Badge>
													) : (
														<Badge tone="off">仅工作稿</Badge>
													)}
													<span className="w-11 text-right font-mono text-xs text-muted-foreground">
														{formatMonthDay(r.updated_at)}
													</span>
												</div>
											</div>
										))}
									</div>
								)}
							</section>

							{/* 3. 私密链接只读统计 */}
							<section className="space-y-2.5">
								<div className="flex items-baseline justify-between">
									<h3 className="font-medium text-xs text-muted-foreground">
										私密链接
									</h3>
									<span className="font-mono text-xs text-muted-foreground">
										{detail.active_share_count} 条有效
									</span>
								</div>
								{detail.share_links.length === 0 ? (
									<p className="text-xs text-muted-foreground">
										该成员暂无私密分享链接。
									</p>
								) : (
									<div className="divide-y divide-border/60 rounded-xl ring-1 ring-border/60">
										{detail.share_links.map((lk) => (
											<MemberShareMetaRow key={lk.id} link={lk} />
										))}
									</div>
								)}
								<p className="text-xs leading-relaxed text-muted-foreground">
									后台不能单独吊销链接；下架公开主简历时，该简历名下全部私密链接一并停用，恢复公开不会自动恢复链接。
								</p>
							</section>
						</>
					)}
				</SheetBody>

				{canManage && primaryResume && (
					<SheetFooter className="items-center justify-between">
						<span className="text-xs text-muted-foreground">
							{detail && detail.active_share_count > 0
								? `下架会同时停用 ${detail.active_share_count} 条私密链接`
								: "下架后公开页立即停用"}
						</span>
						<Button
							size="sm"
							variant="destructive"
							onClick={() =>
								onRequestUnpublish({
									id: primaryResume.id,
									title: primaryResume.title,
									activeShareCount: detail?.active_share_count ?? 0,
								})
							}
						>
							<ShieldAlert className="size-3.5" />
							下架公开简历
						</Button>
					</SheetFooter>
				)}
			</SheetContent>
		</Sheet>
	);
}

/** 抽屉中的单条只读私密短链统计行 */
function MemberShareMetaRow({ link }: { link: ResumeAdminMemberShareMetaDTO }) {
	const metaParts: string[] = [];
	if (link.has_passcode) metaParts.push("访问码");
	if (link.expires_at) {
		metaParts.push(`${formatMonthDay(link.expires_at)}到期`);
	} else {
		metaParts.push("不过期");
	}
	if (!link.allow_pdf) metaParts.push("不可下载");
	metaParts.push(`${link.view_count} 浏览`);
	if (link.download_count > 0 || link.allow_pdf) {
		metaParts.push(`${link.download_count} 下载`);
	}

	return (
		<div className="flex items-start gap-3 px-3.5 py-2.5">
			<span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
				{!link.is_active ? (
					<X className="size-3.5" />
				) : link.has_passcode ? (
					<Lock className="size-3.5" />
				) : (
					<Link2 className="size-3.5" />
				)}
			</span>
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium text-sm text-foreground">
					{link.label || "未命名私密链接"}
				</p>
				<p className="truncate font-mono text-xs text-muted-foreground">
					/r/{link.token_preview}
				</p>
				<p className="mt-0.5 text-xs text-muted-foreground">{metaParts.join(" · ")}</p>
			</div>
			<span className="shrink-0">
				{link.is_active ? (
					<Badge tone="ok">有效</Badge>
				) : link.revoked_at ? (
					<Badge tone="off">已停用</Badge>
				) : (
					<Badge tone="warning">已过期</Badge>
				)}
			</span>
		</div>
	);
}

function formatMonthDay(iso?: string | null): string {
	if (!iso) return "—";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "—";
	return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function formatShortDate(iso?: string | null): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
}
