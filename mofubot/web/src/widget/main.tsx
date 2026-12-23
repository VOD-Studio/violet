import { render } from "preact";
import { Api, type Config, type IdentitySource } from "./api.ts";
import { Chat, type HostHooks } from "./chat.ts";
import css from "./style.css?inline";
import { Widget } from "./Widget.tsx";

/** 网站页面通过它接入聊天窗口 */
export interface MofuBotWidget {
	/** 提供当前用户的身份令牌，访客返回空值 */
	identity(source: IdentitySource): void;
	/** 用户登录或退出后调用，重新读取身份并清空窗口 */
	refresh(): void;
	/** 处理用户对操作的确认，应直接请求网站自己的接口 */
	confirm(handler: (id: string, approve: boolean) => Promise<void> | void): void;
	/** 实现一项页面功能，名称与网站登记的一致。返回取消函数 */
	on(name: string, handler: (args: never) => unknown): () => void;
	/** 点击站内链接时使用网站的路由，返回 true 表示已处理 */
	navigate(handler: (url: string) => boolean | undefined): void;
	theme(value: "light" | "dark" | "auto"): void;
	open(): void;
	close(): void;
	/** 打开窗口并发送一条消息 */
	send(text: string): void;
	/** 窗口是否可用，未配置模型或已停用时为 false */
	readonly ready: boolean;
}

const script = document.currentScript as HTMLScriptElement | null;

async function start(source: HTMLScriptElement, siteId: string) {
	const endpoint = new URL(".", source.src).href.replace(/\/$/, "");
	const api = new Api(endpoint, siteId);
	const hooks: HostHooks = { functions: new Map() };
	let config: Config | undefined;
	let opened = false;
	let theme: "light" | "dark" | "auto" = (source.dataset.theme as "light" | "dark") ?? "auto";
	let navigate: ((url: string) => boolean | undefined) | undefined;
	let queued = "";

	const host = document.createElement("mofubot-widget");
	const root = host.attachShadow({ mode: "open" });
	const style = document.createElement("style");
	style.textContent = css;
	const mount = document.createElement("div");
	root.append(style, mount);

	const draw = () => {
		if (!config) return;
		render(
			<Widget
				config={config}
				chat={chat}
				open={opened}
				launcher={source.dataset.launcher !== "none"}
				setOpen={setOpen}
				navigate={navigate}
			/>,
			mount,
		);
	};
	const setOpen = (value: boolean) => {
		opened = value;
		draw();
		if (value) void chat.openUnread().catch(() => undefined);
		host.dispatchEvent(new CustomEvent("mofubot:toggle", { detail: value, bubbles: true }));
	};
	const chat = new Chat(api, hooks, siteId, draw);
	const dark = matchMedia("(prefers-color-scheme: dark)");
	const applyTheme = () => {
		host.dataset.theme = theme === "auto" ? (dark.matches ? "dark" : "light") : theme;
	};
	dark.addEventListener("change", applyTheme);
	applyTheme();

	const bot: MofuBotWidget = {
		identity(value) {
			api.setIdentity(value);
			if (config) void chat.checkNotices();
		},
		refresh() {
			api.forget();
			chat.reset();
			if (config) void chat.checkNotices();
		},
		confirm(handler) {
			hooks.confirm = handler;
		},
		on(name, handler) {
			hooks.functions.set(name, handler);
			return () => {
				if (hooks.functions.get(name) === handler) hooks.functions.delete(name);
			};
		},
		navigate(handler) {
			navigate = handler;
			draw();
		},
		theme(value) {
			theme = value;
			applyTheme();
		},
		open: () => setOpen(true),
		close: () => setOpen(false),
		send(text) {
			if (!config) queued = text;
			else {
				setOpen(true);
				void chat.send(text);
			}
		},
		get ready() {
			return Boolean(config?.ready);
		},
	};
	Object.assign(window, { MofuBot: bot });
	dispatchEvent(new CustomEvent("mofubot:ready", { detail: bot }));

	const loaded = await api.json<Config>("GET", "/config");
	if (!loaded.ready) return;
	config = loaded;
	host.style.setProperty("--config-accent", loaded.widget.color);
	document.body.append(host);
	// 回答途中跳转页面时，自动展开并继续显示。
	if (await chat.restore()) opened = true;
	draw();
	dispatchEvent(new CustomEvent("mofubot:available", { detail: bot }));
	if (queued) bot.send(queued);
	void chat.checkNotices();
}

if (script?.dataset.site && !("MofuBot" in window)) {
	const { site } = script.dataset;
	const run = () => start(script, site).catch((error) => console.warn("[MofuBot]", error));
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
	else void run();
}
