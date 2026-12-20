/**
 * 注册页打开的邀请令牌在本标签页内暂存，用户转去登录页用 Google / GitHub
 * 首次登录时一并带上；登录成功或链接失效后清掉。
 */
const KEY = "violet:pending-invite";

export function rememberInvite(token: string): void {
	try {
		window.sessionStorage.setItem(KEY, token);
	} catch {
		// 隐私模式等不可写时只影响第三方登录带邀请，邮箱注册仍从地址栏读取。
	}
}

export function pendingInvite(): string | undefined {
	try {
		return window.sessionStorage.getItem(KEY) ?? undefined;
	} catch {
		return undefined;
	}
}

export function forgetInvite(): void {
	try {
		window.sessionStorage.removeItem(KEY);
	} catch {
		// 同上
	}
}
