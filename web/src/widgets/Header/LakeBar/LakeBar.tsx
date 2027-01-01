import { getDisplayName } from "@entities/user/model/display-name";
import type { UserDTO } from "@entities/user/model/types";
import { useApiDocsDialogStore } from "@features/api-docs";
import { useAppearanceSwitcher } from "@features/appearance";
import { useMe } from "@features/auth/api/queries";
import { useUnreadCount } from "@features/notifications/api/queries";
import { usePresenceStream } from "@features/presence";
import { useSessionStore } from "@shared/api/session";
import { useAuthenticated } from "@shared/api/use-authenticated";
import { avatarUrl } from "@shared/lib/image-url";
import { MessagePanel, type MessageTab } from "@shared/ui/message-panel";
import { Wordmark } from "@shared/ui/wordmark";
import { Link, useRouterState } from "@tanstack/react-router";
import { Avatar, Skeleton, WaterButton } from "@violet/ui";
import { cn } from "cn";
import {
	Bell,
	Braces,
	ChevronDown,
	Equal,
	LayoutDashboard,
	LogOut,
	type LucideIcon,
	Moon,
	Search,
	Sun,
	User,
	X,
} from "lucide-react";
import {
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import HeaderChatToast from "../HeaderChatToast";
import HeaderMessages from "../HeaderMessages";
import { useHeaderSession } from "../use-header-session";
import { type BarMotion, createBarMotion, type DrawerName } from "./bar-motion";
import styles from "./LakeBar.module.css";
import { LakeSearch } from "./LakeSearch";
import { type BarLink, MAIN_LINKS, MORE_LINKS } from "./links";
import { Thumb } from "./Thumb";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const DRAWER_LABEL: Record<DrawerName, string> = {
	more: "更多页面",
	search: "搜索结果",
	mine: "我的",
	messages: "消息",
};

/** 当前页在「更多」里，不属于顶栏直接列出的哪一项。 */
const inMore = (pathname: string) =>
	MORE_LINKS.some(({ to }) => pathname === to || pathname.startsWith(`${to}/`)) &&
	!MAIN_LINKS.some(({ to }) => pathname.startsWith(to));

/**
 * 前台新页面的顶栏：停在页顶时字直接放在湖面上，往下滚才漫下一层薄水；
 * 搜索、更多和我的都从这层水里鼓出来。固定在视口上沿，不占页面高度。
 *
 * @param isAuthenticated - 服务端已知的登录态，首帧据此显示
 */
export function LakeBar({ isAuthenticated }: { isAuthenticated: boolean }) {
	const sessionActive = useSessionStore((state) => state.sessionActive);
	const authenticated = useAuthenticated(isAuthenticated);
	const { data } = useMe({ enabled: isAuthenticated || sessionActive });
	const user = authenticated ? data : null;
	const session = useHeaderSession(user);
	const { data: notices } = useUnreadCount(Boolean(user));
	const unread = user ? (notices?.unread_count ?? 0) + session.chatUnread : 0;
	const pathname = useRouterState({ select: (state) => state.location.pathname });
	usePresenceStream();

	const [open, setOpen] = useState<DrawerName | null>(null);
	/** 收回去的途中内容还在，等水退完才拿掉。 */
	const [shown, setShown] = useState<DrawerName | null>(null);
	const [query, setQuery] = useState("");
	const [tab, setTab] = useState<MessageTab>("notice");
	const barRef = useRef<HTMLElement>(null);
	const rowRef = useRef<HTMLDivElement>(null);
	const filmRef = useRef<SVGSVGElement>(null);
	const surfaceRef = useRef<SVGPathElement>(null);
	const glintsRef = useRef<SVGPathElement>(null);
	const drawerRef = useRef<HTMLDivElement>(null);
	const logoRef = useRef<HTMLAnchorElement>(null);
	const navRef = useRef<HTMLElement>(null);
	const slotRef = useRef<HTMLDivElement>(null);
	const searchRef = useRef<HTMLElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const themeRef = useRef<HTMLButtonElement>(null);
	const motionRef = useRef<BarMotion | null>(null);
	const anchorRef = useRef<HTMLElement | null>(null);
	const openerRef = useRef<HTMLButtonElement>(null);
	/** 收起后把焦点还给按下去的那个按钮；搜索按钮要等这次渲染完才能再聚焦。 */
	const restoreRef = useRef(false);

	useIsomorphicLayoutEffect(() => {
		const [bar, row, film, surface, glints, drawer, logo, slot, search, theme] = [
			barRef.current,
			rowRef.current,
			filmRef.current,
			surfaceRef.current,
			glintsRef.current,
			drawerRef.current,
			logoRef.current,
			slotRef.current,
			searchRef.current,
			themeRef.current,
		];
		if (!bar || !row || !film || !surface || !glints || !drawer) return;
		if (!logo || !slot || !search || !theme) return;
		const motion = createBarMotion(
			{ bar, row, film, surface, glints, drawer, logo, slot, search, theme },
			() => setShown(null),
		);
		motionRef.current = motion;
		return () => {
			motion.dispose();
			motionRef.current = null;
		};
	}, []);

	// 内容先进抽屉，量出高度后再鼓出来
	useIsomorphicLayoutEffect(() => {
		if (open && shown === open) {
			motionRef.current?.open(open, anchorRef.current);
			if (open === "search") inputRef.current?.focus({ preventScroll: true });
		} else if (!open) {
			motionRef.current?.close();
			if (restoreRef.current) anchorRef.current?.focus({ preventScroll: true });
			restoreRef.current = false;
		}
	}, [open, shown]);

	const close = (restoreFocus = false) => {
		if (!open) return;
		const focused = document.activeElement;
		if (focused === inputRef.current || drawerRef.current?.contains(focused)) {
			(focused as HTMLElement).blur();
			restoreRef.current = restoreFocus;
		}
		setOpen(null);
	};
	const show = (name: DrawerName, anchor: HTMLElement | null) => {
		if (name === "search") setQuery("");
		anchorRef.current = anchor;
		setOpen(name);
		setShown(name);
	};
	const toggle = (name: DrawerName) => (event: MouseEvent<HTMLElement>) => {
		if (open === name) close(true);
		else show(name, event.currentTarget);
	};
	const leave = () => close();

	const onKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
		if (event.key === "Escape" && open && !event.defaultPrevented) {
			event.preventDefault();
			close(true);
			return;
		}
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
			// 这一页由顶栏搜索，不再打开命令面板
			event.preventDefault();
			event.stopImmediatePropagation();
			if (open === "search") inputRef.current?.select();
			else show("search", openerRef.current);
		}
	});
	const onPointerDown = useEffectEvent((event: globalThis.PointerEvent) => {
		const target = event.target as Element;
		if (open && !barRef.current?.contains(target)) close();
	});
	useEffect(() => {
		const keydown = (event: globalThis.KeyboardEvent) => onKeyDown(event);
		const pointerdown = (event: globalThis.PointerEvent) => onPointerDown(event);
		window.addEventListener("keydown", keydown, true);
		window.addEventListener("pointerdown", pointerdown);
		return () => {
			window.removeEventListener("keydown", keydown, true);
			window.removeEventListener("pointerdown", pointerdown);
		};
	}, []);

	/** 上下键在输入框和结果之间走，回车打开第一篇文章。 */
	const onSearchKeyDown = (event: KeyboardEvent) => {
		const results = [
			...(drawerRef.current?.querySelectorAll<HTMLElement>("[data-result]") ?? []),
		];
		if (event.key === "Enter" && event.target === inputRef.current) {
			if (event.nativeEvent.isComposing) return;
			event.preventDefault();
			(results.find((result) => result.dataset.result === "post") ?? results[0])?.click();
			return;
		}
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		event.preventDefault();
		const stops = [inputRef.current, ...results];
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const next = Math.min(
			stops.length - 1,
			Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)),
		);
		stops[next]?.focus();
	};

	const searching = open === "search";
	const account = { user, authenticated, unread, close: leave, session };
	return (
		<header ref={barRef} className={styles.bar} style={{ viewTransitionName: "site-header" }}>
			<svg ref={filmRef} aria-hidden="true" className={styles.film}>
				<path ref={surfaceRef} className={styles.surface} />
				<path ref={glintsRef} className={styles.glints} />
			</svg>
			<div ref={rowRef} className={styles.row}>
				<Link
					ref={logoRef}
					to="/"
					aria-label="violet 首页"
					data-yield="narrow"
					className={styles.logo}
					onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
				>
					<Wordmark className={styles.letters} />
				</Link>
				<nav ref={navRef} aria-label="主导航" inert={searching} className={styles.nav}>
					<Thumb hostRef={navRef} rest={pathname} />
					{MAIN_LINKS.map(({ label, to }) => (
						<Link key={to} to={to} data-thumb="" data-yield="" className={styles.item}>
							{label}
							{to === "/chat" && session.chatUnread > 0 && (
								<Dot label={`${session.chatUnread} 条新消息`} />
							)}
						</Link>
					))}
					<button
						type="button"
						data-thumb=""
						data-yield=""
						data-current={inMore(pathname) || undefined}
						aria-expanded={open === "more"}
						className={styles.item}
						onClick={toggle("more")}
					>
						更多
						<ChevronDown aria-hidden="true" className="size-4" />
					</button>
				</nav>
				<span className="flex-1" />
				<div ref={slotRef} className={styles.slot}>
					<search
						ref={searchRef}
						data-open={searching || undefined}
						className={styles.search}
					>
						<Search aria-hidden="true" className={styles.lens} />
						<input
							ref={inputRef}
							value={query}
							placeholder="搜文章、推文和图集"
							aria-label="搜索文章、推文和图集"
							autoComplete="off"
							enterKeyHint="search"
							tabIndex={searching ? 0 : -1}
							onChange={(event) => setQuery(event.target.value)}
							onKeyDown={onSearchKeyDown}
						/>
						<button
							type="button"
							aria-label="关掉搜索"
							tabIndex={searching ? 0 : -1}
							className={styles.clear}
							onClick={() => close(true)}
						>
							<X aria-hidden="true" className="size-4.5" />
						</button>
						<button
							ref={openerRef}
							type="button"
							aria-label="搜索"
							aria-expanded={searching}
							inert={searching}
							className={styles.opener}
							onClick={toggle("search")}
						>
							<span>搜索</span>
						</button>
					</search>
				</div>
				<AppearanceButton ref={themeRef} />
				<button
					type="button"
					data-yield="narrow"
					aria-label={unread > 0 ? `菜单，${unread} 条未读` : "菜单"}
					aria-expanded={open === "more"}
					className={cn(styles.icon, styles.menu)}
					onClick={toggle("more")}
				>
					<Equal aria-hidden="true" className="size-5.5" />
					{unread > 0 && <Dot />}
				</button>
				{!authenticated ? (
					<WaterButton asChild size="sm" className={styles.mine}>
						<Link to="/login">登录</Link>
					</WaterButton>
				) : user ? (
					<button
						type="button"
						aria-label={unread > 0 ? `我的，${unread} 条未读` : "我的"}
						aria-expanded={open === "mine" || open === "messages"}
						className={cn(styles.icon, styles.mine)}
						onClick={toggle(open === "messages" ? "messages" : "mine")}
					>
						<Avatar
							size={32}
							alt=""
							name={getDisplayName(user)}
							src={avatarUrl(user.avatar_url, user.username)}
						/>
						{unread > 0 && <Dot />}
					</button>
				) : (
					<span className={cn(styles.icon, styles.mine)}>
						<Skeleton className="size-8 rounded-full" />
					</span>
				)}
			</div>
			<section
				ref={drawerRef}
				aria-label={shown ? DRAWER_LABEL[shown] : undefined}
				inert={!open}
				className={styles.drawer}
				onKeyDown={shown === "search" ? onSearchKeyDown : undefined}
			>
				{shown === "more" && <MoreDrawer {...account} onMessages={toggle("messages")} />}
				{shown === "search" && <LakeSearch query={query} onNavigate={leave} />}
				{shown === "mine" && user && (
					<MineDrawer
						{...account}
						user={user}
						onMessages={() => show("messages", anchorRef.current)}
					/>
				)}
				{user && (
					<HeaderMessages user={user} onNavigate={leave}>
						{(panel) =>
							shown === "messages" && (
								<MessagePanel {...panel} tab={tab} onTabChange={setTab} />
							)
						}
					</HeaderMessages>
				)}
			</section>
			{user && <HeaderChatToast user={user} />}
		</header>
	);
}

