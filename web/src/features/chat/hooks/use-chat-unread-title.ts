import { useEffect } from "react";

const FLASH_INTERVAL_MS = 1000;

/** 停掉正在管标题的那一份，同一时刻只能有一份。 */
let releaseTitle: (() => void) | null = null;

/**
 * 通过挂在 document.body 上的临时语义类探针解析计算后颜色，
 * 确保 light-dark(oklch(...)) 主题变量在独立 canvas 2D 上下文中也能按当前明暗模式正确绘制。
 */
function resolveCanvasThemeColor(className: string, fallback: string): string {
	if (typeof document === "undefined" || !document.body) return fallback;
	const probe = document.createElement("span");
	probe.className = className;
	probe.style.display = "none";
	document.body.appendChild(probe);
	const resolved = getComputedStyle(probe).backgroundColor.trim();
	probe.remove();
	return resolved && resolved !== "rgba(0, 0, 0, 0)" && resolved !== "transparent"
		? resolved
		: fallback;
}

/** 在原 favicon 上叠加一个醒目的未读红点，返回清理函数恢复原图标。 */
function applyFaviconUnreadDot(highlighted: boolean): () => void {
	if (typeof document === "undefined") return () => {};
	const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
	if (!link?.href) return () => {};
	const originalHref = link.href;
	let cancelled = false;

	const image = new Image();
	image.crossOrigin = "anonymous";
	image.onload = () => {
		if (cancelled) return;
		try {
			const size = 32;
			const canvas = document.createElement("canvas");
			canvas.width = size;
			canvas.height = size;
			const ctx = canvas.getContext("2d");
			if (!ctx) return;
			ctx.drawImage(image, 0, 0, size, size);
			const ringColor = resolveCanvasThemeColor("bg-card", "white");
			const dotColor = resolveCanvasThemeColor(
				highlighted ? "bg-destructive" : "bg-primary",
				"red",
			);
			// 右上角画带浅底描边的高对比未读提示点
			ctx.beginPath();
			ctx.arc(size - 7, 7, 6.5, 0, Math.PI * 2);
			ctx.fillStyle = ringColor;
			ctx.fill();
			ctx.beginPath();
			ctx.arc(size - 7, 7, 5, 0, Math.PI * 2);
			ctx.fillStyle = dotColor;
			ctx.fill();
			link.href = canvas.toDataURL("image/png");
		} catch {
			// 跨域图标或无 canvas 环境时静默回退原图标。
		}
	};
	image.src = originalHref;

	return () => {
		cancelled = true;
		if (link.href !== originalHref) {
			link.href = originalHref;
		}
	};
}

/**
 * 在当前页面标题前显示聊天未读数；当标签页处于后台时交替闪烁提示（被提及优先显示「有人@你」）
 * 并在 favicon 上展示未读角标点，清零或卸载时恢复原标题与图标。
 *
 * @remarks 它既监听标题又改标题。两份同时跑会把对方加的前缀当成新标题，在微任务里无限互改，
 * 页面就此卡死，所以后挂上的接管，先前那份立即停下。
 */
export function useChatUnreadTitle(unreadCount: number, hasUnreadMention = false) {
	const hasUnread = unreadCount > 0;

	// favicon 角标只跟「有无未读」与「是否含提及」相关，避免未读数每次 +1 都重复解码重绘。
	useEffect(() => {
		if (!hasUnread) return;
		return applyFaviconUnreadDot(hasUnreadMention);
	}, [hasUnread, hasUnreadMention]);

	useEffect(() => {
		if (unreadCount <= 0) return;
		releaseTitle?.();
		const countText = unreadCount > 99 ? "99+" : String(unreadCount);
		const prefix = `(${countText} 条未读) `;
		const flashPrefix = hasUnreadMention ? "【有人@你】" : "【新消息】";
		let originalTitle = document.title;
		let showFlash = false;
		let managedTitle = prefix + originalTitle;
		document.title = managedTitle;

		const applyTitle = () => {
			managedTitle = (showFlash ? flashPrefix : prefix) + originalTitle;
			document.title = managedTitle;
		};

		// 路由 head 会替换 title 节点或文本，需在新页面标题上重新加提示。
		const observer = new MutationObserver(() => {
			if (document.title === managedTitle) return;
			originalTitle = document.title;
			applyTitle();
		});
		observer.observe(document.head, { childList: true, subtree: true, characterData: true });

		const reducedMotion =
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;

		let flashTimer: number | null = null;
		const stopFlashing = () => {
			if (flashTimer !== null) {
				window.clearInterval(flashTimer);
				flashTimer = null;
			}
			if (showFlash) {
				showFlash = false;
				applyTitle();
			}
		};
		const syncFlashing = () => {
			if (reducedMotion || document.visibilityState === "visible") {
				stopFlashing();
				return;
			}
			if (flashTimer !== null) return;
			flashTimer = window.setInterval(() => {
				showFlash = !showFlash;
				applyTitle();
			}, FLASH_INTERVAL_MS);
		};

		syncFlashing();
		document.addEventListener("visibilitychange", syncFlashing);

		const release = () => {
			if (releaseTitle !== release) return;
			releaseTitle = null;
			stopFlashing();
			document.removeEventListener("visibilitychange", syncFlashing);
			observer.disconnect();
			if (document.title === managedTitle) document.title = originalTitle;
		};
		releaseTitle = release;
		return release;
	}, [unreadCount, hasUnreadMention]);
}
