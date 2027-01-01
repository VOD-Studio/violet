import { ChangelogPage } from "@features/changelog/ui/ChangelogPage";
import { fetchReleases, releasesKeys } from "@shared/api/releases";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/changelog")({
	loader: async ({ context }) => {
		await context.queryClient
			.ensureQueryData({ queryKey: releasesKeys.all, queryFn: fetchReleases })
			.catch(() => {});
	},
	head: () => ({
		meta: [{ title: "更新日志" }, { name: "description", content: "这个站每一版改了什么。" }],
	}),
	component: ChangelogPage,
});
