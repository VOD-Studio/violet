import { useLlmSettings, useUpdateLlm } from "@features/admin-settings/api/queries";
import type { LlmSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import {
	CredentialField,
	Field,
	SettingsSection,
} from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Alert, Input, Segmented } from "@violet/ui";
import { Controller } from "react-hook-form";

/** LLM 配置子页表单值（仅本页字段） */
interface LlmForm {
	/** 新 API Key；留空表示保留原值。 */
	llm_api_key: string;
	clear_llm_api_key: boolean;
	llm_api_url: string;
	llm_model: string;
	llm_protocol: string;
}

function LlmSettingsPage() {
	const query = useLlmSettings();
	const { register, control, isLoading, isPending, onSubmit, dirtyCount, discard } =
		useSettingsForm<LlmForm, LlmSettingsDTO>(
			query,
			useUpdateLlm(),
			(data) => ({
				llm_api_key: "",
				clear_llm_api_key: false,
				llm_api_url: data.llm_api_url ?? "",
				llm_model: data.llm_model ?? "",
				llm_protocol: data.llm_protocol ?? "openai",
			}),
			({ llm_api_key, clear_llm_api_key, ...rest }) => ({
				...rest,
				...(clear_llm_api_key
					? { llm_api_key: "" }
					: llm_api_key.trim()
						? { llm_api_key: llm_api_key.trim() }
						: {}),
			}),
		);
	const configured = query.data?.llm_api_key_set ?? false;

	return (
		<SettingsSubPage
			title="AI 模型"
			description="文章摘要、图片替代文字、导入链接时的公式还原与聊天 Bot 共用这一套模型。"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			{!configured ? (
				<Alert
					tone="info"
					compact
					title="还没有配置 API Key，摘要、替代文字与聊天 Bot 目前用不了。"
				/>
			) : null}
			<SettingsSection title="模型">
				<Field label="协议" description="目前只支持 OpenAI 兼容的接口">
					<Controller
						control={control}
						name="llm_protocol"
						render={({ field }) => (
							<Segmented
								aria-label="协议"
								value={field.value || "openai"}
								onValueChange={field.onChange}
								segments={[
									{ value: "openai", label: "OpenAI 兼容" },
									{
										value: "anthropic",
										label: "Anthropic",
										disabled: true,
										title: "暂不支持",
									},
								]}
							/>
						)}
					/>
				</Field>
				<Field
					label="API Base URL"
					description="OpenAI、DeepSeek、通义、智谱、Ollama 等兼容端点；用官方接口时留空"
				>
					<Input
						{...register("llm_api_url")}
						placeholder="https://api.openai.com/v1"
						className="font-mono"
					/>
				</Field>
				<Field label="模型名">
					<Input
						{...register("llm_model")}
						placeholder="gpt-4o-mini"
						className="font-mono"
					/>
				</Field>
				<Controller
					control={control}
					name="clear_llm_api_key"
					render={({ field }) => (
						<CredentialField
							label="API Key"
							description="保存后下一次调用生效"
							configured={configured}
							input={
								<Input
									type="password"
									passwordToggle
									autoComplete="new-password"
									placeholder="sk-..."
									{...register("llm_api_key")}
								/>
							}
							clear={{ checked: field.value, onCheckedChange: field.onChange }}
						/>
					)}
				/>
			</SettingsSection>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/llm")({
	component: LlmSettingsPage,
});