function Dot({ label }: { label?: string }) {
	return (
		<span className={styles.dot}>{label && <span className="sr-only">，{label}</span>}</span>
	);
}

function AppearanceButton({ ref }: { ref: React.Ref<HTMLButtonElement> }) {
	const { switchAppearance } = useAppearanceSwitcher();
	return (
		<button
			ref={ref}
			type="button"
			data-yield="narrow"
			aria-label="切换深浅色"
			className={styles.icon}
			onClick={() =>
				switchAppearance(
					document.documentElement.classList.contains("dark") ? "light" : "dark",
				)
			}
		>
			<Moon aria-hidden="true" className={cn(styles.glyph, "dark:hidden")} />
			<Sun aria-hidden="true" className={cn(styles.glyph, "not-dark:hidden")} />
		</button>
	);
}

interface AccountProps {
	user: UserDTO | null | undefined;
	authenticated: boolean;
	unread: number;
	close: () => void;
	session: ReturnType<typeof useHeaderSession>;
}

function Row({
	icon: Icon,
	label,
	detail,
	mark,
}: {
	icon: LucideIcon;
	label: ReactNode;
	detail?: string;
	mark?: ReactNode;
}) {
	return (
		<>
			<Icon aria-hidden="true" className={styles.rowIcon} />
			<span>
				<b>
					{label}
					{mark}
				</b>
				{detail && <small>{detail}</small>}
			</span>
		</>
	);
}

