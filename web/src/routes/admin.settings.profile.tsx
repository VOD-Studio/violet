import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import { useProfileSettings, useUpdateProfile } from "@features/admin-settings/api/queries";
import type { ProfileSettingsDTO } from "@features/admin-settings/model/types";
import { useAboutSectionsForm } from "@features/admin-settings/ui/about-sections";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { Field, SettingsSection } from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Input, Textarea } from "@violet/ui";

// 「关于页」博主资料表单值：头像、标语、名片、技能、社交与简介；区块顺序在同一页另一张表单里。
interface ProfileForm {
	bio: string;
	avatar_url: string;
	tagline: string;
	profile_role: string;
	profile_location: string;
	available_for: string;
	skills_strong: string;
	skills_learning: string;
	skills_interests: string;
	social_twitter: string;
	social_mastodon: string;
	social_email: string;
	social_rss: string;
	social_bilibili: string;
}

/**
 * 「关于页」设置：博主资料、联系方式和区块顺序在同一页。
 * 两组数据分属两个接口，各自记改动；底部保存条合计改动数，保存时只提交有改动的那组。
 */
function AboutPageSettings() {
	const profile = useSettingsForm<ProfileForm, ProfileSettingsDTO>(
		useProfileSettings(),
		useUpdateProfile(),
		(data) => ({
			bio: data.bio,
			avatar_url: data.avatar_url,
			tagline: data.tagline,
			profile_role: data.profile_role,
			profile_location: data.profile_location,
			available_for: data.available_for,
			skills_strong: data.skills_strong,
			skills_learning: data.skills_learning,
			skills_interests: data.skills_interests,
			social_twitter: data.social_twitter,
			social_mastodon: data.social_mastodon,
			social_email: data.social_email,
			social_rss: data.social_rss,
			social_bilibili: data.social_bilibili,
		}),
	);
	const sections = useAboutSectionsForm();
	const { register, watch, setValue } = profile;

	return (
		<SettingsSubPage
			title="关于页"
			description="关于页上的博主资料、联系方式和区块顺序。"
			isLoading={profile.isLoading || sections.isLoading}
			isPending={profile.isPending || sections.isPending}
			onSubmit={(event) => {
				event.preventDefault();
				if (profile.dirtyCount > 0) void profile.onSubmit();
				if (sections.dirtyCount > 0) void sections.onSubmit();
			}}
			dirtyCount={profile.dirtyCount + sections.dirtyCount}
			onDiscard={() => {
				profile.discard();
				sections.discard();
			}}
		>
			<SettingsSection title="博主资料">
				<Field label="头像" description="关于页顶部的头像。">
					<AvatarPicker
						value={watch("avatar_url")}
						onChange={(file) =>
							setValue("avatar_url", file?.url ?? "", { shouldDirty: true })
						}
					/>
				</Field>
				<Field label="一句话标语" description="名字下面那一行。">
					<Input {...register("tagline")} placeholder="如：全栈开发者 / 独立创造者" />
				</Field>
				<Field label="个人简介" description="支持换行。">
					<Textarea rows={4} {...register("bio")} />
				</Field>
				<Field label="所在地">
					<Input {...register("profile_location")} />
				</Field>
				<Field label="接活与合作" description="在关于页显示一枚状态标签。">
					<Input {...register("available_for")} placeholder="如：开放合作机会" />
				</Field>
				<Field label="擅长" description="逗号分隔，显示为标签。">
					<Input {...register("skills_strong")} />
				</Field>
				<Field label="在学" description="逗号分隔。">
					<Input {...register("skills_learning")} />
				</Field>
				<Field label="兴趣" description="逗号分隔。">
					<Input {...register("skills_interests")} />
				</Field>
			</SettingsSection>

			<SettingsSection title="联系方式" note="留空的不显示">
				<Field label="Twitter">
					<Input {...register("social_twitter")} placeholder="https://twitter.com/..." />
				</Field>
				<Field label="Mastodon">
					<Input {...register("social_mastodon")} placeholder="https://..." />
				</Field>
				<Field label="Email">
					<Input type="email" {...register("social_email")} />
				</Field>
				<Field label="RSS">
					<Input {...register("social_rss")} placeholder="https://.../rss" />
				</Field>
				<Field label="Bilibili">
					<Input {...register("social_bilibili")} placeholder="https://..." />
				</Field>
			</SettingsSection>

			<SettingsSection title="区块">
				<Field
					label="顺序与显示"
					description="拖动手柄排序；关掉的区块不在关于页出现，没配置过的默认关闭"
				>
					<div>{sections.editor}</div>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/profile")({
	component: AboutPageSettings,
});
