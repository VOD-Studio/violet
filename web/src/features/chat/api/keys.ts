const root = ["chat"] as const;

export const chatKeys = {
	root,
	conversations: () => [...root, "conversations"] as const,
	conversation: (id: string) => [...root, "conversation", id] as const,
	members: (id: string) => [...root, "conversation", id, "members"] as const,
	botCommands: (id: string) => [...root, "conversation", id, "bot-commands"] as const,
	messages: (id: string) => [...root, "conversation", id, "messages"] as const,
	readers: (id: string) => [...root, "conversation", id, "message"] as const,
	messageReaders: (conversationID: string, messageID: string) =>
		[...root, "conversation", conversationID, "message", messageID, "readers"] as const,
	unreadCount: () => [...root, "unread-count"] as const,
	user: (username: string) => [...root, "user", username] as const,
	contacts: (query: string) => [...root, "contacts", query] as const,
	pushConfig: () => [...root, "push-config"] as const,
	settings: () => [...root, "settings"] as const,
	channels: () => [...root, "channels"] as const,
	channelPreview: (id: string) => [...root, "channels", id, "preview"] as const,
};