function LinkRow({
	link,
	mark,
	onNavigate,
}: {
	link: BarLink;
	mark?: ReactNode;
	onNavigate: () => void;
}) {
	return (
		<Link to={link.to} className={styles.entry} onClick={onNavigate}>
			<Row icon={link.icon} label={link.label} detail={link.description} mark={mark} />
		</Link>
	);
}

/** 宽屏只列放不下的几页；窄屏把主导航和账号也放进来。 */
function MoreDrawer({
	onMessages,
	...account
}: AccountProps & { onMessages: (event: MouseEvent<HTMLElement>) => void }) {
	const { user, authenticated, session, close } = account;
	return (
		<>
			<div className={styles.narrowOnly}>
				{user ? (
					<>
						<Who user={user} />
						<div className={styles.entries}>
							<AccountRows {...account} onMessages={onMessages} />
						</div>
					</>
				) : (
					!authenticated && (
						<div className={styles.who}>
							<span className="flex-1">
								<b>还没登录</b>
								<small>登录后能评论和聊天</small>
							</span>
							<WaterButton asChild size="sm">
								<Link to="/login">登录</Link>
							</WaterButton>
						</div>
					)
				)}
			</div>
			<nav aria-label="更多页面" className={styles.entries}>
				<div className={styles.narrowOnly}>
					{MAIN_LINKS.map((link) => (
						<LinkRow
							key={link.to}
							link={link}
							onNavigate={close}
							mark={link.to === "/chat" && session.chatUnread > 0 && <Dot />}
						/>
					))}
				</div>
				{MORE_LINKS.map((link) => (
					<LinkRow key={link.to} link={link} onNavigate={close} />
				))}
				<button
					type="button"
					className={styles.entry}
					onClick={() => {
						close();
						useApiDocsDialogStore.getState().open();
					}}
				>
					<Row icon={Braces} label="API 文档" detail="能调用的接口" />
				</button>
			</nav>
		</>
	);
}

