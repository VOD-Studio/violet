import { PageShell } from "@features/admin-layout/ui/PageShell";
import { ImagePolicyPage } from "@features/admin-settings/ui/ImagePolicyPage";
import { UploadQueuePolicyPage } from "@features/admin-settings/ui/UploadQueuePolicyPage";
import { createFileRoute } from "@tanstack/react-router";

/**
 * 「图片与上传」：图片处理与缓存、后台上传队列放在同一页，各一节。
 * 两组策略各自有版本与冲突检查，所以各自保存；保存条只在有改动的那节里出现。
 */
function MediaSettingsPage() {
	return (
		<PageShell title="图片与上传" description="上传后的处理与缓存，以及后台批量上传的并发。">
			<div className="space-y-10">
				<ImagePolicyPage embedded />
				<UploadQueuePolicyPage embedded />
			</div>
		</PageShell>
	);
}

export const Route = createFileRoute("/admin/settings/image")({
	component: MediaSettingsPage,
});
