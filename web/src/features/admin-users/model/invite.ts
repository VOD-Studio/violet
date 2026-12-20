import type { InviteRole } from "@features/auth/lib/invite-role";

/** 邀请链接的状态：撤销优先于用完，用完优先于过期。 */
export type InviteStatus = "active" | "expired" | "revoked" | "exhausted";

/** 通过某个邀请链接注册的账号 */
export interface InviteRedemptionDTO {
	user_id: string;
	username: string;
	created_at: string;
}

/** GET /admin/invites 列表项 */
export interface InviteDTO {
	id: string;
	role: InviteRole;
	/** 使用次数上限；null 表示不限 */
	max_uses: number | null;
	used_count: number;
	expires_at: string;
	revoked_at: string | null;
	status: InviteStatus;
	note: string;
	created_at: string;
	redemptions: InviteRedemptionDTO[];
}

/** POST /admin/invites 响应：令牌只在生成时返回一次，之后无法再查。 */
export interface CreatedInviteDTO extends InviteDTO {
	token: string;
}

/** POST /admin/invites 入参 */
export interface CreateInviteRequest {
	role: InviteRole;
	/** 1–90，后端默认 7 */
	expires_in_days: number;
	/** 1–1000；不传表示不限 */
	max_uses?: number;
	note?: string;
}
