import { useGoogleLogin, useGoogleOAuth } from "@react-oauth/google";
import { GithubIcon, GoogleIcon, WaterButton } from "@violet/ui";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useGithubLoginMutation, useGoogleLoginMutation } from "../api/mutations";
import { useGithubOAuth } from "../hooks/use-github-oauth";
import { useOAuthVisibility } from "../hooks/use-oauth-visibility";
import { openLinkConfirmFromError } from "../lib/open-link-confirm";
import styles from "./auth-page.module.css";
import { GoogleOAuthGate } from "./GoogleOAuthGate";

export interface OAuthEntryProps {
	csrfToken: string | undefined;
	/** 登录完要回到哪里；GitHub 会离开这一页，要带过去。 */
	redirectTo?: string;
	/** 账号表单正在提交，先别点。 */
	disabled?: boolean;
	/** 按钮下面那句分隔，例如「或者用账号」。 */
	or: string;
	onSuccess: () => void;
	onError: (message: string) => void;
}

/**
 * 登录页和注册页上面的 GitHub、Google；第一次用会直接建账号。
 *
 * @remarks 都没有配置时整块不显示。邮箱已有账号时由全局的确认弹窗接着问，这里不报错。
 */
export function OAuthEntry({
	csrfToken,
	redirectTo,
	disabled = false,
	or,
	onSuccess,
	onError,
}: OAuthEntryProps) {
	const github = useGithubLoginMutation(csrfToken);
	const google = useGoogleLoginMutation(csrfToken);
	const { showGoogle, showGithub, showOAuth } = useOAuthVisibility();
	const report = (error: Error) => {
		if (!openLinkConfirmFromError(error)) onError(error.message || "没登录成，再试一次");
	};
	const openGithub = useGithubOAuth({
		redirectTo,
		onCode: (code) => github.mutate(code, { onSuccess, onError: report }),
	});
	if (!showOAuth) return null;
	const off = disabled || !csrfToken || github.isPending || google.isPending;

	return (
		<>
			{showGoogle ? (
				<GoogleOAuthGate>
					{(sdkError) => (
						<>
							<div className={styles.providers}>
								{showGithub && (
									<GithubButton
										disabled={off}
										loading={github.isPending}
										onClick={openGithub}
									/>
								)}
								<GoogleButton
									disabled={off}
									loading={google.isPending}
									onToken={(token) =>
										google.mutate(token, { onSuccess, onError: report })
									}
								/>
							</div>
							<Problem>{sdkError}</Problem>
						</>
					)}
				</GoogleOAuthGate>
			) : (
				<div className={styles.providers}>
					<GithubButton disabled={off} loading={github.isPending} onClick={openGithub} />
				</div>
			)}
			<p className={styles.or}>{or}</p>
		</>
	);
}

function Problem({ children }: { children: ReactNode }) {
	return children ? <div className={styles.providerError}>{children}</div> : null;
}

interface ProviderButtonProps {
	disabled: boolean;
	loading: boolean;
}

function GithubButton(props: ProviderButtonProps & { onClick: () => void }) {
	return (
		<WaterButton variant="soft" aria-label="使用 GitHub 登录" {...props}>
			<GithubIcon aria-hidden="true" />
			GitHub
		</WaterButton>
	);
}

function GoogleButton({
	disabled,
	loading,
	onToken,
}: ProviderButtonProps & { onToken: (token: string) => void }) {
	const { scriptLoadedSuccessfully } = useGoogleOAuth();
	const open = useGoogleLogin({
		flow: "implicit",
		onSuccess: (response) => onToken(response.access_token),
		onError: () => toast.error("Google 登录失败，请重试"),
	});
	return (
		<WaterButton
			variant="soft"
			aria-label="使用 Google 登录"
			disabled={disabled || !scriptLoadedSuccessfully}
			loading={loading}
			onClick={() => open()}
		>
			<GoogleIcon aria-hidden="true" />
			Google
		</WaterButton>
	);
}
