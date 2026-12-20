import { SettingsFrame } from "@features/admin-settings/ui/SettingsFrame";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

/**
 * /admin/settings 布局路由（layout route）
 *
 * 站点设置按分类组织：左侧分类列，右侧只放所选分类的表单（见 SettingsFrame）。
 * 各子路由保持原地址，旧书签直接进入对应分组。
 *
 * 直接访问 /admin/settings 时重定向到首个子页「基础信息」，避免空白 Outlet。
 * 对齐 admin.posts.tsx 的父布局先例。
 */
export const Route = createFileRoute("/admin/settings")({
	beforeLoad: ({ location }) => {
		// 仅在精确访问 /admin/settings（无子路径）时重定向到首个子页，
		// 避免无条件 redirect 导致访问任意子页时父路由 beforeLoad 反复触发形成死循环。
		if (location.pathname === "/admin/settings") {
			throw redirect({ to: "/admin/settings/general", replace: true });
		}
	},
	component: SettingsLayout,
});

function SettingsLayout() {
	return (
		<SettingsFrame>
			<Outlet />
		</SettingsFrame>
	);
}
