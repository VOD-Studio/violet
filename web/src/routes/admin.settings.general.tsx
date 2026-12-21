import { useGeneralSettings, useUpdateGeneral } from "@features/admin-settings/api/queries";
import type { GeneralSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { Field, SettingsSection } from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Input } from "@violet/ui";

/** 站点信息子页表单值：名称、地址、页脚与备案；列表、评论等在「内容与评论」。 */
interface SiteForm {
	site_name: string;
	site_url: string;
	footer_text: string;
	icp_number: string;
	police_beian: string;
}

function SiteSettingsPage() {
	const { register, isLoading, isPending, onSubmit, dirtyCount, discard } = useSettingsForm<
		SiteForm,
		GeneralSettingsDTO
	>(useGeneralSettings(), useUpdateGeneral(), (data) => ({
		site_name: data.site_name,
		site_url: data.site_url,
		footer_text: data.footer_text,
		icp_number: data.icp_number ?? "",
		police_beian: data.police_beian ?? "",
	}));

	return (
		<SettingsSubPage
			title="站点信息"
			description="对所有访客生效，保存后刷新页面可见。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<SettingsSection title="基本信息">
				<Field
					label="站点名称"
					description="标签页标题、登录页、关于页与友链交换卡片里都用它。"
				>
					<Input {...register("site_name")} />
				</Field>
				<Field
					label="站点 URL"
					description="友链交换卡片里的站点地址；改了不会为旧域名做跳转。"
				>
					<Input {...register("site_url")} />
				</Field>
				<Field label="页脚文案" description="显示在全站页脚。">
					<Input {...register("footer_text")} />
				</Field>
			</SettingsSection>

			<SettingsSection title="备案" note="只在页脚显示">
				<Field
					label="ICP 备案号"
					description="留空不显示；填了会在页脚显示并链接到工信部备案平台。"
				>
					<Input placeholder="例如：京ICP备2025000001号" {...register("icp_number")} />
				</Field>
				<Field
					label="公安联网备案号"
					description="留空不显示；编号会自动链接到全国互联网安全管理服务平台。"
				>
					<Input
						placeholder="例如：京公网安备 11000002000001号"
						{...register("police_beian")}
					/>
				</Field>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/general")({
	component: SiteSettingsPage,
});
