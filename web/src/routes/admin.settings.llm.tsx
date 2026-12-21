import { useLlmSettings, useUpdateLlm } from "@features/admin-settings/api/queries";
import type { LlmSettingsDTO } from "@features/admin-settings/model/types";
import { SettingsSubPage } from "@features/admin-settings/ui/SettingsSubPage";
import { CredentialField, Field } from "@features/admin-settings/ui/settings-fields";
import { useSettingsForm } from "@features/admin-settings/ui/use-settings-form";
import { createFileRoute } from "@tanstack/react-router";
import { Input } from "@violet/ui";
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
			title="LLM 配置"
			description="OpenAI 协议兼容端点"
			isLoading={isLoading}
			isPending={isPending}
			onSubmit={onSubmit}
			dirtyCount={dirtyCount}
			onDiscard={discard}
		>
			<section className="space-y-4">
				<h3 className="text-sm font-semibold">LLM 配置</h3>
				<p className="text-xs text-muted-foreground">
					配置 OpenAI 协议兼容端点（OpenAI / DeepSeek / Moonshot / 通义 / 智谱 / Ollama /
					vLLM），用于「导入链接」时的 AI 公式还原等功能。保存后下一次调用生效。
				</p>
				{!configured ? (
					<p role="status" className="text-xs text-muted-foreground">
						还没有配置 API Key，AI 能力目前不可用。
					</p>
				) : null}
				<Controller
					control={control}
					name="clear_llm_api_key"
					render={({ field }) => (
						<CredentialField
							label="API Key"
							configured={configured}
							input={
								<Input
									type="password"
									autoComplete="new-password"
									placeholder="输入新的 Key 以替换，如 sk-..."
									{...register("llm_api_key")}
								/>
							}
							clear={{ checked: field.value, onCheckedChange: field.onChange }}
						/>
					)}
				/>
				<Field label="API Base URL">
					<Input {...register("llm_api_url")} placeholder="https://api.openai.com/v1" />
				</Field>
				<Field label="模型名">
					<Input {...register("llm_model")} placeholder="gpt-4o-mini" />
				</Field>
				<Field label="协议">
					<Input {...register("llm_protocol")} placeholder="openai" />
				</Field>
			</section>
		</SettingsSubPage>
	);
}

export const Route = createFileRoute("/admin/settings/llm")({
	component: LlmSettingsPage,
});
