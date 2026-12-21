import { createFileRoute, redirect } from "@tanstack/react-router";

/** 旧书签：上传队列并进了「图片与上传」。 */
export const Route = createFileRoute("/admin/settings/upload-queue")({
	beforeLoad: () => {
		throw redirect({ to: "/admin/settings/image", replace: true });
	},
});
