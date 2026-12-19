import { safeRedirectTarget } from "./safe-redirect";

/** 邀请令牌是 26 位 base32；放宽到 128 位以内，格式交给后端判断。 */
const MAX_INVITE_LENGTH = 128;

/** 注册与重置只携带邮箱、站内回跳地址和邀请令牌，不传密码或验证码。 */
export function parseAuthEntrySearch(search: Record<string, unknown>): {
	redirect?: string;
	email?: string;
	invite?: string;
} {
	const redirect =
		typeof search.redirect === "string" ? safeRedirectTarget(search.redirect) : "/";
	const invite = typeof search.invite === "string" ? search.invite.trim() : "";
	return {
		...(redirect !== "/" ? { redirect } : {}),
		...(typeof search.email === "string" ? { email: search.email } : {}),
		...(invite && invite.length <= MAX_INVITE_LENGTH ? { invite } : {}),
	};
}
