import type { FriendLinkForm } from "../model/application-form";
import { isSiteUrl } from "./site-host";

export type ApplicationField = keyof FriendLinkForm | "code";
export type ApplicationErrors = Partial<Record<ApplicationField, string>>;

const FULL_URL = "要以 https:// 开头的完整地址";

/** 选填的地址写了就要写全。 */
export const URL_FIELDS = ["url", "avatar_url", "rss_url", "linkback_url"] as const;

/** 一项地址写得对不对；空着不算错。 */
export function urlError(value: string): string | undefined {
	return value.trim() && !isSiteUrl(value.trim()) ? FULL_URL : undefined;
}

/**
 * 送出前检查。没登录的人还要填邮箱和验证码。
 *
 * @param verification - 登录的人不用验证码，传 undefined
 * @returns 有问题的字段和说明，按表单从上到下排
 */
export function validateApplication(
	form: FriendLinkForm,
	verification: { sent: boolean; code: string } | undefined,
): ApplicationErrors {
	const errors: ApplicationErrors = {};
	if (!form.name.trim()) errors.name = "站名要写";
	if (!form.url.trim()) errors.url = "地址要写";
	for (const key of URL_FIELDS) {
		const message = urlError(form[key]);
		if (message) errors[key] = message;
	}
	if (verification) {
		if (!/^\S+@\S+\.\S+$/.test(form.contact_email.trim())) errors.contact_email = "邮箱不对";
		if (!verification.sent) errors.code = "先点「发给我」，再填收到的 6 位数";
		else if (!/^\d{6}$/.test(verification.code)) errors.code = "填邮件里的 6 位数";
	}
	return errors;
}
