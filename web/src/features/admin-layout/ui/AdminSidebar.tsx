import { useNavigationSummary } from "@entities/admin-stats/api/navigation";
import type { AdminSectionId } from "@entities/admin-stats/model/navigation";
import { Link } from "@tanstack/react-router";
import { iconProps, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@violet/ui";
import { ChevronsRight, House } from "lucide-react";
import {
	type CSSProperties,
	type FocusEventHandler,
	type MouseEventHandler,
	type ReactNode,
	useId,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { AdminNavSection, AdminPage } from "../model/navigation";
import { useAdminSidebarStore } from "../model/sidebar-store";
import { AdminRailFlyout, type RailFlyoutState } from "./AdminRailFlyout";
import { AdminSectionPanel } from "./AdminSectionPanel";
import "./admin-sidebar.css";

const DESKTOP = "(min-width: 48rem)";
const subscribe = (notify: () => void) => {
	const media = window.matchMedia(DESKTOP);
	media.addEventListener("change", notify);
	return () => media.removeEventListener("change", notify);
};
const desktopSnapshot = () => window.matchMedia(DESKTOP).matches;
const serverSnapshot = () => false;

/** sections 已按登录者权限过滤；账号入口由上层组合，以免导航依赖身份与外观 feature。 */
export interface AdminSidebarProps {
	sections: readonly AdminNavSection[];
	page: AdminPage;
	pathname: string;
	permissions: readonly string[];
	userId: string;
	account: ReactNode;
}

/** 桌面分区轨和可收起的栏目面板；窄屏仅以非模态浮卡展示同一分区。 */
export function AdminSidebar({
	sections,
	page,
	pathname,
	permissions,
	userId,
	account,
}: AdminSidebarProps) {
	const desktop = useSyncExternalStore(subscribe, desktopSnapshot, serverSnapshot);
	const collapsed = useAdminSidebarStore((state) => state.collapsed);
	const toggle = useAdminSidebarStore((state) => state.toggle);
	const [editorExpanded, setEditorExpanded] = useState(false);
	const [selected, setSelected] = useState<AdminSectionId>(page.section);
	const [flyout, setFlyout] = useState<RailFlyoutState | null>(null);
	const [previousPath, setPreviousPath] = useState(pathname);
	const [previousDesktop, setPreviousDesktop] = useState(desktop);
	const nav = useRef<HTMLElement>(null);
	const expand = useRef<HTMLButtonElement>(null);
	const returnFocus = useRef(false);
	const panelId = useId();

	// 分区预览不写 URL；真正换页（含后退）才让选择跟随路由，编辑器展开仅在本次访问有效。
	if (previousPath !== pathname) {
		setPreviousPath(pathname);
		setSelected(page.section);
		setEditorExpanded(false);
		setFlyout(null);
	}
	if (previousDesktop !== desktop) {
		setPreviousDesktop(desktop);
		setFlyout(null);
	}
	const expanded = desktop && (page.editor ? editorExpanded : !collapsed);
	const section =
		sections.find((item) => item.id === selected) ??
		sections.find((item) => item.id === page.section) ??
		sections[0];
	const statsSection = (!expanded && flyout ? flyout.id : section?.id) ?? page.section;
	const summary = useNavigationSummary(statsSection, userId, permissions);
	const data = summary.isError ? undefined : summary.data;
	// 键盘接手时在布局提交内回焦；鼠标点击不移动焦点，也不唤起轨底名牌。
	useLayoutEffect(() => {
		if (!returnFocus.current) return;
		const target = expanded
			? nav.current?.querySelector<HTMLElement>(".admin-rail__button[data-selected]")
			: expand.current;
		target?.focus({ preventScroll: true });
		returnFocus.current = false;
	}, [expanded]);
	const onRailFocus: FocusEventHandler<HTMLElement> = (event) => {
		if (returnFocus.current) event.preventDefault();
	};
	const togglePanel: MouseEventHandler<HTMLButtonElement> = (event) => {
		returnFocus.current = event.detail === 0;
		setFlyout(null);
		if (page.editor) setEditorExpanded(!editorExpanded);
		else toggle();
	};
	const renderTrigger = (item: AdminNavSection) => {
		const pending = data?.pending[item.id];
		const overview = item.id === "overview";
		const currentOverview = overview && page.section === "overview";
		const props = {
			className: "admin-rail__button",
			"aria-label": item.label,
			"aria-description": pending ? `${pending} 项待处理` : undefined,
			"data-selected": item.id === section?.id || undefined,
		};
		const content = (
			<>
				<item.icon {...iconProps(18)} />
				{pending !== undefined && pending > 0 && (
					<span className="admin-rail__badge" data-theme="violet" aria-hidden="true">
						{pending > 99 ? "99+" : pending}
					</span>
				)}
			</>
		);
		if (overview && (expanded || !currentOverview)) {
			return (
				<Link {...props} to="/admin" activeOptions={{ exact: true }}>
					{content}
				</Link>
			);
		}
		return (
			<button
				{...props}
				type="button"
				aria-label={currentOverview ? "概览，今天摘要" : item.label}
				aria-current={currentOverview ? "page" : undefined}
				aria-pressed={currentOverview ? undefined : item.id === section?.id}
			>
				{content}
			</button>
		);
	};

	return (
		<TooltipProvider>
			<div className="admin-sidebar">
				<nav className="admin-rail" ref={nav} aria-label="后台分区">
					<div className="admin-rail__account">{account}</div>
					<div className="admin-rail__separator" aria-hidden="true" />
					{section && (
						<div
							className="admin-rail__sections"
							style={
								{
									"--rail-count": sections.length,
									"--rail-index": sections.indexOf(section),
								} as CSSProperties
							}
						>
							<span
								aria-hidden="true"
								className="admin-rail__indicator"
								data-theme="violet"
							/>
							{expanded ? (
								sections.map((item) => (
									<Tooltip key={item.id}>
										<TooltipTrigger
											asChild
											aria-controls={panelId}
											onFocus={onRailFocus}
											onClick={() => setSelected(item.id)}
										>
											{renderTrigger(item)}
										</TooltipTrigger>
										<TooltipContent
											side="right"
											sideOffset={12}
											arrow={false}
											className="admin-rail__nameplate"
										>
											{item.label}
										</TooltipContent>
									</Tooltip>
								))
							) : (
								<AdminRailFlyout
									key={`${pathname}:${desktop}`}
									sections={sections}
									desktop={desktop}
									currentSection={page.section}
									flyout={flyout}
									setFlyout={setFlyout}
									renderTrigger={renderTrigger}
									renderPanel={(item) => (
										<AdminSectionPanel
											section={item}
											pathname={pathname}
											permissions={permissions}
											summary={data}
											onNavigate={() => setFlyout(null)}
										/>
									)}
								/>
							)}
						</div>
					)}
					<div className="admin-rail__footer">
						{desktop && !expanded && section && (
							<Tooltip>
								<TooltipTrigger asChild onFocus={onRailFocus}>
									<button
										type="button"
										ref={expand}
										aria-label="展开侧边栏"
										aria-expanded={false}
										className="admin-rail__button admin-rail__expand"
										onClick={togglePanel}
									>
										<ChevronsRight {...iconProps(18)} />
									</button>
								</TooltipTrigger>
								<TooltipContent
									side="right"
									sideOffset={12}
									arrow={false}
									className="admin-rail__nameplate"
								>
									展开侧边栏
								</TooltipContent>
							</Tooltip>
						)}
						<Tooltip>
							<TooltipTrigger asChild onFocus={onRailFocus}>
								<Link to="/" aria-label="返回前台" className="admin-rail__button">
									<House {...iconProps(18)} />
								</Link>
							</TooltipTrigger>
							<TooltipContent
								side={desktop ? "right" : "bottom"}
								sideOffset={12}
								arrow={false}
								className="admin-rail__nameplate"
							>
								返回前台
							</TooltipContent>
						</Tooltip>
					</div>
				</nav>
				{desktop && section && (
					<section
						id={panelId}
						aria-label={`${section.label}分区`}
						aria-hidden={!expanded}
						className="admin-sidebar__panel"
						data-expanded={expanded}
						inert={!expanded}
					>
						<div className="admin-sidebar__pane" key={section.id}>
							<AdminSectionPanel
								section={section}
								pathname={pathname}
								permissions={permissions}
								summary={section.id === statsSection ? data : undefined}
								onCollapse={togglePanel}
							/>
						</div>
					</section>
				)}
			</div>
		</TooltipProvider>
	);
}
