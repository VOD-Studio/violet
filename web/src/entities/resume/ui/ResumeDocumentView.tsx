import { ExternalLink, Globe, Mail, MapPin, Phone } from "lucide-react";
import { formatResumeDateRange, isSafeResumeHref } from "../model/helpers";
import type {
	ResumeDocument,
	ResumeSection,
	ResumeTemplateId,
	ResumeThemeConfig,
} from "../model/types";
import { ResumeMarkdown } from "./ResumeMarkdown";

export interface ResumeDocumentViewProps {
	/** 要渲染的结构化简历文档 */
	document: ResumeDocument;
	/** 模板标识，T1 首期落地 classic-mono（其余标识平稳回退至 classic-mono） */
	templateId?: ResumeTemplateId;
	/** 排版主题与页边距配置 */
	themeConfig: ResumeThemeConfig;
	/** 语言代码，用于日期「至今 / Present」本地化 */
	locale?: string;
	/** 是否显示编辑器专用的 A4 分页参考线 */
	showPageBreakGuide?: boolean;
}

const FONT_SCALE_CLASS: Record<ResumeThemeConfig["font_scale"], string> = {
	compact: "text-[12.5px]",
	normal: "text-[13.5px]",
	relaxed: "text-[14.5px]",
};

/** A4 纸张在 96dpi 下的标准高度（297mm ≈ 1123px），用于编辑器分页参考线 */
const A4_PAGE_HEIGHT_PX = 1123;

/**
 * 简历单一真相源渲染器（在线预览、公开页与后续服务端 PDF 打印共用）。
 *
 * 固定采用白纸高对比度编辑排版，与站点暗色主题解耦，保证阅读与 A4 打印一致性。
 */
