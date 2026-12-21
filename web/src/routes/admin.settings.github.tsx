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
			<SettingsSection title="账号与仓库">
				<Field label="GitHub 用户名">
					<Input {...register("github_username")} />
				</Field>
				<Controller
					control={control}
					name="clear_github_token"
					render={({ field }) => (
						<CredentialField
							label="GitHub Token"
							configured={query.data?.github_token_set ?? false}
							hint="用于拉取公开仓库进展与更新日志，保存后下一次同步生效。"
							input={
								<Input
									type="password"
									autoComplete="new-password"
									placeholder="输入新的 Token 以替换"
									{...register("github_token")}
								/>
							}
							clear={{ checked: field.value, onCheckedChange: field.onChange }}
						/>
					)}
				/>
				<Field
					label="更新日志仓库"
					hint="仓库名（如 violet，owner 取上方用户名）或完整 owner/repo（如 VOD-Studio/violet）"
				>
					<Input
						{...register("releases_repo")}
						placeholder="如 violet 或 VOD-Studio/violet"
					/>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/github")({
	component: GithubSettingsPage,
});
