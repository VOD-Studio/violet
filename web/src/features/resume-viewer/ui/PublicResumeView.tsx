import type { PublicResumeDTO } from "@entities/resume/model/types";
import { ResumeDocumentView } from "@entities/resume/ui/ResumeDocumentView";
import { ApiError } from "@shared/api/error";
import { Link } from "@tanstack/react-router";
import { Button, Empty, PageShell, Skeleton } from "@violet/ui";
import { ArrowLeft, Printer, User } from "lucide-react";

export interface PublicResumeViewProps {
	data?: PublicResumeDTO;
	isLoading: boolean;
	isError: boolean;
	error?: unknown;
	/** 找不到简历时的空态标题 */
	emptyTitle?: string;
	/** 找不到简历时的空态说明 */
	emptyDescription?: string;
}

/**
 * 公开简历展示页外壳（供 `/resume` 与 `/users/$username/resume` 复用）。
 *
 * 复用单一真相源 `ResumeDocumentView`，深色主题下仍保持亮色白纸阅读与打印体验。
 */
export function PublicResumeView({
	data,
	isLoading,
	isError,
	error,
	emptyTitle = "暂无公开简历",
	emptyDescription = "该入口尚未配置或尚未发布公开主简历。",
}: PublicResumeViewProps) {
	if (isLoading) {
		return (
			<PageShell className="max-w-4xl space-y-4">
				<Skeleton className="h-10 w-48" />
				<Skeleton className="h-160 w-full" />
			</PageShell>
		);
	}

	if (isError || !data) {
		const isNotFound = error instanceof ApiError && error.status === 404;
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty
					title={isNotFound ? emptyTitle : "简历加载失败"}
					description={isNotFound ? emptyDescription : "服务暂时不可用，请稍后重试。"}
					action={
						<Button variant="secondary" asChild>
							<Link to="/">
								<ArrowLeft className="size-4" />
								返回首页
							</Link>
						</Button>
					}
				/>
			</PageShell>
		);
	}

	return (
		<PageShell className="max-w-4xl space-y-5">
			<div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
				<div className="flex items-center gap-2 text-sm text-muted-foreground">
					{data.owner.username && (
						<Button variant="ghost" size="sm" asChild>
							<Link to="/users/$username" params={{ username: data.owner.username }}>
								<User className="size-4" />
								{data.owner.display_name || data.owner.username} 的主页
							</Link>
						</Button>
					)}
					{data.published_at && (
						<span className="font-mono text-xs">
							更新于 {new Date(data.published_at).toLocaleDateString("zh-CN")}
						</span>
					)}
				</div>

				{data.allow_pdf && (
					<Button
						size="sm"
						variant="secondary"
						onClick={() => {
							window.print();
						}}
					>
						<Printer className="size-4" />
						打印 / 另存为 PDF
					</Button>
				)}
			</div>

			<div className="overflow-x-auto pb-8 print:overflow-visible print:pb-0">
				<ResumeDocumentView
					document={data.document}
					templateId={data.template_id}
					themeConfig={data.theme_config}
					locale={data.locale}
				/>
			</div>
		</PageShell>
	);
}
