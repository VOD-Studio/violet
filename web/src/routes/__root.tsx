import { useShareTweetStore } from "@entities/tweet/model/share-dialog-store";
import { useLinkConfirmStore } from "@features/auth/model/link-confirm-store";
import { SiteMusicPlayer } from "@features/music-player/ui/SiteMusicPlayer";
import { useLoginDialogStore } from "@shared/api/login-dialog-store";
import { useVisualViewport } from "@shared/hooks/use-visual-viewport";
import { getClientAppearance } from "@shared/lib/appearance-cookie";
import {
	getClientDecoration,
	getClientDecorationLayers,
	resolveDecoration,
	serializeDecorationLayers,
} from "@shared/lib/decoration-preference";
import { CUSTOM_THEME_STYLE_ID, generateCustomThemeCss } from "@shared/lib/theme-css";
import { getClientThemeState, renderedTheme } from "@shared/lib/theme-preference";
import { matchesAny } from "@shared/lib/view-transition";
import { SystemAppearanceTransition } from "@shared/ui/appearance-transition";
import { AsyncContent } from "@shared/ui/deferred-content/DeferredContent";
import NotFound from "@shared/ui/not-found";
import RouteError from "@shared/ui/route-error";
import {
	createRootRouteWithContext,
	type ErrorComponentProps,
	HeadContent,
	Outlet,
	type RouterState,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import { DocumentScrollbar, iconProps } from "@violet/ui";
import AnnouncementBar from "@widgets/AnnouncementBar";
import { useCommandUIStore } from "@widgets/CommandPalette/command-ui-store";
import Footer from "@widgets/Footer";
import Header from "@widgets/Header";
import { LakeShell } from "@widgets/LakeShell/LakeShell";
import MofuBot from "@widgets/MofuBot";
import SiteBackdrop from "@widgets/SiteBackdrop";
import { cn } from "cn";
import { LucideProvider } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiDocsDialog } from "@/features/api-docs";
import AppProvider from "../providers";
import type { RouterContext } from "../router";
import { isSessionActive, markSessionActive } from "../shared/api/session";
import { getSSRAppearance } from "../shared/server/appearance";
import { getSSRDecoration, getSSRDecorationLayers } from "../shared/server/decoration";
import { getAuthSession } from "../shared/server/session";
import { getSSRThemeState } from "../shared/server/theme";
import appCss from "../styles.css?url";

const defaultIconProps = iconProps();

/** 已换上湖面、新顶栏和新页脚的页面；别的页面仍用全站页头。 */
const LAKE_PAGES = [
	"/",
	"/blog/*",
	"/tweets/*",
	"/galleries/*",
	"/projects",
	"/friends",
	"/users/$username",
	"/login",
	"/register",
	"/forgot-password",
	"/link-account",
	"/about",
	"/changelog",
	"/announcements/$id",
];

/** 缓存首次 getAuthSession 结果，客户端 SPA 导航复用避免网络阻塞 */
let cachedClaims: ReturnType<typeof getAuthSession> extends Promise<infer T>
	? T | undefined
	: never;

