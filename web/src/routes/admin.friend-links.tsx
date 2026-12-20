import { FriendLinksAdminPage } from "@features/admin-friend-links/ui/FriendLinksAdminPage";
import { createFileRoute } from "@tanstack/react-router";

/** /admin/friend-links - 友链：已收录、申请中、失联与全部检测。页面主体在 features/admin-friend-links。 */
export const Route = createFileRoute("/admin/friend-links")({
	component: FriendLinksAdminPage,
});
