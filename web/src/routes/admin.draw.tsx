import { AdminDrawPage } from "@features/lucky-draw/ui/AdminDrawPage";
import { createFileRoute } from "@tanstack/react-router";

/**
 * `/admin/draw` — 后台抽签管理页，配置抽签模式、参与人数、名单与必中规则。
 */
export const Route = createFileRoute("/admin/draw")({
	component: AdminDrawPage,
});
