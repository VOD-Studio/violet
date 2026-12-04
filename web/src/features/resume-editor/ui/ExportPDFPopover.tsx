import { Button, Popover, PopoverContent, PopoverTrigger } from "@violet/ui";
import { Download, FileJson, FileText, Loader2, Printer } from "lucide-react";
import { useEffect, useState } from "react";

/** 导出 PDF 弹层属性 */
export interface ExportPDFPopoverProps {
	/** 纸张规格（如 A4 / Letter） */
	paperSize: string;
	/** 当前实时分页页数 */
	pageCount: number;
	/** 当前排版模板中文名 */
	templateName: string;
	/** 是否已有发布版快照（未发布时禁用发布版选项） */
	isPublished: boolean;
	/** 工作稿是否存在尚未发布的修改 */
	hasUnpublished: boolean;
	/** 是否正在由服务端渲染 PDF */
	exportingPDF: boolean;
	/** 触发服务端 PDF 导出回调 */
	onExportPDF: (target: "draft" | "published") => Promise<void>;
	/** 触发 Schema v1 JSON 备份导出回调 */
	onExportJSON: (target: "draft" | "published") => Promise<void>;
}

/**
 * 编辑器顶栏「导出 PDF」弹层（对齐 UED `ResumeEditorExport`）。
 *
 * - 提供「工作稿」与「发布版」两张单选卡片，明确区分仅自己可见与对外一致版本；
 * - 主按钮调用服务端无头 Chromium 渲染矢量 PDF，底部保留浏览器打印与 JSON 备份兜底入口。
 */
export function ExportPDFPopover({
	paperSize,
	pageCount,
	templateName,
	isPublished,
	hasUnpublished,
	exportingPDF,
	onExportPDF,
	onExportJSON,
}: ExportPDFPopoverProps) {
	const [open, setOpen] = useState(false);
	const [target, setTarget] = useState<"draft" | "published">(
		hasUnpublished || !isPublished ? "draft" : "published",
	);

	// 当未发布状态变化且当前选中了不可用的发布版时自动回退到工作稿
	useEffect(() => {
		if (!isPublished && target === "published") {
			setTarget("draft");
		}
	}, [isPublished, target]);

	const handleSubmit = async () => {
		await onExportPDF(target);
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-expanded={open}
					className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all ${
						open
							? "bg-card text-foreground shadow-sm ring-1 ring-border"
							: "text-muted-foreground hover:bg-muted hover:text-foreground"
					}`}
				>
					<Download className="size-3.5" />
					导出
				</button>
			</PopoverTrigger>

			<PopoverContent align="end" className="w-84 space-y-3 p-4">
				<div className="flex items-baseline justify-between gap-2">
					<span className="font-semibold text-sm text-foreground">导出 PDF</span>
					<span className="font-mono text-xs text-muted-foreground">
						{paperSize || "A4"} · {pageCount} 页 · {templateName}
					</span>
				</div>

				{/* 版本单选卡片组：工作稿 / 发布版 */}
				<div role="radiogroup" aria-label="选择导出版本" className="space-y-2">
					<ExportTargetCard
						selected={target === "draft"}
						disabled={exportingPDF}
						badge="草稿"
						title="工作稿"
						description={
							hasUnpublished ? "含未发布修改，仅自己可见" : "当前最新编辑，仅自己可见"
						}
						onSelect={() => setTarget("draft")}
					/>
					<ExportTargetCard
						selected={target === "published"}
						disabled={exportingPDF || !isPublished}
						title="发布版"
						description={
							isPublished ? "与公开页、私密链接一致" : "尚未发布，请先发布后再导出"
						}
						onSelect={() => setTarget("published")}
					/>
				</div>

				<Button
					type="button"
					className="w-full rounded-full"
					disabled={exportingPDF || (target === "published" && !isPublished)}
					onClick={() => void handleSubmit()}
				>
					{exportingPDF ? (
						<>
							<Loader2 className="size-4 animate-spin" />
							正在生成 PDF…
						</>
					) : (
						<>
							<Download className="size-4" />
							{target === "draft" ? "导出工作稿 PDF" : "导出发布版 PDF"}
						</>
					)}
				</Button>

				<p className="text-center text-xs text-muted-foreground">
					文字可选中 · 链接可点 · 招聘系统能读取
				</p>

				{/* 次要本地兜底与数据备份 */}
				<div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs">
					<button
						type="button"
						onClick={() => {
							setOpen(false);
							window.print();
						}}
						className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
					>
						<Printer className="size-3.5" />
						浏览器打印
					</button>
					<button
						type="button"
						onClick={() => {
							void onExportJSON(target);
						}}
						className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
					>
						<FileJson className="size-3.5" />
						导出 JSON 备份
					</button>
				</div>
			</PopoverContent>
		</Popover>
	);
}

interface ExportTargetCardProps {
	selected: boolean;
	disabled?: boolean;
	badge?: string;
	title: string;
	description: string;
	onSelect: () => void;
}

/** 导出弹层内的版本单选卡片（含纸面小图标与单选圆点） */
function ExportTargetCard({
	selected,
	disabled,
	badge,
	title,
	description,
	onSelect,
}: ExportTargetCardProps) {
	return (
		<button
			type="button"
			role="radio"
			aria-checked={selected}
			disabled={disabled}
			onClick={onSelect}
			className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
				selected
					? "bg-card ring-2 ring-foreground shadow-xs"
					: "bg-muted/55 ring-1 ring-transparent hover:bg-muted/85"
			}`}
		>
			<span className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-background ring-1 ring-border/70">
				<FileText className="size-4 text-muted-foreground" />
				{badge && (
					<span className="absolute -bottom-1 rounded bg-destructive px-1 py-px font-medium text-[9px] leading-tight text-destructive-foreground">
						{badge}
					</span>
				)}
			</span>
			<span className="min-w-0 flex-1">
				<span className="block font-medium text-sm text-foreground">{title}</span>
				<span className="block truncate text-xs text-muted-foreground">{description}</span>
			</span>
			<span
				aria-hidden="true"
				className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${
					selected
						? "border-foreground bg-foreground"
						: "border-muted-foreground/40 bg-transparent"
				}`}
			>
				{selected && <span className="size-1.5 rounded-full bg-background" />}
			</span>
		</button>
	);
}