function MineDrawer({
	user,
	onMessages,
	...account
}: AccountProps & { user: UserDTO; onMessages: () => void }) {
	return (
		<>
			<Who user={user} />
			<AccountRows user={user} {...account} onMessages={onMessages} />
		</>
	);
}

function Who({ user }: { user: UserDTO }) {
	return (
		<div className={styles.who}>
			<Avatar
				alt=""
				name={getDisplayName(user)}
				src={avatarUrl(user.avatar_url, user.username)}
			/>
			<span className="min-w-0 flex-1">
				<b className="truncate">{getDisplayName(user)}</b>
				<small className="truncate">
					{user.is_root ? "站长" : user.role_description || user.role}
				</small>
			</span>
		</div>
	);
}

function AccountRows({
	unread,
	close,
	session,
	onMessages,
}: AccountProps & { onMessages: (event: MouseEvent<HTMLElement>) => void }) {
	return (
		<>
			<button type="button" className={styles.entry} onClick={onMessages}>
				<Row
					icon={Bell}
					label="消息"
					detail={unread > 0 ? `${unread} 条未读` : undefined}
				/>
			</button>
			<Link to="/settings" className={styles.entry} onClick={close}>
				<Row icon={User} label="个人中心" />
			</Link>
			{session.isAdmin && (
				<Link to="/admin" className={styles.entry} onClick={close}>
					<Row icon={LayoutDashboard} label="后台管理" />
				</Link>
			)}
			<button
				type="button"
				disabled={session.loggingOut}
				className={styles.entry}
				onClick={() => {
					close();
					session.logout();
				}}
			>
				<Row icon={LogOut} label={session.loggingOut ? "正在登出" : "登出"} />
			</button>
		</>
	);
}
