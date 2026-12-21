import { createFileRoute, redirect } from "@tanstack/react-router";

/** 旧书签：关于页的区块顺序并进了「关于页」设置页。 */
export const Route = createFileRoute("/admin/settings/about")({
	beforeLoad: () => {
		throw redirect({ to: "/admin/settings/profile", replace: true });
	},
});
