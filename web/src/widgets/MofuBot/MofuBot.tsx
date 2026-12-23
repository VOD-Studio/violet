import { mofuBotEmbedQuery } from "@entities/mofubot/api/queries";
import { useAppearanceSwitcher } from "@features/appearance/hooks/useAppearanceSwitcher";
import { ApiError } from "@shared/api/error";
import { apiPost } from "@shared/api/request";
import { isSessionActive, useSessionStore } from "@shared/api/session";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useTheme } from "next-themes";
import { useEffect, useEffectEvent, useState } from "react";
import { internalHref } from "./internal-href";
import type { MofuBotWindow } from "./types";
import "./mofubot.css";

async function readIdentity(): Promise<string | null> {
	if (!isSessionActive()) return null;
	try {
		const { token } = await apiPost<{ token: string }>("/mofubot/identity", undefined, {
			__skipAuthDialog: true,
		});
		return token;
	} catch (error) {
		// 会话已过期时按访客继续；其他失败交给窗口提示，避免静默降为访客。
		if (error instanceof ApiError && error.status === 401) return null;
		throw error;
	}
}

/**
 * 加载 MofuBot 聊天窗口，并把登录身份、操作确认、站内跳转和明暗外观接给它。
 * 没有启用 MofuBot 时不加载任何脚本。
 *
 * @param hidden - 当前页面占满视口时隐藏窗口，保留对话
 */
export default function MofuBot({ hidden }: { hidden: boolean }) {
	const { data: embed } = useQuery(mofuBotEmbedQuery);
	const queryClient = useQueryClient();
	const router = useRouter();
	const { resolvedTheme } = useTheme();
	const { switchAppearance } = useAppearanceSwitcher();
	const [bot, setBot] = useState<MofuBotWindow | null>(null);

	useEffect(() => {
		if (!embed) return;
		const connect = () => setBot(window.MofuBot ?? null);
		if (window.MofuBot) {
			connect();
			return;
		}
		window.addEventListener("mofubot:ready", connect);
		if (!document.querySelector("script[data-mofubot]")) {
			const script = document.createElement("script");
			script.src = embed.script_url;
			script.async = true;
			script.dataset.site = embed.site_id;
			script.dataset.mofubot = "";
			document.head.append(script);
		}
		return () => window.removeEventListener("mofubot:ready", connect);
	}, [embed]);

	const decide = useEffectEvent(async (id: string, approve: boolean) => {
		await apiPost(`/mofubot/confirmations/${encodeURIComponent(id)}`, { approve });
		// 操作可能改动任意内容，让当前页面显示最新数据。
		if (approve) void queryClient.invalidateQueries();
	});
	const openPage = useEffectEvent((address: string) => {
		const href = internalHref(address, window.location.origin);
		if (href) void router.navigate({ href });
		return href;
	});
	const setTheme = useEffectEvent((mode: "light" | "dark" | "system") => switchAppearance(mode));

	useEffect(() => {
		if (!bot) return;
		bot.identity(readIdentity);
		bot.confirm((id, approve) => decide(id, approve));
		bot.navigate((url) => openPage(url) !== null);
		const offs = [
			bot.on<{ path: string }>("open_page", ({ path }) => {
				const href = openPage(path);
				if (!href) throw new Error("只能打开站内页面");
				return { opened: href };
			}),
			bot.on<{ mode: "light" | "dark" | "system" }>("set_theme", ({ mode }) => {
				setTheme(mode);
				return { mode };
			}),
			useSessionStore.subscribe((state, previous) => {
				if (state.sessionVersion !== previous.sessionVersion) bot.refresh();
			}),
		];
		return () => {
			for (const off of offs) off();
		};
	}, [bot]);

	useEffect(() => {
		bot?.theme(resolvedTheme === "dark" ? "dark" : "light");
	}, [bot, resolvedTheme]);

	return hidden ? <style>{"mofubot-widget{display:none}"}</style> : null;
}