export function ResumeDocumentView({
	document,
	themeConfig,
	locale = "zh-CN",
	showPageBreakGuide = false,
}: ResumeDocumentViewProps) {
	const basics = document.basics;
	const visibleSections = (document.sections ?? [])
		.filter((sec) => sec.visible)
		.map((sec) => ({
			...sec,
			items: (sec.items ?? []).filter((item) => item.visible),
		}))
		.filter((sec) => sec.items.length > 0);

	const accent = themeConfig.accent_color || "#18181b";
	const marginMM = Math.min(24, Math.max(8, themeConfig.page_margin_mm || 14));
	const fontClass = FONT_SCALE_CLASS[themeConfig.font_scale] ?? FONT_SCALE_CLASS.normal;

	return (
		<article
			className={`relative mx-auto w-full max-w-[794px] bg-white text-neutral-800 shadow-sm ring-1 ring-neutral-200/80 ${fontClass}`}
			style={{
				padding: `${marginMM}mm`,
				printColorAdjust: "exact",
				WebkitPrintColorAdjust: "exact",
			}}
		>
			{showPageBreakGuide && (
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 border-t border-dashed border-amber-500/70"
					style={{ top: `${A4_PAGE_HEIGHT_PX}px` }}
				>
					<span className="absolute right-2 -top-2.5 rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-700 ring-1 ring-amber-200">
						第 1 页 A4 参考线
					</span>
				</div>
			)}

			{/* 头部个人信息 */}
			<header
				className="flex flex-wrap items-start justify-between gap-4 border-b-2 pb-4"
				style={{ borderColor: accent }}
			>
				<div className="min-w-0 flex-1 space-y-1.5">
					<h1 className="font-semibold tracking-tight text-neutral-950 text-[1.9em] leading-tight">
						{basics.name || "未填写姓名"}
					</h1>
					{basics.headline && (
						<p className="font-medium text-neutral-600 text-[1.05em]">
							{basics.headline}
						</p>
					)}

					<div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[0.9em] text-neutral-600">
						{basics.email && (
							<a
								href={`mailto:${basics.email}`}
								className="inline-flex items-center gap-1 hover:text-neutral-950"
							>
								<Mail className="size-3.5 shrink-0" />
								<span>{basics.email}</span>
							</a>
						)}
						{basics.phone && (
							<span className="inline-flex items-center gap-1">
								<Phone className="size-3.5 shrink-0" />
								<span>{basics.phone}</span>
							</span>
						)}
						{basics.location && (
							<span className="inline-flex items-center gap-1">
								<MapPin className="size-3.5 shrink-0" />
								<span>{basics.location}</span>
							</span>
						)}
						{basics.website && isSafeResumeHref(basics.website) && (
							<a
								href={basics.website}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 hover:text-neutral-950"
							>
								<Globe className="size-3.5 shrink-0" />
								<span className="wrap-break-word">
									{basics.website.replace(/^https?:\/\//, "")}
								</span>
							</a>
						)}
						{(basics.links ?? []).map((link) => {
							if (!link.label && !link.url) return null;
							const safe = isSafeResumeHref(link.url);
							return safe ? (
								<a
									key={link.id}
									href={link.url}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-1 hover:text-neutral-950"
								>
									<ExternalLink className="size-3 shrink-0" />
									<span>{link.label || link.url}</span>
								</a>
							) : (
								<span key={link.id}>{link.label}</span>
							);
						})}
					</div>
				</div>

				{basics.avatar_url && (
					<img
						src={basics.avatar_url}
						alt={basics.name || "头像"}
						className="size-18 shrink-0 rounded-md object-cover ring-1 ring-neutral-200"
					/>
				)}
			</header>

			{/* 个人简介 */}
			{basics.summary_md.trim() && (
				<section className="mt-4">
					<ResumeMarkdown content={basics.summary_md} className="text-neutral-700" />
				</section>
			)}

			{/* 有序内容区块 */}
			<div className="mt-5 space-y-5">
				{visibleSections.map((section) => (
					<ResumeSectionBlock
						key={section.id}
						section={section}
						accent={accent}
						locale={locale}
					/>
				))}
			</div>
		</article>
	);
}

function ResumeSectionBlock({
	section,
	accent,
	locale,
}: {
	section: ResumeSection;
	accent: string;
	locale: string;
}) {
	if (section.type === "skills") {
		return (
			<section className="space-y-2">
				<h2
					className="border-b border-neutral-200 pb-1 font-mono text-[0.95em] font-semibold tracking-wide uppercase"
					style={{ color: accent, breakAfter: "avoid" }}
				>
					{section.title}
				</h2>
				<div className="space-y-1.5">
					{section.items.map((item) => (
						<div
							key={item.id}
							className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
						>
							{item.title && (
								<span className="font-semibold text-neutral-900">
									{item.title}：
								</span>
							)}
							{item.tags.length > 0 ? (
								<div className="flex flex-wrap gap-1.5">
									{item.tags.map((tag, idx) => (
										<span
											key={`${item.id}-tag-${idx}`}
											className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.85em] text-neutral-700"
										>
											{tag}
										</span>
									))}
								</div>
							) : (
								item.description_md && (
									<ResumeMarkdown
										content={item.description_md}
										className="text-neutral-700"
									/>
								)
							)}
						</div>
					))}
				</div>
			</section>
		);
	}

	return (
		<section className="space-y-3">
			<h2
				className="border-b border-neutral-200 pb-1 font-mono text-[0.95em] font-semibold tracking-wide uppercase"
				style={{ color: accent, breakAfter: "avoid" }}
			>
				{section.title}
			</h2>
			<div className="space-y-3.5">
				{section.items.map((item) => {
					const dateRange = formatResumeDateRange(
						item.start_date,
						item.end_date,
						item.is_current,
						locale,
					);
					const hasSafeLink = Boolean(item.url && isSafeResumeHref(item.url));
					return (
						<div key={item.id} className="space-y-1" style={{ breakInside: "avoid" }}>
							<div className="flex flex-wrap items-baseline justify-between gap-2">
								<div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
									{hasSafeLink ? (
										<a
											href={item.url}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex items-center gap-1 font-semibold text-neutral-950 hover:underline"
										>
											<span>{item.title}</span>
											<ExternalLink className="size-3 text-neutral-400" />
										</a>
									) : (
										<h3 className="font-semibold text-neutral-950">
											{item.title}
										</h3>
									)}
									{item.subtitle && (
										<span className="text-neutral-600">{item.subtitle}</span>
									)}
								</div>
								<div className="flex shrink-0 items-center gap-2 font-mono text-[0.85em] text-neutral-500">
									{item.location && <span>{item.location}</span>}
									{dateRange && <span>{dateRange}</span>}
								</div>
							</div>

							{item.description_md.trim() && (
								<ResumeMarkdown
									content={item.description_md}
									className="text-neutral-700"
								/>
							)}

							{item.tags.length > 0 && (
								<div className="flex flex-wrap gap-1 pt-0.5">
									{item.tags.map((tag, idx) => (
										<span
											key={`${item.id}-t-${idx}`}
											className="rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 font-mono text-[0.8em] text-neutral-600"
										>
											{tag}
										</span>
									))}
								</div>
							)}
						</div>
					);
				})}
			</div>
		</section>
	);
}
