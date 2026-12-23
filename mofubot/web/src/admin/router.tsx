import {
	createHashHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Navigate,
	Outlet,
	type RouteComponent,
	redirect,
	useRouter,
	useRouterState,
} from "@tanstack/react-router";
import {
	Archive,
	Cable,
	ChartColumn,
	Cpu,
	Ellipsis,
	Globe,
	LogOut,
	type LucideIcon,
	Puzzle,
	RefreshCw,
	Sticker,
	VenetianMask,
} from "lucide-react";
import { useState } from "react";
import { api } from "./api.ts";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./components/ui/sheet.tsx";
import { ConnectionsPage } from "./connections.tsx";
import { cn } from "./lib/utils.ts";
import { MaintenancePage } from "./maintenance.tsx";
import { ModelsPage } from "./models.tsx";
import { PersonasPage } from "./personas.tsx";
import { PluginsPage } from "./plugins.tsx";
import { queryClient, read, refresh } from "./query.ts";
import { SitePage, SitesPage } from "./sites.tsx";
import { StickersPage } from "./stickers.tsx";
import { Button, Empty, expire, Face, IconSticker, Loading, type Tone } from "./ui.tsx";
import { UsagePage } from "./usage.tsx";

const PAGES = [
	{ to: "/sites", label: "网站", icon: Globe, tone: "sky" },
	{ to: "/models", label: "模型", icon: Cpu, tone: "mint" },
	{ to: "/personas", label: "人设", icon: VenetianMask, tone: "pink" },
	{ to: "/stickers", label: "表情包", icon: Sticker, tone: "lemon" },
	{ to: "/connections", label: "连接", icon: Cable, tone: "lilac" },
	{ to: "/plugins", label: "插件", icon: Puzzle, tone: "peach" },
	{ to: "/usage", label: "用量", icon: ChartColumn, tone: "sky" },
	{ to: "/maintenance", label: "维护", icon: Archive, tone: "mint" },
] as const satisfies { to: string; label: string; icon: LucideIcon; tone: Tone }[];
/** 手机底部直接显示的页面数，其余收进“更多” */
const PINNED = 4;

async function signOut() {
	await api("DELETE", "session").catch(() => undefined);
	expire();
}

function BottomBar() {
	const [more, setMore] = useState(false);
	const path = useRouterState({ select: (s) => s.location.pathname });
	const rest = PAGES.slice(PINNED);
	const item = "flex flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-xs font-medium";
	const active = "bg-primary text-primary-foreground";
	return (
		<nav
			aria-label="后台"
			className="sticker fixed inset-x-3 bottom-[max(--spacing(3),env(safe-area-inset-bottom))] z-20 grid grid-cols-5 gap-1 rounded-3xl bg-card p-1.5 md:hidden"
		>
			{PAGES.slice(0, PINNED).map(({ to, label, icon: Icon }) => (
				<Link key={to} to={to} className={item} activeProps={{ className: active }}>
					<Icon className="size-5" aria-hidden />
					{label}
				</Link>
			))}
			<Sheet open={more} onOpenChange={setMore}>
				<SheetTrigger className={cn(item, rest.some((p) => path.startsWith(p.to)) && active)}>
					<Ellipsis className="size-5" aria-hidden />
					更多
				</SheetTrigger>
				<SheetContent side="bottom" aria-describedby={undefined}>
					<SheetHeader>
						<SheetTitle>更多</SheetTitle>
					</SheetHeader>
					<div className="grid grid-cols-2 gap-3 px-4 pb-[max(--spacing(5),env(safe-area-inset-bottom))]">
						{rest.map(({ to, label, icon, tone }) => (
							<Link
								key={to}
								to={to}
								onClick={() => setMore(false)}
								className="flex items-center gap-3 rounded-2xl bg-muted p-3 font-medium"
							>
								<IconSticker icon={icon} tone={tone} />
								{label}
							</Link>
						))}
						<Button kind="plain" icon={LogOut} className="col-span-2" onClick={signOut}>
							退出
						</Button>
					</div>
				</SheetContent>
			</Sheet>
		</nav>
	);
}

