import type { UserDTO } from "@entities/user/model/types";
import { getAdminSections, resolveAdminPage } from "@features/admin-layout/model/navigation";
import { AdminSidebar } from "@features/admin-layout/ui/AdminSidebar";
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
import { useEffect, useMemo, useRef } from "react";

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
	const page = resolveAdminPage(pathname);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const previousPath = useRef(pathname);
	useEffect(() => {
		if (previousPath.current !== pathname) {
			previousPath.current = pathname;
			titleRef.current?.focus({ preventScroll: true });
		}
	}, [pathname]);

	if (!page) throw notFound();
	if (!user) return null;
	return (
		<div className="flex h-dvh min-w-0 flex-col bg-muted/40 md:flex-row">
			<AdminSidebar
				sections={sections}
				page={page}
				pathname={pathname}
				permissions={permissions}
				userId={user.id}
				account={<AdminAccountMenu />}
			/>
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				<header className="flex h-14 shrink-0 items-center justify-between gap-3 px-4 md:px-6">
					<h1
						ref={titleRef}
						tabIndex={-1}
						className="rounded-sm text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						{page.title}
					</h1>
					<NotificationBell />
				</header>
				<main className="min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
					<Outlet />
				</main>
			</div>
		</div>
	);
}