export const Route = createRootRouteWithContext<RouterContext>()({
	beforeLoad: async () => {
		// SSR 与客户端使用同一 cookie 解析规则，避免水合时覆盖首帧外观、主题与装饰。
		const [appearance, theme, decoration, decorationLayers] =
			typeof window === "undefined"
				? await Promise.all([
						getSSRAppearance(),
						getSSRThemeState(),
						getSSRDecoration(),
						getSSRDecorationLayers(),
					])
				: [
						getClientAppearance(),
						getClientThemeState(),
						getClientDecoration(),
						getClientDecorationLayers(),
					];
		// SSR 或首次客户端 hydrate：网络获取
		if (typeof window === "undefined" || cachedClaims === undefined) {
			const claims = await getAuthSession();
			cachedClaims = claims ?? null;
			// CSRF cookie 也会发给游客，只有有效会话 claims 才能建立登录态。
			if (claims && typeof window !== "undefined") {
				markSessionActive();
			}
			return {
				appearance,
				theme,
				decoration,
				decorationLayers,
				auth: {
					isAuthenticated: claims !== null || isSessionActive(),
					claims,
				},
			};
		}
		// 客户端 SPA 导航：复用缓存，用 sessionActive 检测登出
		if (!isSessionActive()) {
			cachedClaims = null;
			return {
				appearance,
				theme,
				decoration,
				decorationLayers,
				auth: { isAuthenticated: false, claims: null },
			};
		}
		return {
			appearance,
			theme,
			decoration,
			decorationLayers,
			auth: {
				isAuthenticated: cachedClaims !== null,
				claims: cachedClaims,
			},
		};
	},
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ title: "Violet" },
		],
		links: [
			{ rel: "stylesheet", href: appCss },
			{ rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
			{ rel: "icon", type: "image/png", sizes: "256x256", href: "/favicon.png" },
			{ rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
			{ rel: "manifest", href: "/manifest.json" },
		],
	}),
	component: RootComponent,
	shellComponent: RootDocument,
	// 兜底：路由未匹配或子树抛出 notFound 错误时渲染统一 404 页面，
	// 避免 TanStack Router 的默认 <p>Not Found</p>。
	notFoundComponent: RootNotFound,
	// 兜底：任何 loader 抛错或子树未捕获错误时，渲染统一错误页（自带真实页面
	// 几何与公开方言作用域），避免整页白屏（React 警告「consider setting errorComponent」）。
	errorComponent: RootError,
});

function RootNotFound() {
	const openSearch = useCommandUIStore((state) => state.open);
	return <NotFound onSearch={openSearch} />;
}

/** 外壳自己也没渲染出来，要把配色带上。 */
function RootError(props: ErrorComponentProps) {
	return (
		<div className="site-lake min-h-dvh bg-background">
			<RouteError {...props} />
		</div>
	);
}

/** 没有匹配到任何页面，只剩根路由。 */
function isUnmatched({ matches }: RouterState) {
	return matches.at(-1)?.routeId === "__root__";
}

/**
 * 正在显示的那一页的路径，布局按它选。
 *
 * @remarks 不能用 `location.pathname`：点下链接时它就变了，而新页面的代码还没下载完，`Outlet`
 * 里仍是旧页面。那样会用新布局包住旧页面，旧页面靠外壳提供的东西会落空。
 */
function renderedPathname({ matches, location }: RouterState): string {
	const page = matches.at(-1);
	// 没有匹配到页面时只剩根路由，它的路径恒为 "/"，不能当成首页
	return page && page.routeId !== "__root__" ? page.pathname : location.pathname;
}

/**
 * RootComponent - 根组件
 *
 * 装配站点 Provider 与子路由出口；查询缓存 Provider 位于 Router 外层。
 * 后台路由（/admin）独立布局，不显示前台 Header/Footer。
 */
