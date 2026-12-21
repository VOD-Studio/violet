import { useGithubSettings, useUpdateGithub } from "@features/admin-settings/api/queries";
import type { GithubSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import {
	CredentialField,
	Field,
	SettingsSection,
} from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Input } from "@violet/ui";
import { Controller } from "react-hook-form";

/** GitHub 子页表单值（仅本页字段） */
interface GithubForm {
	github_username: string;
	/** 新 Token；留空表示保留原值。 */
	github_token: string;
	clear_github_token: boolean;
	releases_repo: string;
}

function GithubSettingsPage() {
	const query = useGithubSettings();
	const { register, control, isLoading, isPending, onSubmit, dirtyCount, discard } =
		useSettingsForm<GithubForm, GithubSettingsDTO>(
			query,
			useUpdateGithub(),
			(data) => ({
				github_username: data.github_username,
				github_token: "",
				clear_github_token: false,
				releases_repo: data.releases_repo,
			}),
			({ github_token, clear_github_token, ...rest }) => ({
				...rest,
				...(clear_github_token
					? { github_token: "" }
					: github_token.trim()
						? { github_token: github_token.trim() }
						: {}),
			}),
		);

	return (
		<SettingsSubPage
			title="GitHub 同步"
			description="手记「进展」与关于页的更新日志从这里读取 GitHub 数据；GitHub 登录在「登录与注册」。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<SettingsSection title="账号">
				<Field label="GitHub 用户名" description="读取公开活动用">
					<Input
						{...register("github_username")}
						leading="github.com/"
						className="font-mono"
					/>
				</Field>
				<Controller
					control={control}
					name="clear_github_token"
					render={({ field }) => (
						<CredentialField
							label="Token"
							configured={query.data?.github_token_set ?? false}
							description="只读权限即可；保存后下一次同步生效"
							input={
								<Input
									type="password"
									passwordToggle
									autoComplete="new-password"
									{...register("github_token")}
								/>
							}
							clear={{ checked: field.value, onCheckedChange: field.onChange }}
						/>
					)}
				/>
			</SettingsSection>
			<SettingsSection title="更新日志">
				<Field
					label="更新日志仓库"
					description="前台「更新日志」读这个仓库的 Release；只写仓库名时 owner 取上面的用户名"
				>
					<Input
						{...register("releases_repo")}
						placeholder="violet 或 VOD-Studio/violet"
						className="font-mono"
					/>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/github")({
	component: GithubSettingsPage,
});
