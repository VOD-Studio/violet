import { Tag } from "@violet/ui";
import { cn } from "cn";
import type { ChatMember, ChatUser, SiteBadge } from "../model/types";

/**
 * 解析用户可展示的站点身份徽标；兼容旧接口仅返回 `is_site_owner` 时的回退。
 * 徽标文案由来源站点自定义，仅用于展示，不代表当前房间管理权限。
 */
export function resolveSiteBadges(user: ChatUser): SiteBadge[] {
	if (user.site_badges && user.site_badges.length > 0) {
		return user.site_badges;
	}
	if (user.is_site_owner) {
		return [{ label: "站长", tone: "accent" }];
	}
	return [];
}

/** 渲染用户在其所属站点上的身份徽标（本地与跨站共用同一套纯展示标签）。 */
export function UserSiteBadges({ user }: { user: ChatUser }) {
	const badges = resolveSiteBadges(user);
	if (badges.length === 0) {
		return null;
	}
	return (
		<>
			{badges.map((badge) => (
				<Tag
					key={`${badge.label}:${badge.tone ?? "neutral"}`}
					size="sm"
					tone={badge.tone === "neutral" || !badge.tone ? "neutral" : "accent"}
					className={cn(
						"shrink-0",
						badge.tone === "danger" && "bg-destructive/12 text-destructive",
					)}
				>
					{badge.label}
				</Tag>
			))}
		</>
	);
}

/** 判断成员在指定时刻是否仍处于禁言状态（到期后自动视作解除）。 */
export function isMemberSilenced(member: ChatMember | undefined, nowMs = Date.now()): boolean {
	if (!member || member.can_speak) {
		return false;
	}
	if (!member.silenced_until) {
		return true;
	}
	const untilMs = Date.parse(member.silenced_until);
	if (Number.isNaN(untilMs)) {
		return true;
	}
	return untilMs > nowMs;
}

/** 将禁言截止时间格式化为简短的剩余时长或绝对时刻文本。 */
export function formatSilenceUntil(until?: string | null, nowMs = Date.now()): string {
	if (!until) {
		return "永久";
	}
	const untilMs = Date.parse(until);
	if (Number.isNaN(untilMs)) {
		return "限时";
	}
	const remainingSec = Math.max(0, Math.ceil((untilMs - nowMs) / 1000));
	if (remainingSec < 60) {
		return "不足 1 分钟后";
	}
	const minutes = Math.ceil(remainingSec / 60);
	if (minutes < 60) {
		return `约 ${minutes} 分钟后`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `约 ${hours} 小时后`;
	}
	const days = Math.round(hours / 24);
	return `约 ${days} 天后`;
}
