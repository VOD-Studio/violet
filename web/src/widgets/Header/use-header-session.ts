import type { UserDTO } from "@entities/user/model/types";
import { useLogout } from "@features/auth/api/mutations";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useChatUnreadCount } from "@features/chat/api/queries";
import { useChatUnreadTitle } from "@features/chat/hooks/use-chat-unread-title";
import { useChatStream } from "@features/chat/hooks/useChatStream";
import { useChatAlertStore } from "@features/chat/model/chat-alert-store";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";

/**
 * 页头的会话部分：聊天事件流、标签页标题上的未读、游客的 ⌘L 登录和登出。每个页面只能挂一份。
 *
 * @param user - 省略或为 null 表示游客
 */
export function useHeaderSession(user: UserDTO | null | undefined) {
	const logout = useLogout();
	const navigate = useNavigate();
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	const { data: unread } = useChatUnreadCount(Boolean(user));
	const chatUnread = unread?.unread_count ?? 0;
	const alerted = useChatAlertStore((state) => state.hasUnreadMention);
	const mentioned = (unread?.unread_mention_count ?? 0) > 0 || alerted;
	const isAdmin = useHasPermission("admin:access");

	useEffect(() => {
		if (!user || chatUnread <= 0 || unread?.unread_mention_count === 0) {
			useChatAlertStore.getState().setHasUnreadMention(false);
		}
	}, [user, chatUnread, unread?.unread_mention_count]);
	useChatUnreadTitle(user ? chatUnread : 0, user ? mentioned : false);
	useChatStream();

	useEffect(() => {
		if (user) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
				event.preventDefault();
				navigate({ to: "/login" }).catch(() => {});
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [user, navigate]);

	return {
		/** 聊天未读条数。 */
		chatUnread,
		isAdmin,
		loggingOut: logout.isPending,
		logout() {
			logout.mutate(undefined, {
				onSuccess: () => {
					toast.success("已登出");
					// 登出后离开受保护页：卸载 profile/admin 的 useMe 观察者，
					// 避免缓存陈旧后 refetch → 401 → 误弹登录窗。
					if (pathname === "/settings" || pathname.startsWith("/admin")) {
						navigate({ to: "/", replace: true }).catch(() => {});
					}
				},
				onError: (error) => {
					toast.error(error.message || "登出失败，请稍后再试");
				},
			});
		},
	};
}
