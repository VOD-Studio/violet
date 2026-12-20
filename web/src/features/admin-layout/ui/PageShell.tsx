import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const AdminHeaderActionSlotContext = createContext<HTMLElement | null>(null);

/** 向子路由的 PageShell 暴露顶栏右侧操作插槽，使标题与页面操作落在同一行。 */
export function AdminHeaderActionSlotProvider({
	slot,
	children,
}: {
	slot: HTMLElement | null;
	children: ReactNode;
}) {
	return (
		<AdminHeaderActionSlotContext.Provider value={slot}>
			{children}
		</AdminHeaderActionSlotContext.Provider>
	);
}

interface PageShellProps {
	/** 页面主标题（h1，唯一来源，由 shell 渲染） - 注意：TopBar 已显示标题，此处不再渲染 */
	title: string;
	/** 副标题描述 */
	description?: string;
	/** 标题区右侧操作（如「创建分组」按钮） */
	action?: ReactNode;
	/** 固定在标题区下方的额外内容（如表格工具栏、筛选器），随标题区一起 sticky */
	sticky?: ReactNode;
	/** 页面主体内容 */
	children: ReactNode;
}

/**
 * PageShell - 后台页面内容壳
 *
 * 统一后台页面的副标题、操作区与内容区间距。
 * 注意：页面主标题 (h1) 已由 AdminLayout 顶栏渲染；当处于 AdminLayout 内且无副标题时，
 * action 会通过插槽并入顶栏右侧，与页面标题同行对齐。
 */
export function PageShell({ description, action, sticky, children }: PageShellProps) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const [scrolled, setScrolled] = useState(false);
	const headerSlot = useContext(AdminHeaderActionSlotContext);
	const portalAction = Boolean(action && headerSlot && !description);

	useEffect(() => {
		const sEl = scrollRef.current;
		if (!sEl) return;
		const handleScroll = () => setScrolled(sEl.scrollTop > 8);
		handleScroll();
		sEl.addEventListener("scroll", handleScroll);
		return () => sEl.removeEventListener("scroll", handleScroll);
	}, []);

	const portaled = portalAction && headerSlot ? createPortal(action, headerSlot) : null;
	const inlineAction = !portalAction ? action : null;

	// 既无描述也无行内操作且无 sticky 内容时,直接渲染内容(无标题区,不占额外空间)。
	// 窄屏随外层一起滚，宽屏自己滚。
	if (!description && !inlineAction && !sticky) {
		return (
			<>
				{portaled}
				<div className="md:h-full md:overflow-y-auto md:[scrollbar-gutter:stable]">
					<div className="flex flex-col px-4 pt-3 pb-6 md:min-h-full md:px-9">
						{children}
					</div>
				</div>
			</>
		);
	}

	// 窄屏：整页一起滚，标题区不吸顶，内容区至少留出大半屏，筛选再多也不会把表格挤没。
	// 宽屏：标题区固定，只有内容区滚动。
	// 标题区的底线常驻（未滚动时透明），滚动区预留滚动条位置，避免高度或宽度来回跳。
	return (
		<div className="flex flex-col md:h-full">
			{portaled}
			<div
				className={`relative z-10 shrink-0 border-b bg-card px-4 pt-2 pb-3 md:px-9 ${scrolled ? "border-edge-hairline shadow-xs" : "border-transparent"}`}
			>
				{(description || inlineAction) && (
					<div className="flex min-h-9 flex-col gap-3 pb-2 sm:flex-row sm:items-center sm:justify-between">
						{description && (
							<p className="text-sm text-muted-foreground">{description}</p>
						)}
						<div className="flex min-h-8 flex-wrap items-center justify-end gap-2 empty:hidden sm:ml-auto">
							{inlineAction}
						</div>
					</div>
				)}
				{sticky}
			</div>
			<div
				ref={scrollRef}
				className="relative isolate flex min-h-[75dvh] flex-col md:min-h-0 md:flex-1 md:overflow-y-auto md:[scrollbar-gutter:stable]"
			>
				<div className="flex flex-1 flex-col gap-6 px-4 pb-6 md:min-h-0 md:px-9">
					{children}
				</div>
			</div>
		</div>
	);
}
