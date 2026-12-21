import { getDisplayName } from "@entities/user/model/display-name";
import { AppearanceToggle } from "@features/appearance";
import { useLogout } from "@features/auth/api/mutations";
import { useMe } from "@features/auth/api/queries";
import { avatarUrl } from "@shared/lib/image-url";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	Avatar,
	iconProps,
	List,
	ListItem,
	ListItemIcon,
	ListItemTitle,
	MorphingPopover,
	MorphingPopoverContent,
	MorphingPopoverTrigger,
	Separator,
} from "@violet/ui";
import { ExternalLink, LogOut, SunMoon, UserRound } from "lucide-react";
import { toast } from "sonner";
import "./admin-account-menu.css";

/** 从分区轨上的当前会话头像展开个人资料、站点外观与登出操作。 */
export function AdminAccountMenu() {
	const { data: user } = useMe();
	const logout = useLogout();
	const navigate = useNavigate();
	if (!user) return null;

	const name = getDisplayName(user);
	const role = user.role_description?.trim() || user.role;
	const src = user.avatar_url ? avatarUrl(user.avatar_url) : undefined;
	const portrait = (
		<Avatar
			src={src}
			name={name}
			alt=""
			tone="season"
			status="online"
			statusLabel="当前会话在线"
		/>
	);
	function handleLogout() {
		logout.mutate(undefined, {
			onSuccess: () => {
				toast.success("已退出登录");
				void navigate({ to: "/", replace: true });
			},
			onError: (error) => toast.error(error.message || "退出登录失败，请重试"),
		});
	}

	return (
		<MorphingPopover className="shrink-0">
			<MorphingPopoverTrigger
				aria-label={`${name}，当前会话在线，账户菜单`}
				aria-haspopup="dialog"
				className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			>
				{portrait}
			</MorphingPopoverTrigger>
			<MorphingPopoverContent
				aria-label="账户菜单"
				radius={12}
				className="admin-account-menu w-64"
				ghost={portrait}
				portal
			>
				<div className="max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain p-1.5">
					<div className="flex items-center gap-3 px-1 py-1.5">
						<Avatar src={src} name={name} alt="" tone="season" />
						<div className="min-w-0">
							<p className="truncate text-sm font-semibold" title={name}>
								{name}
							</p>
							<p className="truncate text-xs text-muted-foreground" title={role}>
								Violet 后台 · {role}
							</p>
						</div>
					</div>
					<Separator className="my-1" />
					<List aria-label="账户导航" density="compact">
						<ListItem asChild className="rounded-lg">
							<Link to="/users/$username" params={{ username: user.username }}>
								<ListItemIcon>
									<UserRound {...iconProps(16)} />
								</ListItemIcon>
								<ListItemTitle>个人资料</ListItemTitle>
							</Link>
						</ListItem>
						<ListItem asChild className="rounded-lg">
							<Link to="/">
								<ListItemIcon>
									<ExternalLink {...iconProps(16)} />
								</ListItemIcon>
								<ListItemTitle>返回前台</ListItemTitle>
							</Link>
						</ListItem>
					</List>
					<Separator className="my-1" />
					<div className="flex min-h-10 items-center justify-between gap-3 px-2.5 py-1">
						<div className="flex min-w-0 items-center gap-3">
							<span
								className="flex size-7 shrink-0 items-center justify-center text-muted-foreground"
								aria-hidden="true"
							>
								<SunMoon {...iconProps(16)} />
							</span>
							<span className="text-sm font-medium text-foreground">外观</span>
						</div>
						<AppearanceToggle size="sm" />
					</div>
					<Separator className="my-1" />
					<List aria-label="会话操作" density="compact">
						<ListItem
							className="rounded-lg"
							onClick={handleLogout}
							disabled={logout.isPending}
						>
							<ListItemIcon>
								<LogOut {...iconProps(16)} />
							</ListItemIcon>
							<ListItemTitle>
								{logout.isPending ? "正在退出…" : "退出登录"}
							</ListItemTitle>
						</ListItem>
					</List>
				</div>
			</MorphingPopoverContent>
		</MorphingPopover>
	);
}
