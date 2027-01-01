import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { safeRedirectTarget } from "../lib/safe-redirect";

/** 登录成了以后回到原来的页面；目标不在路由表里时整页跳过去。 */
export function useFinishLogin(redirectTo: string | undefined) {
	const navigate = useNavigate();
	return async () => {
		toast.success("登录好了");
		const target = safeRedirectTarget(redirectTo);
		try {
			await navigate({ to: target, replace: true });
		} catch {
			window.location.href = target;
		}
	};
}
