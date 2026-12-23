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
	Sticker,
	VenetianMask,
} from "lucide-react";
import { type ComponentType, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, signIn, token } from "./api.ts";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./components/ui/sheet.tsx";
import { ConnectionsPage } from "./connections.tsx";
import { cn } from "./lib/utils.ts";
import { MaintenancePage } from "./maintenance.tsx";
import { ModelsPage } from "./models.tsx";
import { PersonasPage } from "./personas.tsx";
import { PluginsPage } from "./plugins.tsx";
import { SitesPage } from "./sites.tsx";
import { StickersPage } from "./stickers.tsx";
import "./style.css";
import { Button, Face, Field, IconSticker, Overlays, onExpired, report, Text, type Tone, useRoute } from "./ui.tsx";
import { UsagePage } from "./usage.tsx";

interface Page {
	id: string;
	label: string;
	icon: LucideIcon;
	tone: Tone;
	view: ComponentType;
}
const PAGES: Page[] = [
	{ id: "sites", label: "网站", icon: Globe, tone: "sky", view: SitesPage },
	{ id: "models", label: "模型", icon: Cpu, tone: "mint", view: ModelsPage },
	{ id: "personas", label: "人设", icon: VenetianMask, tone: "pink", view: PersonasPage },
	{ id: "stickers", label: "表情包", icon: Sticker, tone: "lemon", view: StickersPage },
	{ id: "connections", label: "连接", icon: Cable, tone: "lilac", view: ConnectionsPage },
	{ id: "plugins", label: "插件", icon: Puzzle, tone: "peach", view: PluginsPage },
	{ id: "usage", label: "用量", icon: ChartColumn, tone: "sky", view: UsagePage },
	{ id: "maintenance", label: "维护", icon: Archive, tone: "mint", view: MaintenancePage },
];
/** 手机底部直接显示的页面数，其余收进“更多” */
const PINNED = 4;

function Login({ done }: { done: () => void }) {
	const [value, setValue] = useState("");
	return (
		<main className="grid min-h-dvh place-items-center p-4">
			<form
				className="sticker flex w-full max-w-md flex-col gap-5 rounded-3xl bg-card p-6"
				onSubmit={(e) => {
					e.preventDefault();
					token.set(value.trim());
					api("GET", "sites").then(done, (error) => {
						token.set("");
						report(error);
					});
				}}
			>
				<div className="flex items-center gap-4">
					<Face name="" className="size-20 -rotate-6" />
					<h1 className="font-bold text-2xl">MofuBot 后台</h1>
				</div>
				<Field
					label="后台凭据"
					help="从已接入的网站后台打开时会自动登录。也可以填写 MOFUBOT_ADMIN_TOKEN 的值，或数据目录中 admin-token 文件的内容。"
				>
					<Text type="password" required value={value} onChange={setValue} />
				</Field>
				<Button type="submit" kind="primary">
					进入
				</Button>
			</form>
		</main>
	);
}

function BottomBar({ page, signOut }: { page: string; signOut: () => Promise<void> }) {
	const [more, setMore] = useState(false);
	const rest = PAGES.slice(PINNED);
	const item = "flex flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-xs font-medium";
	const active = "bg-primary text-primary-foreground";
	return (
		<nav
			aria-label="后台"
			className="sticker fixed inset-x-3 bottom-[max(--spacing(3),env(safe-area-inset-bottom))] z-20 grid grid-cols-5 gap-1 rounded-3xl bg-card p-1.5 md:hidden"
		>
			{PAGES.slice(0, PINNED).map(({ id, label, icon: Icon }) => (
				<a key={id} href={`#${id}`} aria-current={page === id ? "page" : undefined} className={cn(item, page === id && active)}>
					<Icon className="size-5" aria-hidden />
					{label}
				</a>
			))}
			<Sheet open={more} onOpenChange={setMore}>
				<SheetTrigger className={cn(item, rest.some((p) => p.id === page) && active)}>
					<Ellipsis className="size-5" aria-hidden />
					更多
				</SheetTrigger>
				<SheetContent side="bottom" aria-describedby={undefined}>
					<SheetHeader>
						<SheetTitle>更多</SheetTitle>
					</SheetHeader>
					<div className="grid grid-cols-2 gap-3 px-4 pb-[max(--spacing(5),env(safe-area-inset-bottom))]">
						{rest.map(({ id, label, icon, tone }) => (
							<a
								key={id}
								href={`#${id}`}
								onClick={() => setMore(false)}
								className="flex items-center gap-3 rounded-2xl bg-muted p-3 font-medium"
							>
								<IconSticker icon={icon} tone={tone} />
								{label}
							</a>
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

function Layout({ signOut }: { signOut: () => Promise<void> }) {
	const [id] = useRoute();
	const page = PAGES.find((p) => p.id === id) ?? (PAGES[0] as Page);
	useEffect(() => {
		// 换页后回到顶部。新版浏览器的 scrollTo 返回 Promise，不能当作清理函数交给 React。
		void scrollTo(0, 0);
	}, [page.id]);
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
				{PAGES.map((p) => (
					<a
						key={p.id}
						href={`#${p.id}`}
						aria-current={page === p ? "page" : undefined}
						className={cn(
							"group flex items-center gap-3 rounded-2xl p-1.5 font-medium transition-colors hover:bg-accent",
							page === p && "bg-card font-bold shadow-[0_0_0_1.5px_var(--outline)]",
						)}
					>
						<IconSticker
							icon={p.icon}
							tone={p.tone}
							className={cn("size-9 transition-transform group-hover:-rotate-6", page === p && "-rotate-6")}
						/>
						{p.label}
					</a>
				))}
				<Button kind="plain" icon={LogOut} className="mt-auto justify-start" onClick={signOut}>
					退出
				</Button>
			</nav>
			<main className="flex min-w-0 flex-1 flex-col gap-5 pt-5 pb-32 md:pt-8 md:pb-10">
				<page.view />
			</main>
			<BottomBar page={page.id} signOut={signOut} />
		</div>
	);
}

function App() {
	const [signedIn, setSignedIn] = useState(Boolean(token.get()));
	useEffect(
		() =>
			onExpired(() => {
				token.set("");
				setSignedIn(false);
			}),
		[],
	);
	return (
		<>
			{signedIn ? (
				<Layout
					signOut={async () => {
						await api("DELETE", "session").catch(() => undefined);
						token.set("");
						setSignedIn(false);
					}}
				/>
			) : (
				<Login done={() => setSignedIn(true)} />
			)}
			<Overlays />
		</>
	);
}

const show = () => createRoot(document.getElementById("app") as HTMLElement).render(<App />);
signIn().then(show, (error) => {
	show();
	setTimeout(() => report(error)); // 提示要等界面出现后才能显示
});
