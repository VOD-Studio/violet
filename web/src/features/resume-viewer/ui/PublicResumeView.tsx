import { downloadResumePDF } from "@entities/resume/api/client";
import { getResumeTemplateName, resumeErrorMessage } from "@entities/resume/model/helpers";
import type { PublicResumeDTO } from "@entities/resume/model/types";
import { ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import { ApiError } from "@shared/api/error";
import { Link } from "@tanstack/react-router";
import { Button, PageShell, Skeleton } from "@violet/ui";
import { ArrowRight, Download, Link2, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export interface PublicResumeViewProps {
	data?: PublicResumeDTO;
	isLoading: boolean;
	isError: boolean;
	error?: unknown;
	/** 后端 PDF 导出相对接口路径（如 /resume/pdf、/users/:username/resume/pdf 或 /resumes/shared/:token/pdf） */
	pdfEndpoint?: string;
	/** 可选页脚水印文本（来自公开脱敏配置或私密短链配置） */
	watermark?: string;
	/** 私密短链分享备注（非空时在左侧信息轨展示分享标记） */
	shareLabel?: string;
	/** 私密短链到期时间（RFC3339） */
	shareExpiresAt?: string | null;
	/** 找不到简历时的空态标题 */
	emptyTitle?: string;
	/** 找不到简历时的空态说明 */
	emptyDescription?: string;
}

/**
 * 公开简历展示页外壳（供 `/resume` 与 `/users/$username/resume` 复用）。
 *
 * 按 UED「公开页」画板布局：左侧 248px 吸顶作者与操作轨，右侧原尺寸多页 A4 白纸；
 * 未公开或未配置入口时呈现双纸叠影空态。
 */
export function PublicResumeView({
	data,
	isLoading,
	isError,
	error,
	pdfEndpoint,
	watermark,
	shareLabel,
	shareExpiresAt,
	emptyTitle = "这里还没有公开的简历",
	emptyDescription = "作者还没有公开主简历，或站点尚未指定默认展示的简历。",
}: PublicResumeViewProps) {
	const paperWrapRef = useRef<HTMLDivElement>(null);
	const [paperZoom, setPaperZoom] = useState(1);
	const [pageCount, setPageCount] = useState(1);
	const [downloadingPDF, setDownloadingPDF] = useState(false);

	const resumeId = data?.id;
	useEffect(() => {
		if (!resumeId) return;
		const el = paperWrapRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const update = () => {
			const w = el.clientWidth;
			if (!w) return;
			const next = Math.min(1, Math.max(0.42, w / 794));
			setPaperZoom(Math.round(next * 1000) / 1000);
		};
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, [resumeId]);

	if (isLoading) {
		return (
			<PageShell className="max-w-280 py-10">
				<div className="grid grid-cols-1 gap-12 lg:grid-cols-[248px_minmax(0,794px)] lg:justify-center">
					<div className="space-y-4">
						<Skeleton className="h-12 w-48" />
						<Skeleton className="h-28 w-full" />
						<Skeleton className="h-10 w-full" />
					</div>
					<Skeleton className="h-220 w-full max-w-[794px]" />
				</div>
			</PageShell>
		);
	}

	if (isError || !data) {
		const isNotFound = error instanceof ApiError && error.status === 404;
		return (
			<PageShell className="max-w-xl py-24 text-center">
				<div
					aria-hidden="true"
					className="rp-sheet-surface relative mx-auto mb-8 h-[186px] w-33 -rotate-3 rounded-[3px]"
				>
					<span className="rp-sheet-surface absolute -right-3.5 -bottom-3 -z-10 h-[186px] w-33 rotate-6 rounded-[3px]" />
				</div>
				<h1 className="font-semibold text-2xl">
					{isNotFound ? emptyTitle : "简历加载失败"}
				</h1>
				<p className="mt-2.5 text-sm text-muted-foreground">
					{isNotFound ? emptyDescription : "服务暂时不可用，请稍后重试。"}
				</p>
				<div className="mt-7">
					<Button variant="secondary" asChild>
						<Link to="/">回到首页</Link>
					</Button>
				</div>
			</PageShell>
		);
	}

	const ownerDisplay =
		data.owner.display_name || data.owner.username || data.document.basics.name;
	const updatedLabel = data.published_at
		? new Date(data.published_at).toLocaleDateString("zh-CN").replace(/\//g, ".")
		: new Date(data.updated_at).toLocaleDateString("zh-CN").replace(/\//g, ".");

	const handleDownloadPDF = async () => {
		if (!pdfEndpoint) {
			window.print();
			return;
		}
		setDownloadingPDF(true);
		try {
			const fallbackName = `${(data.document.basics.name || data.title || "resume").replace(/[\\/:*?"<>|]/g, "_")}.pdf`;
			const res = await downloadResumePDF(pdfEndpoint, fallbackName);
			toast.success(`已导出 PDF（${res.pageCount} 页）`);
		} catch (err) {
			if (err instanceof ApiError && err.status === 503) {
				toast.error("服务端 PDF 渲染暂未启用或繁忙，可使用下方「浏览器打印」另存为 PDF");
			} else {
				toast.error(resumeErrorMessage(err, "导出 PDF 失败，请稍后重试"));
			}
		} finally {
			setDownloadingPDF(false);
		}
	};

	const handleCopyLink = async () => {
		try {
			await navigator.clipboard.writeText(window.location.href);
			toast.success("链接已复制");
		} catch {
			toast.error("复制链接失败");
		}
	};

	return (
		<PageShell className="max-w-280 py-10 print:max-w-none print:p-0">
			<div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[248px_minmax(0,794px)] lg:justify-center lg:gap-12 print:block">
				{/* 左侧吸顶信息与操作轨 */}
				<aside
					aria-label="简历信息"
					className="flex flex-wrap items-center gap-5 lg:sticky lg:top-24 lg:flex-col lg:items-stretch print:hidden"
				>
					{data.owner.username ? (
						<Link
							to="/users/$username"
							params={{ username: data.owner.username }}
							className="flex items-center gap-3 transition-opacity hover:opacity-85"
						>
							{data.owner.avatar_url ? (
								<img
									src={data.owner.avatar_url}
									alt=""
									className="size-12 rounded-full object-cover ring-2 ring-card"
								/>
							) : (
								<span className="inline-flex size-12 items-center justify-center rounded-full bg-muted font-semibold text-base">
									{ownerDisplay.slice(0, 1)}
								</span>
							)}
							<div className="min-w-0">
								<p className="truncate font-semibold text-base leading-tight">
									{ownerDisplay}
								</p>
								<p className="truncate font-mono text-xs text-muted-foreground">
									@{data.owner.username}
								</p>
							</div>
						</Link>
					) : (
						<div>
							<p className="font-semibold text-base">{ownerDisplay}</p>
						</div>
					)}

					<div className="hidden flex-col gap-1.5 border-y border-border/70 py-3.5 text-xs text-muted-foreground lg:flex">
						<div className="flex justify-between gap-2">
							<span>更新于</span>
							<span className="font-mono text-foreground">{updatedLabel}</span>
						</div>
						<div className="flex justify-between gap-2">
							<span>模板</span>
							<span className="text-foreground">
								{getResumeTemplateName(data.template_id)}
							</span>
						</div>
						<div className="flex justify-between gap-2">
							<span>纸张</span>
							<span className="font-mono text-foreground">
								{data.theme_config.paper_size || "A4"} · {pageCount} 页
							</span>
						</div>
						{shareLabel && (
							<div className="flex justify-between gap-2">
								<span>分享对象</span>
								<span className="truncate text-foreground">{shareLabel}</span>
							</div>
						)}
						{shareExpiresAt && (
							<div className="flex justify-between gap-2">
								<span>有效期至</span>
								<span className="font-mono text-foreground">
									{new Date(shareExpiresAt)
										.toLocaleDateString("zh-CN")
										.replace(/\//g, ".")}
								</span>
							</div>
						)}
					</div>

					<div className="ml-auto flex gap-2 lg:ml-0 lg:flex-col">
						{data.allow_pdf && (
							<>
								<Button
									className="lg:w-full"
									disabled={downloadingPDF}
									onClick={() => void handleDownloadPDF()}
								>
									<Download className="size-4" />
									{downloadingPDF ? "正在生成 PDF..." : "导出 PDF"}
								</Button>
								<Button
									variant="secondary"
									size="sm"
									className="lg:w-full"
									onClick={() => {
										window.print();
									}}
								>
									<Printer className="size-4" />
									浏览器打印
								</Button>
							</>
						)}
						<Button
							variant="secondary"
							size="sm"
							className="lg:w-full"
							onClick={handleCopyLink}
						>
							<Link2 className="size-4" />
							复制链接
						</Button>
					</div>

					{data.owner.username && (
						<Link
							to="/users/$username"
							params={{ username: data.owner.username }}
							className="hidden items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground lg:inline-flex"
						>
							<span>查看 {ownerDisplay} 的主页</span>
							<ArrowRight className="size-3.5" />
						</Link>
					)}
				</aside>

				{/* 右侧 A4 纸面 */}
				<div ref={paperWrapRef} className="min-w-0">
					<div className="flex justify-center">
						<ResumePaper
							document={data.document}
							templateId={data.template_id}
							themeConfig={data.theme_config}
							locale={data.locale}
							watermark={watermark}
							zoom={paperZoom}
							gap={28}
							onPaginationChange={(info) => {
								if (info.count !== pageCount) setPageCount(info.count);
							}}
						/>
					</div>
					<p className="mt-4 text-center font-mono text-xs text-muted-foreground print:hidden">
						{typeof window !== "undefined" ? window.location.pathname : "/resume"}
					</p>
				</div>
			</div>
		</PageShell>
	);
}
