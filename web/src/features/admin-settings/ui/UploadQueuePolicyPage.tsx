import { updateUploadQueueSettings } from "@entities/runtime-policy/api/client";
import { useUploadQueueSettings } from "@entities/runtime-policy/api/queries";
import { useRuntimePolicyForm } from "@features/admin-settings/hooks/use-runtime-policy-form";
import { changedPolicyFields } from "@features/admin-settings/lib/runtime-policy-changes";
import { RuntimePolicyPage } from "@features/admin-settings/ui/RuntimePolicyPage";
import { PolicyNumber } from "@features/admin-settings/ui/runtime-policy-fields";
import { SettingsSection } from "@features/admin-settings/ui/settings-fields";

export function UploadQueuePolicyPage({ embedded }: { embedded?: boolean } = {}) {
	const form = useRuntimePolicyForm(
		useUploadQueueSettings(),
		updateUploadQueueSettings,
		changedPolicyFields,
	);
	const draft = form.draft;
	return (
		<RuntimePolicyPage title="上传" form={form} embedded={embedded}>
			{draft && (
				<SettingsSection title="上传">
					<PolicyNumber
						name="max_concurrent_files"
						label="同时上传文件数（个）"
						help="后台批量上传时并行的文件数，范围 1–10；单个文件的分片仍逐片上传，改了只影响之后的调度"
						value={draft.max_concurrent_files}
						max={10}
						onChange={(max_concurrent_files) =>
							form.change({ ...draft, max_concurrent_files })
						}
					/>
				</SettingsSection>
			)}
		</RuntimePolicyPage>
	);
}
