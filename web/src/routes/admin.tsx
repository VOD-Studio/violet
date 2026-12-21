import type { UserDTO } from "@entities/user/model/types";
import { adminCommandPages } from "@features/admin-layout/lib/command-pages";
import { getAdminSections, resolveAdminPage } from "@features/admin-layout/model/navigation";
import { AdminSidebar } from "@features/admin-layout/ui/AdminSidebar";
import { AdminHeaderActionSlotProvider } from "@features/admin-layout/ui/PageShell";
import { OverviewStamp } from "@features/admin-stats/ui/OverviewStamp";
import { authKeys } from "@features/auth/api/keys";
import { fetchMe, useMe } from "@features/auth/api/queries";
import NotificationBell from "@features/notifications/ui/NotificationBell";
import { isSessionActive } from "@shared/api/session";
import {
	createFileRoute,
	notFound,
	Outlet,
	redirect,
	useRouterState,
} from "@tanstack/react-router";
import { AdminAccountMenu } from "@widgets/AdminNavigation/AdminAccountMenu";
import { OverviewToolbar } from "@widgets/AdminNavigation/OverviewToolbar";
import CommandPalette from "@widgets/CommandPalette";
import { useEffect, useMemo, useRef, useState } from "react";
import "@features/admin-layout/ui/admin-overview-viewport.css";

const noPermissions: readonly string[] = [];

export const Route = createFileRoute("/admin")({
	ssr: false,
	beforeLoad: async ({ context, location }) => {
		const { auth, queryClient } = context;

		const meCache = queryClient.getQueryData<UserDTO | null>(authKeys.me());
		if ((!auth.isAuthenticated || !auth.claims) && !isSessionActive() && !meCache) {
			throw redirect({
				to: "/login",
				search: { redirect: location.href },
				reloadDocument: true,
				replace: true,
			});
		}

		const me = await queryClient.ensureQueryData({
			queryKey: authKeys.me(),
			queryFn: fetchMe,
			staleTime: Infinity,
		});
		const grants = me?.permissions ?? noPermissions;
		if (!grants.includes("*")) {
			if (!grants.includes("admin:access")) throw redirect({ to: "/", replace: true });
			const page = resolveAdminPage(location.pathname);
			if (page && !page.permissions.some((code) => grants.includes(code))) {
				throw redirect({ to: "/admin", replace: true });
			}
		}
	},
	head: ({ matches }) => {
		const page = resolveAdminPage(matches.at(-1)?.pathname ?? "");
		return page ? { meta: [{ title: `${page.title} · Violet 后台` }] } : {};
	},
	component: AdminLayout,
});

/** 页名取自实际地址，不随用户正在浏览的分区变化。 */
function AdminLayout() {
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const { data: user } = useMe();
	const permissions = user?.permissions ?? noPermissions;
	const sections = useMemo(() => getAdminSections(permissions), [permissions]);
	const destinations = useMemo(() => adminCommandPages(sections), [sections]);
	const page = resolveAdminPage(pathname);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const previousPath = useRef(pathname);
	const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
	useEffect(() => {
		if (previousPath.current !== pathname) {
			previousPath.current = pathname;
			titleRef.current?.focus({ preventScroll: true });
		}
	}, [pathname]);

	// 同步标记到根元素，使挂载在 document.body 下的后台弹层、抽屉与下拉菜单统一使用后台无衬线字体。
	useEffect(() => {
		document.documentElement.dataset.adminShell = "";
		return () => {
			delete document.documentElement.dataset.adminShell;
		};
	}, []);

	if (!page) throw notFound();
	if (!user) return null;
	const overview = page.section === "overview";
	const editor = page.editor;
	return (
		<div
			className={
				overview
					? "flex h-dvh min-w-0 flex-col bg-muted/40 md:flex-row"
					: "flex h-dvh min-w-0 flex-col bg-card md:flex-row md:bg-muted/40"
			}
			data-admin-shell=""
			data-admin-overview={overview || undefined}
		>
			<AdminSidebar
				sections={sections}
				page={page}
				pathname={pathname}
				permissions={permissions}
				userId={user.id}
				account={<AdminAccountMenu />}
			/>
			<div
				className={
					overview
						? "admin-overview-viewport flex min-h-0 min-w-0 flex-1 flex-col"
						: "flex min-h-0 min-w-0 flex-1 flex-col bg-card md:my-3.5 md:mr-3.5 md:ml-3 md:overflow-hidden md:rounded-2xl md:border md:border-edge-hairline md:shadow-xs"
				}
			>
				{editor ? (
					<h1 ref={titleRef} tabIndex={-1} className="sr-only">
						{page.title}
					</h1>
				) : (
					<header
						className={
							overview
								? "admin-overview-topbar flex shrink-0 items-center gap-2 px-4 md:px-6"
								: "flex shrink-0 flex-wrap items-center gap-3 px-4 pt-5 pb-2 md:px-9 md:pt-7"
						}
					>
						<h1
							ref={titleRef}
							tabIndex={-1}
							className="shrink-0 rounded-sm text-2xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						>
							{page.title}
						</h1>
						{overview && <OverviewStamp userId={user.id} permissions={permissions} />}
						<div className="ml-auto flex flex-wrap items-center justify-end gap-2">
							{overview ? (
								<OverviewToolbar permissions={permissions} />
							) : (
								<>
									<div ref={setHeaderSlot} className="contents" />
									<NotificationBell />
								</>
							)}
						</div>
					</header>
				)}
				<AdminHeaderActionSlotProvider slot={overview || editor ? null : headerSlot}>
					<main
						className={
							overview
								? "min-w-0 shrink-0 px-4 pt-4 pb-6 md:px-6"
								: "min-h-0 min-w-0 flex-1 overflow-y-auto bg-card md:overflow-hidden"
						}
					>
						<Outlet />
					</main>
				</AdminHeaderActionSlotProvider>
			</div>
			<CommandPalette pages={destinations} />
		</div>
	);
}
