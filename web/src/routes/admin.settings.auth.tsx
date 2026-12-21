import {
	useAuthSettings,
	useOAuthStatus,
	useUpdateAuth,
	useUpdateOAuthCredentials,
} from "@features/admin-settings/api/queries";
import { OAuthProviderSection } from "@features/admin-settings/ui/OAuthProviderSection";
import { countDirtyFields } from "@features/admin-settings/ui/SettingsSaveBar";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { SettingsSection, SwitchField } from "@features/admin-settings/ui/settings-fields";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Alert } from "@violet/ui";
import { useCallback, useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";

/** 认证子页表单值（仅本页字段） */
interface AuthForm {
	google_login_enabled: boolean;
	github_login_enabled: boolean;
	registration_invite_only: boolean;
}

/**
 * 认证设置页：第三方登录开关与 OAuth 凭据同卡同存。
 *
 * 开关控制同卡凭据输入区的显隐（表单实时值，改即预览）；已配置且生效时
 * 输入区折叠，只留脱敏预览与「修改」入口。一个保存按钮先落开关
 * （site_settings 域），凭据输入了再落凭据（env 域，留空=保持原值），
 * 成功后递增 revision（作卡片 key）重置编辑态与检测结果。
 */
function AuthSettingsPage() {
	const { data: authData, isLoading } = useAuthSettings();
	const { data: oauthStatus } = useOAuthStatus();
	const updateAuth = useUpdateAuth();
	const updateCreds = useUpdateOAuthCredentials();

	const { control, handleSubmit, reset, formState } = useForm<AuthForm>();
	const resetToSaved = useCallback(() => {
		if (authData) {
			reset({
				google_login_enabled: authData.google_login_enabled,
				github_login_enabled: authData.github_login_enabled,
				registration_invite_only: authData.registration_invite_only ?? false,
			});
		}
	}, [authData, reset]);
	useEffect(() => {
		resetToSaved();
	}, [resetToSaved]);

	const [googleId, setGoogleId] = useState("");
	const [githubId, setGithubId] = useState("");
	const [githubSecret, setGithubSecret] = useState("");
	const [credRevision, setCredRevision] = useState(0);

	const onSubmit = handleSubmit(async (values) => {
		await updateAuth.mutateAsync(values);
		// 凭据留空=保持原值，只有填了才提交
		const body: Record<string, string> = {};
		if (values.google_login_enabled && googleId.trim()) {
			body.google_client_id = googleId.trim();
		}
		if (values.github_login_enabled) {
			if (githubId.trim()) body.github_client_id = githubId.trim();
			if (githubSecret.trim()) body.github_client_secret = githubSecret.trim();
		}
		if (Object.keys(body).length > 0) {
			await updateCreds.mutateAsync(body);
			setGoogleId("");
			setGithubId("");
			setGithubSecret("");
		}
		setCredRevision((r) => r + 1);
	});

	// 开关按字段计数，凭据输入框填了就算一项改动
	const dirtyCount =
		countDirtyFields(formState.dirtyFields) +
		[googleId, githubId, githubSecret].filter((value) => value.trim()).length;
	const discard = () => {
		resetToSaved();
		setGoogleId("");
		setGithubId("");
		setGithubSecret("");
		setCredRevision((r) => r + 1);
	};

	return (
		<SettingsSubPage
			title="登录与注册"
			description="谁能注册、能用哪些方式登录。"
			isLoading={isLoading}
			isPending={updateAuth.isPending || updateCreds.isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<SettingsSection title="注册">
				<Controller
					control={control}
					name="registration_invite_only"
					render={({ field }) => (
						<SwitchField
							label="仅限邀请注册"
							description="开启后只有拿到邀请链接的人能注册，第三方账号首次登录也一样；已有账号照常登录"
							checked={field.value ?? false}
							onCheckedChange={field.onChange}
							extra={
								<Link
									to="/admin/users"
									className="text-sm text-primary underline-offset-2 hover:underline"
								>
									管理邀请链接
								</Link>
							}
						/>
					)}
				/>
			</SettingsSection>
			{oauthStatus && !oauthStatus.persisted ? (
				<Alert
					tone="warning"
					compact
					title="上次保存的 OAuth 凭据没能写入 .env，API 重启后会失效"
				/>
			) : null}
			<Controller
				control={control}
				name="google_login_enabled"
				render={({ field }) => (
					<OAuthProviderSection
						key={`google-${credRevision}`}
						name="Google"
						provider="google"
						enabled={field.value ?? false}
						onEnabledChange={field.onChange}
						status={oauthStatus?.google}
						docsUrl="https://console.cloud.google.com/apis/credentials"
						clientId={googleId}
						onClientIdChange={setGoogleId}
						clientIdPlaceholder="xxxxxxxx.apps.googleusercontent.com"
						clientIdDescription="Google Cloud 控制台里 OAuth 客户端的 ID"
						callback={{
							label: "JavaScript 来源",
							description: "填到 Google 控制台的 Authorized JavaScript origins",
							value: window.location.origin,
						}}
					/>
				)}
			/>
			<Controller
				control={control}
				name="github_login_enabled"
				render={({ field }) => (
					<OAuthProviderSection
						key={`github-${credRevision}`}
						name="GitHub"
						provider="github"
						note="和 GitHub 同步用的 Token 不是一回事"
						enabled={field.value ?? false}
						onEnabledChange={field.onChange}
						status={oauthStatus?.github}
						docsUrl={`https://github.com/settings/applications/new?redirect_uri=${encodeURIComponent(`${window.location.origin}/auth/github/callback`)}`}
						clientId={githubId}
						onClientIdChange={setGithubId}
						clientIdPlaceholder="Ov23…"
						clientIdDescription="GitHub OAuth App 的 Client ID"
						secret={{ value: githubSecret, onChange: setGithubSecret }}
						callback={{
							label: "回调地址",
							description: "填到 GitHub OAuth App 的 Authorization callback URL",
							value: `${window.location.origin}/auth/github/callback`,
						}}
					/>
				)}
			/>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/auth")({
	component: AuthSettingsPage,
});
