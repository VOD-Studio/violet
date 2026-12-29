/** MofuBot 插件应用的公开展示信息。 */
export interface MofuBotAppInfo {
	plugin: string;
	id: string;
	name: string;
	title: string;
	description: string;
	icon: string;
	iconUrl: string;
	audience: "user" | "site" | "room";
	view?: string;
}

/** 打开插件应用时的可选参数。 */
export interface MofuBotOpenAppOptions {
	title?: string;
	newTab?: boolean;
}

/** MofuBot 聊天窗口脚本挂在 window 上的接口，只声明本站用到的部分。 */
export interface MofuBotWindow {
	/** 提供当前用户的身份令牌，访客返回 null */
	identity(source: () => Promise<string | null>): void;
	/** 登录或退出后重新读取身份并清空窗口 */
	refresh(): void;
	confirm(handler: (id: string, approve: boolean) => Promise<void>): void;
	/** 实现一项页面功能，返回值会交给模型 */
	on<Args>(name: string, handler: (args: Args) => unknown): () => void;
	/** 点击站内链接时调用，返回 true 表示已处理 */
	navigate(handler: (url: string) => boolean): void;
	theme(value: "light" | "dark" | "auto"): void;
	/** 在顶层统一弹出层（或新标签）中打开插件应用 */
	openApp?(path: string, options?: MofuBotOpenAppOptions): Promise<void>;
	/** 关闭正在展示的插件应用弹出层 */
	closeApp?(): void;
	/** 查询插件应用的公开展示信息 */
	appInfo?(path: string): Promise<MofuBotAppInfo | null>;
}

declare global {
	interface Window {
		MofuBot?: MofuBotWindow;
	}
	interface WindowEventMap {
		"mofubot:ready": CustomEvent<MofuBotWindow>;
	}
}
