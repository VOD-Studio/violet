import { useLogin } from "@features/auth/api/mutations";
import { useCsrfToken } from "@features/auth/api/queries";
import { useFinishLogin } from "@features/auth/hooks/use-finish-login";
import { parseAuthEntrySearch } from "@features/auth/lib/auth-entry-search";
import { safeRedirectTarget } from "@features/auth/lib/safe-redirect";
import { type LoginFormData, loginSchema } from "@features/auth/model/schemas";
import { AuthPageLayout } from "@features/auth/ui/AuthPageLayout";
import { AuthExits, AuthFailure, AuthSubmit } from "@features/auth/ui/AuthParts";
import { OAuthEntry } from "@features/auth/ui/OAuthEntry";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@shared/api/error";
import { createFileRoute, Link, redirect, useSearch } from "@tanstack/react-router";
import { WaterField, WaterInput, WaterPassword } from "@violet/ui";
import { useState } from "react";
import { useForm } from "react-hook-form";

/**
 * 后端未返回 message 时的兜底文案（按状态码）。正常路径下后端会给出
 * 明确原因（邮箱未验证 / 账户已被禁用 / 邮箱或密码错误 / 请求过于频繁等）。
 */
const FALLBACK_BY_STATUS: Record<number, string> = {
	401: "账号或密码错误",
	403: "账户不可用，请联系管理员",
	429: "请求过于频繁，请稍后再试",
};

/**
 * /login - 登录页
 *
 * useCsrfToken 自动获取 CSRF token，确保 login POST 通过 double-submit 校验。
 */
export const Route = createFileRoute("/login")({
	ssr: false,
	validateSearch: parseAuthEntrySearch,
	beforeLoad: ({ context, search }) => {
		// 已登录(网络确认)则重定向到目标页,避免已登录用户看到登录页。
		// 只认 context.auth(父路由 __root.beforeLoad 已 await getAuthSession 的准确网络判定)。
		if (context.auth.isAuthenticated && context.auth.claims) {
			throw redirect({ to: safeRedirectTarget(search.redirect), replace: true });
		}
	},
	head: () => ({ meta: [{ title: "登录" }] }),
	component: LoginPage,
});

function LoginPage() {
	const { redirect: redirectTo, email } = useSearch({ from: "/login" });
	const [failure, setFailure] = useState("");
	const {
		register,
		handleSubmit,
		formState: { errors },
	} = useForm<LoginFormData>({
		resolver: zodResolver(loginSchema),
		defaultValues: { identifier: email ?? "", password: "" },
	});
	const csrfToken = useCsrfToken();
	const login = useLogin(csrfToken);
	const finishLogin = useFinishLogin(redirectTo);

	const submit = handleSubmit((data) => {
		setFailure("");
		login.mutate(data, {
			onSuccess: finishLogin,
			onError: (error) => {
				const fallback =
					(error instanceof ApiError && FALLBACK_BY_STATUS[error.status]) ||
					"没登录成，过一会儿再试";
				setFailure(error.message || fallback);
			},
		});
	});

	return (
		<AuthPageLayout title="回来了" description="评论、批注和聊天需要登录。">
			<OAuthEntry
				csrfToken={csrfToken}
				redirectTo={redirectTo}
				disabled={login.isPending}
				or="或者用账号"
				onSuccess={finishLogin}
				onError={setFailure}
			/>
			<form onSubmit={submit} noValidate>
				<WaterField label="用户名或邮箱" error={errors.identifier?.message}>
					<WaterInput
						controlSize="lg"
						autoComplete="username"
						autoCapitalize="off"
						{...register("identifier")}
					/>
				</WaterField>
				<WaterField label="密码" error={errors.password?.message}>
					<WaterPassword
						controlSize="lg"
						autoComplete="current-password"
						{...register("password")}
					/>
				</WaterField>
				<AuthFailure>{failure}</AuthFailure>
				<AuthSubmit disabled={!csrfToken} loading={login.isPending}>
					登录
				</AuthSubmit>
			</form>
			<AuthExits>
				<Link to="/forgot-password" search={{ redirect: redirectTo, email }}>
					忘记密码
				</Link>
				<Link to="/register" search={{ redirect: redirectTo, email }}>
					还没有账号，去注册
				</Link>
			</AuthExits>
		</AuthPageLayout>
	);
}