function Layout() {
	return (
		<div className="mx-auto flex max-w-6xl gap-8 px-4 md:px-6">
			<nav
				aria-label="后台"
				className="sticky top-0 hidden h-dvh w-44 shrink-0 flex-col gap-1.5 overflow-y-auto p-1.5 py-6 md:flex"
			>
				<div className="mb-3 flex items-center gap-2.5 font-bold text-lg">
					<Face name="" className="-rotate-6" />
					MofuBot
				</div>
				{PAGES.map(({ to, label, icon, tone }) => (
					<Link
						key={to}
						to={to}
						className="group flex items-center gap-3 rounded-2xl p-1.5 font-medium transition-colors hover:bg-accent"
						activeProps={{ className: "bg-card font-bold shadow-[0_0_0_1.5px_var(--outline)]" }}
					>
						<IconSticker
							icon={icon}
							tone={tone}
							className="size-9 transition-transform group-hover:-rotate-6 group-aria-[current=page]:-rotate-6"
						/>
						{label}
					</Link>
				))}
				<Button kind="plain" icon={LogOut} className="mt-auto justify-start" onClick={signOut}>
					退出
				</Button>
			</nav>
			<main className="flex min-w-0 flex-1 flex-col gap-5 pt-5 pb-32 md:pt-8 md:pb-10">
				<Outlet />
			</main>
			<BottomBar />
		</div>
	);
}

/** 页面读取失败时显示，重试成功后回到原来的页面 */
function Failed({ reset }: { reset: () => void }) {
	const router = useRouter();
	return (
		<div className="flex flex-col items-center">
			<Empty>没有读取到内容。</Empty>
			<Button
				icon={RefreshCw}
				onClick={async () => {
					await refresh();
					await router.invalidate();
					reset();
				}}
			>
				重试
			</Button>
		</div>
	);
}

const root = createRootRoute({ component: Layout, notFoundComponent: () => <Navigate to="/sites" replace /> });

/** 登记一个页面。data 是它需要的数据，点击之前就开始读取 */
const page = <const P extends string>(path: P, component: RouteComponent, ...data: string[]) =>
	createRoute({
		getParentRoute: () => root,
		path,
		component,
		loader: () => Promise.all(data.map((path) => queryClient.prefetchQuery(read(path)))).then(() => undefined),
	});

const routeTree = root.addChildren([
	createRoute({
		getParentRoute: () => root,
		path: "/",
		beforeLoad: () => {
			throw redirect({ to: "/sites", replace: true });
		},
	}),
	page("/sites", SitesPage, "sites"),
	page("/sites/$site/{-$tab}", SitePage, "sites"),
	page("/models", ModelsPage, "models"),
	page("/personas", PersonasPage, "personas"),
	page("/stickers", StickersPage, "stickers"),
	page("/connections", ConnectionsPage, "connections", "sites"),
	page("/plugins", PluginsPage, "plugins", "sites"),
	page("/usage", UsagePage, "usage?days=30"),
	page("/maintenance", MaintenancePage, "logs"),
]);

/** 后台嵌在任意路径下，也没有服务端路由，因此页面地址写在 # 之后 */
export function makeRouter() {
	// 旧地址没有斜杠，例如 #sites
	if (/^#[^/]/.test(location.hash)) history.replaceState(null, "", `#/${location.hash.slice(1)}`);
	return createRouter({
		routeTree,
		history: createHashHistory(),
		scrollRestoration: true,
		defaultPreload: "intent",
		// 是否需要重新读取由查询缓存决定
		defaultPreloadStaleTime: 0,
		defaultPendingMs: 180,
		defaultPendingComponent: Loading,
		defaultErrorComponent: Failed,
	});
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof makeRouter>;
	}
}
