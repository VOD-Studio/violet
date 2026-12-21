import { apiDelete, apiGet, apiGetPaged, apiPost } from "./request";

/** 通知来源类型（与后端 source_type 受控枚举同步） */
export type NotificationSourceType =
	| "subscription_failed"
	| "subscription_succeeded"
	| "friendlink_applied"
	| "friendlink_reviewed"
	| "comment_approved"
	| "comment_created"
	| "comment_pending"
	| "comment_rejected"
	| "user_registered"
	| "account_security"
	| "chat_room_invited"
	| "chat_channel_mentioned"
	| "tweet_liked"
	| "tweet_quoted"
	| "tweet_commented"
	| "tweet_comment_replied"
	| "window_knocked"
	| "announcement";

/** 通知的行为人；系统发出的通知没有。 */
export interface NotificationActor {
	name: string;
	avatar_url?: string;
}

/** 通知读模型（后端 NotificationDTO 对应） */
export interface NotificationItem {
	id: string;
	source_type: NotificationSourceType;
	source_id: string;
	title: string;
	body: string;
	payload: Record<string, unknown>;
	/** 谁做的；旧通知与系统通知缺省，此时只能读 title。 */
	actor?: NotificationActor;
	/** 被操作对象的标题（文章标题、推文摘要、站点名等）。 */
	object_title?: string;
	/** 一行原文摘要，已折叠空白并截断。 */
	quote?: string;
	is_read: boolean;
	read_at?: string;
	created_at: string;
}

/** SSE 推送的事件结构（后端 SSEEvent 对应），结构化字段与 {@link NotificationItem} 一致 */
export interface NotificationSSEEvent {
	id: string;
	source_type: NotificationSourceType;
	source_id: string;
	title: string;
	body: string;
	payload: Record<string, unknown>;
	actor?: NotificationActor;
	object_title?: string;
	quote?: string;
	created_at: string;
}

export interface UnreadCountResponse {
	unread_count: number;
}
/** 通知列表查询 */
export const fetchNotifications = (page = 1, limit = 20) =>
	apiGetPaged<NotificationItem>("/notifications", {
		params: { page, limit },
	});

/** 未读计数查询（SSE 断连时 fallback 轮询） */
export const fetchUnreadCount = () => apiGet<UnreadCountResponse>("/notifications/unread-count");

/** 标记单条已读 */
export const markNotificationRead = (id: string) => apiPost<null>(`/notifications/${id}/read`);

/** 标记全部已读 */
export const markAllNotificationsRead = () => apiPost<null>("/notifications/read-all");

/** 浏览器推送配置（与聊天推送相互独立，各自授权各自订阅） */
export interface NotificationPushConfig {
	public_key: string;
	enabled: boolean;
	subscribed: boolean;
}

/** 上报服务端的浏览器推送订阅 */
export interface NotificationPushSubscription {
	endpoint: string;
	keys: { p256dh: string; auth: string };
}

export const fetchNotificationPushConfig = (endpointHash?: string) =>
	apiGet<NotificationPushConfig>("/notifications/push/config", {
		params: { endpoint_hash: endpointHash },
	});

export const saveNotificationPushSubscription = (input: NotificationPushSubscription) =>
	apiPost<null>("/notifications/push/subscription", input);

export const deleteNotificationPushSubscription = (endpoint: string) =>
	apiDelete<null>("/notifications/push/subscription", { data: { endpoint } });
