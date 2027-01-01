import { useUserPublicResume } from "@entities/resume/api/queries";
import { getDisplayName } from "@entities/user/model/display-name";
import type { UserDTO } from "@entities/user/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useCreateChatConversation } from "@features/chat/api/queries";
import { copyText } from "@shared/lib/clipboard";
import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";
import { avatarUrl } from "@shared/lib/image-url";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	Avatar,
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	iconProps,
	WaterButton,
	WaterMenu,
	WaterMenuContent,
	WaterMenuItem,
	WaterMenuTrigger,
} from "@violet/ui";
import {
	ArrowUpRight,
	CalendarDays,
	Ellipsis,
	FileText,
	Gauge,
	ImagePlus,
	MapPin,
	MessageCircle,
	Share2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { PublicProfile } from "../model/public-profile";
import { ProfileCoverSection } from "./ProfileCoverSection";
import styles from "./PublicProfile.module.css";

export interface ProfileHeaderProps {
	profile: PublicProfile;
	currentUser?: UserDTO | null;
}

/** 主页最上面：这个人是谁，能对他做什么。 */
export function ProfileHeader({ profile, currentUser }: ProfileHeaderProps) {
	const isSelf = currentUser?.id === profile.id;
	const name = getDisplayName(profile);
	const bio = profile.bio.trim();
	return (
		<header className={styles.header}>
			<Avatar
				src={avatarUrl(profile.avatar_url, profile.username)}
				name={name}
				alt=""
				size={96}
				className={styles.avatar}
			/>
			<div className={styles.who}>
				<h1>
					{name}
					{profile.is_bot && <span className={styles.bot}>灵伴</span>}
				</h1>
				<p className={styles.handle}>@{profile.username}</p>
				{(bio || isSelf) && (
					<p className={styles.bio} data-empty={!bio || undefined}>
						{bio || "还没写简介。"}
					</p>
				)}
				<ul className={styles.facts}>
					{profile.location && (
						<li>
							<MapPin {...iconProps(16)} aria-hidden="true" />
							{profile.location}
						</li>
					)}
					{profile.website && (
						<li>
							<a href={profile.website} target="_blank" rel="noopener noreferrer me">
								<ArrowUpRight {...iconProps(16)} aria-hidden="true" />
								{profile.website.replace(/^https?:\/\/|\/$/g, "")}
							</a>
						</li>
					)}
					<li>
						<CalendarDays {...iconProps(16)} aria-hidden="true" />
						<time dateTime={profile.created_at}>
							{joinedAt(profile.created_at)}来的
						</time>
					</li>
				</ul>
			</div>
			<div className={styles.actions}>
				{isSelf ? (
					<WaterButton variant="soft" asChild className={styles.edit}>
						<Link to="/settings">编辑资料</Link>
					</WaterButton>
				) : (
					<ChatButton userId={profile.id} signedIn={!!currentUser} />
				)}
				<MoreMenu profile={profile} self={isSelf ? currentUser : undefined} />
			</div>
		</header>
	);
}

function joinedAt(createdAt: string) {
	const [year, month] = formatDate(createdAt, "iso-date", "", SITE_TIME_ZONE).split("-");
	return `${year} 年 ${Number(month)} 月`;
}

/** 私信走现有的登录和会话授权。 */
function ChatButton({ userId, signedIn }: { userId: string; signedIn: boolean }) {
	const navigate = useNavigate();
	const chat = useCreateChatConversation();
	const start = async () => {
		if (!signedIn) {
			const { pathname, search, hash } = window.location;
			void navigate({
				to: "/login",
				search: { redirect: `${pathname}${search}${hash}` },
			});
			return;
		}
		try {
			const { id } = await chat.mutateAsync({ kind: "direct", participant_ids: [userId] });
			void navigate({ to: "/chat", search: { c: id } });
		} catch {
			toast.error("现在发不了私信，过一会儿再试");
		}
	};
	return (
		<WaterButton loading={chat.isPending} onClick={() => void start()}>
			<MessageCircle aria-hidden="true" />
			私信
		</WaterButton>
	);
}

function MoreMenu({ profile, self }: { profile: PublicProfile; self?: UserDTO }) {
	const { username } = profile;
	const [coverOpen, setCoverOpen] = useState(false);
	const hasPublicResume = Boolean(useUserPublicResume(username).data);
	const canManageResume = useHasPermission("resume:self");
	const share = async () => {
		const url = `${window.location.origin}/users/${encodeURIComponent(username)}`;
		if (await copyText(url)) toast.success("链接复制好了");
		else toast.error("没复制成，从地址栏复制吧");
	};
	return (
		<>
			<WaterMenu>
				<WaterMenuTrigger asChild>
					<WaterButton variant="ghost" iconOnly aria-label="更多">
						<Ellipsis aria-hidden="true" />
					</WaterButton>
				</WaterMenuTrigger>
				<WaterMenuContent align="end">
					<WaterMenuItem onSelect={() => void share()}>
						<Share2 {...iconProps(16)} aria-hidden="true" />
						复制主页链接
					</WaterMenuItem>
					{hasPublicResume && (
						<WaterMenuItem asChild textValue="看公开的简历">
							<Link to="/users/$username/resume" params={{ username }}>
								<FileText {...iconProps(16)} aria-hidden="true" />
								看公开的简历
							</Link>
						</WaterMenuItem>
					)}
					{self && (
						<WaterMenuItem onSelect={() => setCoverOpen(true)}>
							<ImagePlus {...iconProps(16)} aria-hidden="true" />
							换封面
						</WaterMenuItem>
					)}
					{self && canManageResume && (
						<WaterMenuItem asChild textValue="我的简历">
							<Link to="/resumes">
								<FileText {...iconProps(16)} aria-hidden="true" />
								我的简历
							</Link>
						</WaterMenuItem>
					)}
					{self && (
						<WaterMenuItem asChild textValue="我的用量">
							<Link to="/users/$username/usage" params={{ username }}>
								<Gauge {...iconProps(16)} aria-hidden="true" />
								我的用量
							</Link>
						</WaterMenuItem>
					)}
				</WaterMenuContent>
			</WaterMenu>
			{self && (
				<Dialog open={coverOpen} onOpenChange={setCoverOpen}>
					<DialogContent size="lg" aria-describedby={undefined}>
						<DialogHeader>
							<DialogTitle>换封面</DialogTitle>
						</DialogHeader>
						<ProfileCoverSection user={self} />
					</DialogContent>
				</Dialog>
			)}
		</>
	);
}
