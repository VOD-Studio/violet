const root = ["chat"] as const;

export const chatKeys = {
	root,
	conversations: () => [...root, "conversations"] as const,
	/** 挂在 conversations 下面，刷新会话列表时一起刷新。 */
	allConversations: () => [...root, "conversations", "all"] as const,
	conversation: (id: string) => [...root, "conversation", id] as const,
	members: (id: string) => [...root, "conversation", id, "members"] as const,
	commands: (id: string) => [...root, "conversation", id, "commands"] as const,
	messages: (id: string) => [...root, "conversation", id, "messages"] as const,
	search: (id: string, text: string) => [...root, "conversation", id, "search", text] as const,
	/** 会话的图片和文件合集，省略 kind 时是全部合集。 */
	collections: (id: string, kind?: string) =>
		[...root, "conversation", id, "collections", ...(kind ? [kind] : [])] as const,
	pins: (id: string) => [...root, "conversation", id, "pins"] as const,
	management: (id: string) => [...root, "conversation", id, "management"] as const,
	readPositions: (id: string) => [...root, "conversation", id, "read-positions"] as const,
	unreadCount: () => [...root, "unread-count"] as const,
	user: (username: string) => [...root, "user", username] as const,
	contacts: (query: string) => [...root, "contacts", query] as const,
	pushConfig: () => [...root, "push-config"] as const,
	settings: () => [...root, "settings"] as const,
	channels: () => [...root, "channels"] as const,
	channelPreview: (id: string) => [...root, "channels", id, "preview"] as const,
};

/** 聊天查询都属于当前登录的人，退出或登录过期时随会话一起清掉。 */
export const chatQueryMeta = { sessionScoped: true };
