import { AdminEmojiPage } from "@features/admin-emojis/ui/AdminEmojiPage";
import { createFileRoute } from "@tanstack/react-router";

/**
 * /admin/emojis - 表情
 *
 * 表情包左右分栏（同步卡、按来源分组的包列表 / 启停、尺寸、预览与表情网格）
 * 与用户上传审核（customemoji:manage）。页面主体在 features/admin-emojis。
 */
export const Route = createFileRoute("/admin/emojis")({
	component: AdminEmojiPage,
});
