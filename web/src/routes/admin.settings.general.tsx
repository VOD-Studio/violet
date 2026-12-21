import { useGeneralSettings, useUpdateGeneral } from "@features/admin-settings/api/queries";
import type { GeneralSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { Field, SwitchField } from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import {
	HOME_FOOTPRINT_AGGREGATION_DEFAULT_DAYS,
	HOME_FOOTPRINT_AGGREGATION_MAX_DAYS,
	HOME_FOOTPRINT_AGGREGATION_MIN_DAYS,
} from "@features/settings/model/types";
import { createFileRoute } from "@tanstack/react-router";
import { Input, NumberInput } from "@violet/ui";
import { Controller } from "react-hook-form";

/** 基础信息子页表单值（仅本页字段） */
interface GeneralForm {
	site_name: string;
	site_url: string;
	footer_text: string;
	icp_number: string;
	police_beian: string;
	posts_per_page: number;
	overview_view_goal: number | null;
	home_footprint_enabled: boolean;
	home_footprint_aggregation_days: number;
	comments_enabled: boolean;
	comments_moderation: boolean;
	custom_emoji_max_per_user: number;
}

function GeneralSettingsPage() {
	const { register, control, formState, isLoading, isPending, onSubmit, dirtyCount, discard } =
		useSettingsForm<GeneralForm, GeneralSettingsDTO>(
			useGeneralSettings(),
			useUpdateGeneral(),
			(data) => ({
				site_name: data.site_name,
				site_url: data.site_url,
				footer_text: data.footer_text,
				icp_number: data.icp_number ?? "",
				police_beian: data.police_beian ?? "",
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
			title="站点"
			description="对所有访客生效的站点信息；每项注明在哪里显示和何时生效。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<section className="space-y-4">
				<h3 className="text-sm font-semibold">站点信息</h3>
				<Field
					label="站点名称"
					hint="页面标题、登录页、关于页与友链交换卡片使用；保存后刷新页面生效。"
				>
					<Input {...register("site_name")} />
				</Field>
				<Field
					label="站点 URL"
					hint="站点身份与友链交换卡片里的地址；修改不会为旧域名设置跳转。"
				>
					<Input {...register("site_url")} />
				</Field>
				<Field label="页脚文案" hint="显示在全站页脚；保存后刷新页面生效。">
					<Input {...register("footer_text")} />
				</Field>
				<Field label="ICP 备案号" hint="留空则隐藏，展示于站点页脚并链接至工信部备案平台。">
					<Input placeholder="例如：京ICP备2025000001号" {...register("icp_number")} />
				</Field>
				<Field
					label="公安联网备案号"
					hint="留空则隐藏，自动提取编号链接至全国互联网安全管理服务平台。"
				>
					<Input
						placeholder="例如：京公网安备 11000002000001号"
						{...register("police_beian")}
					/>
				</Field>
			</section>

			<section className="space-y-4">
				<h3 className="text-sm font-semibold">内容</h3>
				<Field label="每页文章数" hint="博客列表每页的篇数；保存后刷新列表生效。">
					<NumberInput
						{...register("posts_per_page", {
							valueAsNumber: true,
						})}
					/>
				</Field>
				<Field
					label="概览浏览目标"
					hint="按累计文章浏览量计算；留空或填 0 可关闭目标。"
					error={formState.errors.overview_view_goal?.message}
				>
					<Input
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
			</section>

			<section className="space-y-4">
				<h3 className="text-sm font-semibold">首页发布足迹</h3>
				<Controller
					control={control}
					name="home_footprint_enabled"
					render={({ field }) => (
						<SwitchField
							label="显示发布足迹"
							checked={field.value}
							onCheckedChange={field.onChange}
						/>
					)}
				/>
				<Field label="节点聚合天数">
					<NumberInput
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
			</section>

			<section className="space-y-4">
				<h3 className="text-sm font-semibold">评论</h3>
				<Controller
					control={control}
					name="comments_enabled"
					render={({ field }) => (
						<SwitchField
							label="启用评论"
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
							label="评论需审核"
							checked={field.value}
							onCheckedChange={field.onChange}
						/>
					)}
				/>
			</section>

			<section className="space-y-4">
				<h3 className="text-sm font-semibold">表情</h3>
				<Field label="自定义表情上限" hint="单用户自传加收藏合计，0 表示使用部署默认值">
					<NumberInput
						min={0}
						{...register("custom_emoji_max_per_user", {
							valueAsNumber: true,
							min: { value: 0, message: "不能为负数" },
						})}
					/>
				</Field>
			</section>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/general")({
	component: GeneralSettingsPage,
});
