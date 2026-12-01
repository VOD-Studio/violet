import { useMe } from "@features/auth/api/queries";
import { cn } from "cn";
import { NavMenuGroupItem } from "./NavMenuGroupItem";
import { NavMenuLink } from "./NavMenuLink";
import { NAV_MENU_GROUPS, NAV_MENU_ITEMS, type NavMenuItem } from "./nav-menu-config";
import { WeeklyScheduleLink } from "./WeeklyScheduleLink";

/** 判断权限：perms 含通配 "*" 则全可见，否则看 permissions 任一命中 */
function isVisible(item: NavMenuItem, perms: Set<string>): boolean {
	if (!item.permissions || item.permissions.length === 0) return true;
	if (perms.has("*")) return true;
	return item.permissions.some((code) => perms.has(code));
}

const renderItem = (item: NavMenuItem, onNavigate?: () => void, collapsed = false) =>
	item.children && item.children.length > 0 ? (
		<NavMenuGroupItem key={item.to} item={item} onNavigate={onNavigate} collapsed={collapsed} />
	) : (
		<NavMenuLink key={item.to} item={item} onNavigate={onNavigate} collapsed={collapsed} />
	);

/**
 * NavMenu - 后台侧边栏导航菜单主体
 *
 * 桌面 Sidebar 与移动 MobileNav 共用。激活态用 TanStack Router 的
 * activeProps/activeOptions，废弃旧的 [&.active] CSS hack。
 *
 * 菜单按 group 字段分组渲染（概览等顶级项在分组之上），空分组整体隐藏；
 * collapsed 时组标题退化为分隔线。菜单项按 permissions 字段过滤：满足任一权限
 * 才显示；无 permissions 字段仅靠后台路由守卫（admin:access）。root 通配，
 * 所有项可见。带 children 的项用 NavMenuGroupItem 渲染为可折叠父项，父项可见性 =
 * 任一子项可见。
 */
export function NavMenu({
	onNavigate,
	collapsed = false,
}: {
	onNavigate?: () => void;
	collapsed?: boolean;
}) {
	const { data: user } = useMe({ enabled: true });
	// 一次性取用户权限集合，避免菜单项逐个调 hook
	const userPerms = new Set(user?.permissions ?? []);

	const visibleItems = NAV_MENU_ITEMS.filter((item) => {
		// 父项（有 children）：任一子项可见则父项可见
		if (item.children && item.children.length > 0) {
			return item.children.some((c) => isVisible(c, userPerms));
		}
		return isVisible(item, userPerms);
	});

	return (
		<nav className={cn("flex flex-col gap-1")}>
			{visibleItems
				.filter((item) => !item.group)
				.map((item) => renderItem(item, onNavigate, collapsed))}
			{(userPerms.has("*") || userPerms.has("post:view")) && (
				<WeeklyScheduleLink onNavigate={onNavigate} collapsed={collapsed} />
			)}
			{NAV_MENU_GROUPS.map((group) => {
				const items = visibleItems.filter((item) => item.group === group.key);
				if (items.length === 0) return null;
				return (
					<div key={group.key} className="mt-3 flex flex-col gap-1">
						<div
							className={cn(
								"grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
								collapsed
									? "grid-rows-[0fr] opacity-0"
									: "grid-rows-[1fr] opacity-100",
							)}
						>
							<div className="min-h-0 overflow-hidden">
								<div className="flex items-center gap-2 px-3 pb-1.5">
									<p className="shrink-0 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground/70 uppercase">
										{group.label}
									</p>
									<span className="h-px flex-1 bg-border/60" />
								</div>
							</div>
						</div>
						<div
							className={cn(
								"mx-2 mb-1 overflow-hidden border-t transition-[max-height,opacity] duration-200 ease-out motion-reduce:transition-none",
								collapsed ? "max-h-2 opacity-100" : "max-h-0 opacity-0",
							)}
						/>
						{items.map((item) => renderItem(item, onNavigate, collapsed))}
					</div>
				);
			})}
		</nav>
	);
}
