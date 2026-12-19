/** 邀请注册后可授予的角色：只能是读者或作者，管理角色要在后台单独授予。 */
export const INVITE_ROLES = ["user", "author"] as const;

export type InviteRole = (typeof INVITE_ROLES)[number];

const LABELS: Record<InviteRole, string> = { user: "读者", author: "作者" };

/** 角色的中文名；未知值原样返回。 */
export function inviteRoleLabel(role: string | undefined): string {
	if (!role) return "";
	return (LABELS as Record<string, string>)[role] ?? role;
}
