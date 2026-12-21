import { useGeneralSettings, useUpdateGeneral } from "@features/admin-settings/api/queries";
import type { GeneralSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import {
	HOME_FOOTPRINT_AGGREGATION_DEFAULT_DAYS,
	HOME_FOOTPRINT_AGGREGATION_MAX_DAYS,
	HOME_FOOTPRINT_AGGREGATION_MIN_DAYS,
} from "@features/settings/model/types";
import { Field, SettingsSection, SwitchField } from "@shared/ui/settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Input, NumberInput } from "@violet/ui";
import { Controller } from "react-hook-form";

/** 内容与评论子页表单值：与站点信息同属基础信息组，各页只提交自己的字段。 */
interface ContentForm {
	posts_per_page: number;
	overview_view_goal: number | null;
	home_footprint_enabled: boolean;
	home_footprint_aggregation_days: number;
	comments_enabled: boolean;
	comments_moderation: boolean;
	custom_emoji_max_per_user: number;
}

function ContentSettingsPage() {
	const { register, control, formState, isLoading, isPending, onSubmit, dirtyCount, discard } =
		useSettingsForm<ContentForm, GeneralSettingsDTO>(
			useGeneralSettings(),
			useUpdateGeneral(),
			(data) => ({
				posts_per_page: data.posts_per_page,
				overview_view_goal: data.overview_view_goal ?? null,
				home_footprint_enabled: data.home_footprint_enabled ?? true,
				home_footprint_aggregation_days:
					data.home_footprint_aggregation_days ?? HOME_FOOTPRINT_AGGREGATION_DEFAULT_DAYS,
				comments_enabled: data.comments_enabled,
				comments_moderation: data.comments_moderation,
				custom_emoji_max_per_user: data.custom_emoji_max_per_user,
			}),
		);

	return (
		<SettingsSubPage
			title="内容与评论"
			description="列表、首页足迹与评论的全站规则。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<SettingsSection title="文章列表">
				<Field
					label="每页文章数"
					description="博客列表每页显示的篇数；保存后刷新列表生效。"
				>
					<NumberInput
						min={1}
						trailing="篇"
						classNames={{ control: "max-w-50" }}
						{...register("posts_per_page", { valueAsNumber: true })}
					/>
				</Field>
			</SettingsSection>

			<SettingsSection title="首页发布足迹">
				<Controller
					control={control}
					name="home_footprint_enabled"
					render={({ field }) => (
						<SwitchField
							label="显示发布足迹"
							description="首页时间轴上标出最近发布了哪些内容。"
							checked={field.value}
							onCheckedChange={field.onChange}
						/>
					)}
				/>
				<Field
					label="节点聚合天数"
					description="这么多天内的发布合成一个节点。"
					error={formState.errors.home_footprint_aggregation_days?.message}
				>
					<NumberInput
						trailing="天"
						classNames={{ control: "max-w-50" }}
						min={HOME_FOOTPRINT_AGGREGATION_MIN_DAYS}
						max={HOME_FOOTPRINT_AGGREGATION_MAX_DAYS}
						{...register("home_footprint_aggregation_days", {
							valueAsNumber: true,
							min: {
								value: HOME_FOOTPRINT_AGGREGATION_MIN_DAYS,
								message: `不能小于 ${HOME_FOOTPRINT_AGGREGATION_MIN_DAYS} 天`,
							},
							max: {
								value: HOME_FOOTPRINT_AGGREGATION_MAX_DAYS,
								message: `不能大于 ${HOME_FOOTPRINT_AGGREGATION_MAX_DAYS} 天`,
							},
						})}
					/>
				</Field>
			</SettingsSection>

			<SettingsSection title="评论">
				<Controller
					control={control}
					name="comments_enabled"
					render={({ field }) => (
						<SwitchField
							label="允许评论"
							description="关掉后所有文章不再接受新评论，已有评论照常显示。"
							checked={field.value}
							onCheckedChange={field.onChange}
						/>
					)}
				/>
				<Controller
					control={control}
					name="comments_moderation"
					render={({ field }) => (
						<SwitchField
							label="评论先审后发"
							description="新评论要在后台通过后才公开。"
							checked={field.value}
							onCheckedChange={field.onChange}
						/>
					)}
				/>
			</SettingsSection>

			<SettingsSection title="表情">
				<Field
					label="每人自定义表情上限"
					description="上传和收藏合计；填 0 用部署时的默认值。"
					error={formState.errors.custom_emoji_max_per_user?.message}
				>
					<NumberInput
						min={0}
						trailing="个"
						classNames={{ control: "max-w-50" }}
						{...register("custom_emoji_max_per_user", {
							valueAsNumber: true,
							min: { value: 0, message: "不能为负数" },
						})}
					/>
				</Field>
			</SettingsSection>

			<SettingsSection title="概览" note="只影响后台">
				<Field
					label="浏览量目标"
					description="后台概览按累计文章浏览量显示进度；留空或填 0 不显示。"
					error={formState.errors.overview_view_goal?.message}
				>
					<Input
						trailing="次"
						inputMode="numeric"
						pattern="[0-9]+"
						title="请输入非负整数"
						{...register("overview_view_goal", {
							setValueAs: (value) =>
								value === "" || value == null ? null : Number(value),
							validate: (value) =>
								value === null ||
								(Number.isSafeInteger(value) && value >= 0) ||
								"请输入 0 至 9007199254740991 之间的整数",
						})}
					/>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/content")({
	component: ContentSettingsPage,
});
