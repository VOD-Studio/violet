import { resumeKeys } from "@entities/resume/api/keys";
import { createDefaultPrivacyMask, createDefaultThemeConfig } from "@entities/resume/model/helpers";
import type { ResumeDetailDTO, ResumeDocument } from "@entities/resume/model/types";
import { authKeys } from "@features/auth/api/keys";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ResumeEditorPage } from "../ResumeEditorPage";

it("分享纸面按同次发布的语言、模板和纸型排版，不借用已保存的工作稿", async () => {
	const published: ResumeDocument = {
		schema_version: 1,
		basics: {
			name: "发布版姓名",
			headline: "",
			email: "",
			phone: "",
			location: "",
			website: "",
			links: [],
			summary_md: "履历摘要",
		},
		sections: [
			{
				id: "projects",
				type: "projects",
				title: "Projects",
				visible: true,
				items: [
					{
						id: "one",
						visible: true,
						title: "Project One",
						subtitle: "",
						description_md: "",
						start_date: "2025-01",
						is_current: true,
						tags: [],
					},
				],
			},
		],
	};
	const theme = createDefaultThemeConfig();
	const detail: ResumeDetailDTO = {
		id: "resume",
		owner_id: "owner",
		title: "工作稿",
		locale: "zh-CN",
		template_id: "classic-mono",
		theme_config: theme,
		draft_doc: { ...published, basics: { ...published.basics, name: "工作稿姓名" } },
		published_doc: published,
		published_presentation: {
			title: "发布版",
			locale: "en-US",
			template_id: "editorial-split",
			theme_config: { ...theme, paper_size: "Letter" },
		},
		is_published: true,
		is_primary_public: true,
		has_unpublished_changes: true,
		published_hash: "published",
		public_allow_pdf: true,
		public_privacy_mask: createDefaultPrivacyMask(),
		version: 3,
		published_at: "2026-01-01T00:00:00Z",
		created_at: "2026-01-01T00:00:00Z",
		updated_at: "2026-01-02T00:00:00Z",
	};
	const client = new QueryClient({
		defaultOptions: { queries: { staleTime: Infinity, retry: false } },
	});
	client.setQueryData(authKeys.me(), { username: "owner", permissions: ["resume:self"] });
	client.setQueryData(resumeKeys.mineDetail(detail.id), detail);
	const root = createRootRoute();
	const route = createRoute({
		getParentRoute: () => root,
		path: "/",
		component: () => <ResumeEditorPage resumeId={detail.id} initialMode="share" />,
	});
	const router = createRouter({
		routeTree: root.addChildren([route]),
		history: createMemoryHistory(),
	});
	render(
		<QueryClientProvider client={client}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
	const preview = within(await screen.findByRole("complementary", { name: "A4 实时预览" }));
	const page = within(await preview.findByRole("region", { name: "第 1 页" }));
	expect(page.getByRole("heading", { name: "发布版姓名" })).toBeTruthy();
	expect(page.getByRole("complementary")).toBeTruthy();
	expect(page.getByText("2025-01 – Present")).toBeTruthy();
	expect(preview.getByText(/Letter · 1 页/)).toBeTruthy();
});
