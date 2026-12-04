import type { ResumePrintPayload } from "@entities/resume/model/types";
import { ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

declare global {
	interface Window {
		__VIOLET_RESUME_PRINT_PAYLOAD__?: ResumePrintPayload;
		__VIOLET_RESUME_PRINT_READY__?: boolean;
		__VIOLET_RESUME_PAGE_COUNT__?: number;
	}
}

/**
 * /internal/resume-print - 专供内网 Chromium 渲染 PDF 使用的纯净打印路由。
 *
 * 100% 复用 `ResumePaper` 单一真相源组件，按注入载荷的 `paper_size` 声明 `@page` 尺寸，
 * 并在分页完成且字体就绪后置位 `window.__VIOLET_RESUME_PRINT_READY__ = true`。
 */
function InternalResumePrintPage() {
	const [payload, setPayload] = useState<ResumePrintPayload | null>(null);
	const [pageCount, setPageCount] = useState<number>(0);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const injected = window.__VIOLET_RESUME_PRINT_PAYLOAD__;
		if (injected) {
			setPayload(injected);
		}
	}, []);

	const handlePaginationChange = useCallback((info: { count: number }) => {
		setPageCount(info.count);
	}, []);

	useEffect(() => {
		if (!payload || pageCount <= 0 || typeof window === "undefined") return;
		let cancelled = false;

		const markReady = async () => {
			if (document.fonts?.ready) {
				try {
					await document.fonts.ready;
				} catch {
					// 忽略字体就绪检测异常，避免阻塞打印超时
				}
			}
			// 留两帧确保 useLayoutEffect 实测分页与样式绘制完全落盘
			requestAnimationFrame(() => {
				requestAnimationFrame(() => {
					if (cancelled) return;
					window.__VIOLET_RESUME_PAGE_COUNT__ = pageCount;
					window.__VIOLET_RESUME_PRINT_READY__ = true;
				});
			});
		};
		void markReady();

		return () => {
			cancelled = true;
		};
	}, [payload, pageCount]);

	if (!payload) {
		return (
			<div className="p-8 font-mono text-xs text-muted-foreground">
				Waiting for resume print payload...
			</div>
		);
	}

	const pageSize = payload.theme_config?.paper_size === "Letter" ? "Letter" : "A4";

	return (
		<main className="rp-print-stage m-0 min-h-screen p-0">
			<style>{`@page { size: ${pageSize}; margin: 0; } html, body, .rp-print-stage { margin: 0; padding: 0; background: var(--fixed-image-overlay-foreground) !important; }`}</style>
			<ResumePaper
				document={payload.document}
				templateId={payload.template_id}
				themeConfig={payload.theme_config}
				locale={payload.locale}
				watermark={payload.watermark}
				zoom={1}
				gap={0}
				flat
				onPaginationChange={handlePaginationChange}
			/>
		</main>
	);
}

export const Route = createFileRoute("/internal/resume-print")({
	ssr: false,
	head: () => ({
		meta: [
			{ title: "Resume Print" },
			{ name: "robots", content: "noindex, nofollow, noarchive" },
		],
	}),
	component: InternalResumePrintPage,
});
