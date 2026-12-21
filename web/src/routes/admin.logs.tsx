import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * /admin/logs 旧书签：操作日志并入「系统」页的页签，这里只做跳转。
 * 只有 log:view 的账号也能进系统页，落在操作日志页签。
 */
export const Route = createFileRoute("/admin/logs")({
	beforeLoad: () => {
		throw redirect({ to: "/admin/system", search: { tab: "logs" }, replace: true });
	},
});