function RootComponent() {
	const { auth } = Route.useRouteContext();
	const pathname = useRouterState({ select: renderedPathname });
	const isAdminRoute = pathname.startsWith("/admin");
	const isInternalPrintRoute =
		pathname === "/internal/resume-print" || pathname === "/internal/resume-print/";
	const isSharedResumeRoute = pathname.startsWith("/r/");
	const isStandaloneDrawRoute = pathname === "/draw" || pathname.startsWith("/draw/");
	const isChatRoute = pathname === "/chat" || pathname === "/chat/";
	const isWorkbenchRoute =
		pathname === "/projects/inkline/docs" || pathname.startsWith("/projects/inkline/docs/");
	const isFullscreenRoute = isChatRoute || isWorkbenchRoute;
	const viewportRef = useVisualViewport(isFullscreenRoute);
	const isSettingsRoute = pathname === "/settings" || pathname === "/settings/";
	const isResumeWorkspaceRoute =
		pathname === "/resumes" ||
		pathname.startsWith("/resumes/") ||
		pathname === "/resume" ||
		pathname === "/resume/" ||
		/^\/users\/[^/]+\/resume\/?$/.test(pathname);
	const isResumeEditorRoute = pathname.startsWith("/resumes/") && pathname !== "/resumes/";
	const unmatched = useRouterState({ select: isUnmatched });
	const isLakeRoute = matchesAny(LAKE_PAGES, pathname) || unmatched;
	const isAuthEntryRoute =
		pathname === "/login" || pathname === "/register" || pathname === "/forgot-password";
	const showBackdrop = !isSettingsRoute && !isFullscreenRoute && !isResumeWorkspaceRoute;

	// 首次 hydration 复用 SSR claims，不一定重跑客户端 beforeLoad。
	useEffect(() => {
		if (auth.claims) markSessionActive();
	}, [auth.claims]);

	return (
		<AppProvider>
			<SystemAppearanceTransition />
			{isInternalPrintRoute || isSharedResumeRoute || isStandaloneDrawRoute ? (
				// 纯净独立视口：服务端 PDF 打印页、私密分享页与独立抽签页均不挂载全局站点导航、页脚与背景装饰
				<Outlet />
			) : isAdminRoute ? (
				// 后台路由：完全独立的布局，不包含前台 Header/Footer
				<Outlet />
			) : isLakeRoute ? (
				// 公告和播放器也在里面，跟着换成湖面配色
				<div className="site-lake relative isolate min-h-dvh bg-background">
					<LakeShell isAuthenticated={auth.isAuthenticated}>
						<AnnouncementBar className="top-18.5 max-[899px]:top-16.5" />
						<Outlet />
					</LakeShell>
					<SiteMusicPlayer />
				</div>
			) : (
				// 聊天工作区和手绘工作台锁定视口；公开角色页沿用普通页面。
				<div
					ref={viewportRef}
					style={
						isFullscreenRoute
							? {
									height: "var(--visual-viewport-height, 100dvh)",
									top: "var(--visual-viewport-top, 0px)",
								}
							: undefined
					}
					className={cn(
						"flex flex-col",
						isFullscreenRoute
							? "fixed inset-x-0 min-h-0 overflow-hidden"
							: "min-h-screen",
						// 聊天没有全站页头，湖面铺到顶；站点入口和通知在会话列表的菜单里
						isChatRoute && "site-lake bg-background",
						// 独立层叠上下文让背景点缀的负 z-index 落在壳层画布之上
						showBackdrop && "isolate",
					)}
				>
					{showBackdrop && <SiteBackdrop />}
					<AnnouncementBar className={cn(isChatRoute && "top-17 md:top-22")} />
					{!isChatRoute && <Header isAuthenticated={auth.isAuthenticated} />}
					<main
						className={cn(
							"flex flex-1 flex-col",
							!isFullscreenRoute && "min-h-[calc(100dvh-4rem)]",
							isFullscreenRoute && "min-h-0 overflow-hidden",
						)}
					>
						<Outlet />
					</main>
					{!isFullscreenRoute && !isResumeEditorRoute && <Footer />}
					{(showBackdrop || isChatRoute) && <SiteMusicPlayer />}
				</div>
			)}
			<DocumentScrollbar />
			{!isAdminRoute &&
				!isInternalPrintRoute &&
				!isSharedResumeRoute &&
				!isStandaloneDrawRoute && <CommandPaletteSlot />}
			{!isInternalPrintRoute && !isSharedResumeRoute && !isStandaloneDrawRoute && (
				<MofuBot hidden={isFullscreenRoute || isResumeEditorRoute || isAuthEntryRoute} />
			)}
			<LoginDialogSlot />
			<LinkConfirmDialogSlot />
			<ApiDocsDialog />
			<ShareTweetDialogSlot />
		</AppProvider>
	);
}

const loadCommandPalette = () => import("@widgets/CommandPalette");
const loadLoginDialog = () =>
	import("@/features/auth/ui/LoginDialog").then((module) => ({
		default: module.LoginDialog,
	}));
const loadLinkConfirmDialog = () =>
	import("@/features/auth/ui/LinkConfirmDialog").then((module) => ({
		default: module.LinkConfirmDialog,
	}));
const loadShareTweetDialog = () =>
	import("@/features/chat/ui/ShareTweetDialog").then((module) => ({
		default: module.ShareTweetDialog,
	}));
const NO_PROPS = {};

