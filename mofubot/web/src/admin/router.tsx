import { useQuery } from "@tanstack/react-query";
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
import { useState } from "react";
import logo from "../../../logo/logo-sticker.svg";
import { api, type ServiceStatus, USAGE } from "./api.ts";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./components/ui/sheet.tsx";
import { ConnectionsPage } from "./connections.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { LanguagePicker } from "./language.tsx";
import { cn } from "./lib/utils.ts";
import { MaintenancePage } from "./maintenance.tsx";
import { ModelsPage } from "./models.tsx";
import { PersonasPage } from "./personas.tsx";
import { PluginsPage } from "./plugins.tsx";
import { queryClient, read, refresh } from "./query.ts";
import { SitePage, SitesPage } from "./sites.tsx";
import { SongsPage } from "./songs.tsx";
import { StickersPage } from "./stickers.tsx";
import { Button, Empty, expire, Loading, Page, Skeleton, Thumb } from "./ui.tsx";
import { UsagePage } from "./usage.tsx";
import { VoicesPage } from "./voices.tsx";

const PAGES = [
	{ to: "/sites", label: "网站", icon: "site" },
	{ to: "/personas", label: "人设", icon: "persona", gap: true },
	{ to: "/stickers", label: "表情包", icon: "sticker" },
	{ to: "/voices", label: "音色", icon: "mic" },
	{ to: "/songs", label: "歌单", icon: "song" },
	{ to: "/models", label: "模型", icon: "model", gap: true },
	{ to: "/connections", label: "连接", icon: "link" },
	{ to: "/plugins", label: "插件", icon: "plugin" },
	{ to: "/usage", label: "用量", icon: "usage", gap: true },
	{ to: "/maintenance", label: "维护", icon: "toolbox" },
] as const satisfies { to: string; label: string; icon: IconName; gap?: boolean }[];
/** 手机底部直接显示的页面，其余收进“更多” */
const PINNED = new Set<string>(["/sites", "/personas", "/stickers", "/models"]);

async function signOut() {
	await api("DELETE", "session").catch(() => undefined);
	expire();
}

/** 版本号，读到之前先占好位置 */
function Version({ className }: { className?: string }) {
	const { data } = useQuery({ ...read<ServiceStatus>("status"), staleTime: Number.POSITIVE_INFINITY, meta: { quiet: true } });
	return <p className={cn("h-5 text-center text-mut text-sm/5 tabular-nums", className)}>{data && `MofuBot ${data.version}`}</p>;
}

function BottomBar() {
	const [more, setMore] = useState(false);
	const path = useRouterState({ select: (s) => s.location.pathname });
	const rest = PAGES.filter((p) => !PINNED.has(p.to));
	const item =
		"relative flex h-15.5 flex-col items-center justify-center gap-0.5 rounded-[22px] font-cute text-sm/4 outline-offset-0";
	return (
		<nav
			aria-label="后台"
			className="fixed inset-x-3 bottom-[max(--spacing(3.5),env(safe-area-inset-bottom))] z-20 grid grid-cols-5 rounded-[30px] bg-card p-1.75 shadow-[0_16px_34px_-10px_var(--shade),0_0_0_1px_var(--off)] md:hidden"
		>
			<Thumb className="rounded-[22px] bg-sky" />
			{PAGES.filter((p) => PINNED.has(p.to)).map(({ to, label, icon }) => (
				<Link key={to} to={to} className={item}>
					<Icon name={icon} size={34} />
					{label}
				</Link>
			))}
			<Sheet open={more} onOpenChange={setMore}>
				<SheetTrigger className={item} data-on={rest.some((p) => path.startsWith(p.to))}>
					<Icon name="more" size={34} />
					更多
				</SheetTrigger>
				<SheetContent side="bottom" aria-describedby={undefined}>
					<SheetHeader className="p-6 pb-0">
						<SheetTitle>更多</SheetTitle>
					</SheetHeader>
					<div className="grid grid-cols-2 gap-3 px-5 pb-[max(--spacing(6),env(safe-area-inset-bottom))]">
						{rest.map(({ to, label, icon }) => (
							<Link
								key={to}
								to={to}
								onClick={() => setMore(false)}
								className="flex h-16 items-center gap-2 rounded-3xl bg-sky px-4 font-cute text-lg"
							>
								<Icon name={icon} size={42} />
								{label}
							</Link>
						))}
						<LanguagePicker className="col-span-2" />
						<Button kind="plain" icon="power" className="col-span-2" onClick={signOut}>
							退出
						</Button>
						<Version className="col-span-2" />
					</div>
				</SheetContent>
			</Sheet>
		</nav>
	);
}

function Layout() {
	return (
		<div className="flex md:h-dvh">
			<nav
				aria-label="后台"
				className="flex w-49 shrink-0 flex-col overflow-y-auto px-3.5 py-4 [scrollbar-width:none] max-md:hidden"
			>
				<Thumb className="rounded-[18px] bg-[light-dark(#fff,#4d4266)] shadow-[0_6px_12px_-5px_var(--shade)]" />
				<img src={logo} alt="MofuBot" width={174} height={68} className="-ml-0.5 mb-1 max-w-none shrink-0" />
				{PAGES.map(({ to, label, icon, ...page }) => (
					<Link
						key={to}
						to={to}
						className={cn(
							"relative flex h-11.5 shrink-0 items-center gap-2 rounded-[18px] px-2 font-cute text-lg transition-colors not-aria-[current=page]:hover:bg-card/50",
							"gap" in page && "mt-3.5",
						)}
					>
						<Icon name={icon} size={42} className="wiggle -rotate-5" />
						{label}
					</Link>
				))}
				<LanguagePicker className="mt-auto pt-4" />
				<Button kind="plain" icon="power" className="justify-items-start hover:bg-card/50" onClick={signOut}>
					退出
				</Button>
				<Version className="mt-1 shrink-0" />
			</nav>
			<Outlet />
			<BottomBar />
		</div>
	);
}

const Pending = () => (
	<main className="flex min-w-0 flex-1 flex-col gap-6 max-md:m-2.5 max-md:mb-32 max-md:rounded-[34px] max-md:bg-card max-md:p-4 md:my-4 md:mr-4 md:overflow-hidden md:rounded-[38px] md:bg-card md:px-8 md:pt-6.5">
		<div className="flex justify-between">
			<Skeleton className="h-11 w-40 rounded-2xl" />
			<Skeleton className="h-11 w-28 rounded-2xl" />
		</div>
		<Loading tall />
	</main>
);

/** 页面读取失败时显示，重试成功后回到原来的页面 */
function Failed({ reset }: { reset: () => void }) {
	const router = useRouter();
	return (
		<Page title="没有读到">
			<Empty>
				<p className="mb-4">可能是网络断了，或者服务正在重启。</p>
				<Button
					kind="primary"
					onClick={async () => {
						await refresh();
						await router.invalidate();
						reset();
					}}
				>
					再试一次
				</Button>
			</Empty>
		</Page>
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
	page("/models", ModelsPage, "models", "connections"),
	page("/personas", PersonasPage, "personas", "sites"),
	page("/stickers", StickersPage, "stickers"),
	page("/voices", VoicesPage, "voices", "models"),
	page("/songs", SongsPage, "songs", "personas"),
	page("/connections", ConnectionsPage, "connections", "sites"),
	page("/plugins", PluginsPage, "plugins", "sites"),
	page("/usage", UsagePage, USAGE),
	page("/maintenance", MaintenancePage, "logs", "status"),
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
		defaultPendingComponent: Pending,
		defaultErrorComponent: Failed,
	});
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof makeRouter>;
	}
}
