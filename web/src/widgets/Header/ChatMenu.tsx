import { useMe } from "@features/auth/api/queries";
import { useChatMessageAlert } from "@features/chat/hooks/use-chat-message-alert";
import { LakePopover } from "@features/chat/ui/lake/LakePopover";
import { useNotificationPanel } from "@features/notifications/hooks/use-notification-panel";
import { usePresenceStream } from "@features/presence";
import { MessagePanel } from "@shared/ui/message-panel";
import { SpringHeight } from "@shared/ui/spring-height";
import { Link } from "@tanstack/react-router";
import { Popover, PopoverTrigger, WaterButton } from "@violet/ui";
import {
	Bell,
	ChevronLeft,
	ChevronRight,
	Ellipsis,
	Equal,
	House,
	LayoutDashboard,
	LogOut,
	type LucideIcon,
	User,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MAIN_LINKS, MORE_LINKS } from "./LakeBar/links";
import { useHeaderSession } from "./use-header-session";

type MenuPage = "main" | "notices" | "more";

/** 聊天页没有全站页头，页头管的事件流、标签页未读和登出由这里接着管。 */
export function ChatMenu() {
	const { data: user } = useMe();
	const session = useHeaderSession(user);
	usePresenceStream();
	// 在聊天页里到达的消息不弹提示，离开后也不补弹
	useChatMessageAlert({ currentUserID: user?.id, inChatRoom: true });
	return user ? <MenuPopover session={session} /> : null;
}

interface MenuPopoverProps {
	session: ReturnType<typeof useHeaderSession>;
}

function MenuPopover({ session }: MenuPopoverProps) {
	const [open, setOpen] = useState(false);
	const [page, setPage] = useState<MenuPage>("main");
	const close = () => setOpen(false);
	const notices = useNotificationPanel({ onNavigate: close });
	const { unread } = notices;
	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (next) setPage("main");
			}}
		>
			<PopoverTrigger asChild>
				<WaterButton
					iconOnly
					variant="ghost"
					className="relative"
					aria-label={unread > 0 ? `站点菜单，${unread} 条未读通知` : "站点菜单"}
				>
					<Equal className="size-6" />
					{unread > 0 && (
						<span
							aria-hidden="true"
							className="absolute top-2 right-2 size-2 rounded-full bg-destructive"
						/>
					)}
				</WaterButton>
			</PopoverTrigger>
			<LakePopover
				align="end"
				aria-label="站点菜单"
				className={page === "notices" ? "w-95" : "w-64"}
			>
				<SpringHeight>
					<div
						key={page}
						className="animate-in duration-200 fade-in motion-reduce:animate-none"
					>
						{page === "main" && (
							<nav aria-label="站点">
								<PageButton
									icon={Bell}
									label="通知"
									detail={unread > 0 ? `${unread} 条未读` : undefined}
									onClick={() => setPage("notices")}
								/>
								<MenuLink to="/" icon={House} label="首页" onClick={close} />
								{MAIN_LINKS.filter(({ to }) => to !== "/chat").map((link) => (
									<MenuLink key={link.to} {...link} onClick={close} />
								))}
								<PageButton
									icon={Ellipsis}
									label="更多页面"
									onClick={() => setPage("more")}
								/>
								<MenuLink
									to="/settings"
									icon={User}
									label="个人中心"
									onClick={close}
								/>
								{session.isAdmin && (
									<MenuLink
										to="/admin"
										icon={LayoutDashboard}
										label="后台管理"
										onClick={close}
									/>
								)}
								<button
									type="button"
									className="v-water-menu__item"
									disabled={session.loggingOut}
									onClick={() => {
										close();
										session.logout();
									}}
								>
									<LogOut />
									{session.loggingOut ? "正在登出" : "登出"}
								</button>
							</nav>
						)}
						{page === "more" && (
							<SubPage title="更多页面" onBack={() => setPage("main")}>
								<nav aria-label="更多页面">
									{MORE_LINKS.map((link) => (
										<MenuLink key={link.to} {...link} onClick={close} />
									))}
								</nav>
							</SubPage>
						)}
						{page === "notices" && (
							<SubPage title="站点菜单" onBack={() => setPage("main")}>
								<MessagePanel {...notices} tab="notice" onTabChange={() => {}} />
							</SubPage>
						)}
					</div>
				</SpringHeight>
			</LakePopover>
		</Popover>
	);
}

function MenuLink({
	to,
	icon: Icon,
	label,
	onClick,
}: {
	to: string;
	icon: LucideIcon;
	label: string;
	onClick: () => void;
}) {
	return (
		<Link to={to} className="v-water-menu__item" onClick={onClick}>
			<Icon />
			{label}
		</Link>
	);
}

function PageButton({
	icon: Icon,
	label,
	detail,
	onClick,
}: {
	icon: LucideIcon;
	label: string;
	detail?: string;
	onClick: () => void;
}) {
	return (
		<button type="button" className="v-water-menu__item" onClick={onClick}>
			<Icon />
			<span className="flex-1">{label}</span>
			{detail && <span className="text-13 text-muted-foreground">{detail}</span>}
			<ChevronRight className="size-4! text-muted-foreground" />
		</button>
	);
}

function SubPage({
	title,
	onBack,
	children,
}: {
	title: string;
	onBack: () => void;
	children: ReactNode;
}) {
	const backRef = useRef<HTMLButtonElement>(null);
	useEffect(() => backRef.current?.focus({ preventScroll: true }), []);
	return (
		<>
			<div className="flex h-11.5 items-center gap-0.5">
				<WaterButton
					ref={backRef}
					iconOnly
					variant="ghost"
					aria-label="返回"
					onClick={onBack}
				>
					<ChevronLeft className="size-6" />
				</WaterButton>
				<b className="font-semibold">{title}</b>
			</div>
			{children}
		</>
	);
}