/** ⌘K/Ctrl+K 面板首次触发时才下载搜索与切换器代码；加载后由 CommandPalette 接管快捷键。 */
function CommandPaletteSlot() {
	const isOpen = useCommandUIStore((state) => state.isOpen);
	const toggle = useCommandUIStore((state) => state.toggle);
	const [hasOpened, setHasOpened] = useState(isOpen);
	useEffect(() => {
		if (isOpen) setHasOpened(true);
	}, [isOpen]);
	useEffect(() => {
		if (hasOpened) return;
		const onKey = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				toggle();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [hasOpened, toggle]);
	if (!isOpen && !hasOpened) return null;
	return (
		<AsyncContent
			load={loadCommandPalette}
			componentProps={NO_PROPS}
			fallback={null}
			label="命令面板"
		/>
	);
}

/** 登录弹窗连同 OAuth 流程仅在首次打开登录框时下载。 */
function LoginDialogSlot() {
	const isOpen = useLoginDialogStore((state) => state.isOpen);
	const [hasOpened, setHasOpened] = useState(isOpen);
	useEffect(() => {
		if (isOpen) setHasOpened(true);
	}, [isOpen]);
	if (!isOpen && !hasOpened) return null;
	return (
		<AsyncContent
			load={loadLoginDialog}
			componentProps={NO_PROPS}
			fallback={null}
			label="登录窗口"
		/>
	);
}

/** OAuth 账号绑定确认弹窗仅在收到 409 绑定载荷时下载。 */
function LinkConfirmDialogSlot() {
	const hasPayload = useLinkConfirmStore((state) => state.payload !== null);
	const [hasOpened, setHasOpened] = useState(hasPayload);
	useEffect(() => {
		if (hasPayload) setHasOpened(true);
	}, [hasPayload]);
	if (!hasPayload && !hasOpened) return null;
	return (
		<AsyncContent
			load={loadLinkConfirmDialog}
			componentProps={NO_PROPS}
			fallback={null}
			label="账号绑定"
		/>
	);
}

/** 分享推文的会话选择器连同聊天查询层，首次发起分享才下载。 */
function ShareTweetDialogSlot() {
	const sharing = useShareTweetStore((state) => state.tweetId !== null);
	const [hasShared, setHasShared] = useState(sharing);
	useEffect(() => {
		if (sharing) setHasShared(true);
	}, [sharing]);
	if (!sharing && !hasShared) return null;
	return (
		<AsyncContent
			load={loadShareTweetDialog}
			componentProps={NO_PROPS}
			fallback={null}
			label="分享面板"
		/>
	);
}

/**
 * RootDocument - HTML 外壳（TanStack Start shellComponent 约定）
 *
 * 必须渲染 HeadContent 与 Scripts，否则 SSR 不工作。
 */
function RootDocument({ children }: { children: React.ReactNode }) {
	const { appearance, theme, decoration, decorationLayers } = Route.useRouteContext();
	// color-scheme 不内联注入：light-dark() 的取值开关由 tokens 的
	// .dark 规则驱动，内联会永远压过它
	return (
		<html
			className={appearance}
			data-theme={renderedTheme(theme)}
			data-season={theme.preset}
			data-decoration={resolveDecoration(decoration, theme) ?? "none"}
			data-decoration-layers={serializeDecorationLayers(decorationLayers)}
			lang="zh-CN"
			data-scrollbar="none"
			suppressHydrationWarning
		>
			<head>
				<HeadContent />
				{/* 自定义主题在 SSR 现算并内联；元素常驻，客户端切换时先写入样式再改 data-theme */}
				<style
					id={CUSTOM_THEME_STYLE_ID}
					// biome-ignore lint/security/noDangerouslySetInnerHtml: 内容由规范化后的种子色生成，不含访客原始输入
					dangerouslySetInnerHTML={{
						__html: theme.custom ? generateCustomThemeCss(theme.custom) : "",
					}}
				/>
			</head>
			<body>
				<LucideProvider
					size={defaultIconProps.size}
					strokeWidth={defaultIconProps.strokeWidth}
				>
					{children}
				</LucideProvider>
				<Scripts />
			</body>
		</html>
	);
}
