import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
	FileReferencesDetail,
	MediaReferenceAudit,
	OrphanPreviewResponse,
} from "../../model/types";

const { apiGetMock, apiPostMock, apiDeleteMock } = vi.hoisted(() => ({
	apiGetMock: vi.fn(),
	apiPostMock: vi.fn(),
	apiDeleteMock: vi.fn(),
}));

vi.mock("@shared/api/request", () => ({
	apiGet: apiGetMock,
	apiPost: apiPostMock,
	apiDelete: apiDeleteMock,
	apiPatch: vi.fn(),
}));

import { MediaReferencesTab } from "../MediaReferencesTab";

function createWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
	};
}

const sampleEligibleFile = {
	id: "file-eligible",
	owner_id: "owner-1",
	purpose: "material",
	original_name: "old-unused.webp",
	url: "/uploads/material/2026/01/01/old-unused.webp",
	size: 4096,
	mime_type: "image/webp",
	width: 1200,
	height: 800,
	thumbnail: "",
	status: "ready",
	ref_count: 0,
	ref_verified_at: "2026-06-01T10:00:00Z",
	last_dereferenced_at: "2026-04-01T10:00:00Z",
	last_dereferenced_reason: "文章删除",
	created_at: "2026-01-01T00:00:00Z",
};

const sampleReferencedFile = {
	id: "file-referenced",
	owner_id: "owner-1",
	purpose: "avatar",
	original_name: "rua-avatar.webp",
	url: "/uploads/avatar/2026/01/01/rua-avatar.webp",
	size: 2048,
	mime_type: "image/webp",
	width: 256,
	height: 256,
	thumbnail: "",
	status: "ready",
	ref_count: 2,
	ref_verified_at: "2026-06-01T10:00:00Z",
	created_at: "2026-01-01T00:00:00Z",
};

const sampleUnverifiedPreview: OrphanPreviewResponse = {
	audit: null,
	protection_days: 30,
	summary: {
		eligible_count: 0,
		eligible_bytes: 0,
		protected_count: 0,
		protected_bytes: 0,
		undetermined_count: 1,
		undetermined_bytes: 4096,
	},
	items: [
		{
			file: { ...sampleEligibleFile, ref_verified_at: null },
			state: "undetermined",
			reason: "尚未完成全站引用核对，禁止判定为可清理",
			age_days: 45,
			remaining_days: 0,
			reference_count: 0,
		},
	],
	page: 1,
	limit: 20,
	total: 1,
	unresolved: [],
};

const sampleVerifiedPreview: OrphanPreviewResponse = {
	audit: {
		id: "audit-1",
		status: "completed",
		started_at: "2026-06-01T09:59:00Z",
		completed_at: "2026-06-01T10:00:00Z",
		checked_sources: ["posts", "post_versions", "chat_bots"],
		failed_sources: [],
		scanned_files: 12,
		total_references: 8,
		unresolved_count: 1,
	},
	protection_days: 30,
	summary: {
		eligible_count: 1,
		eligible_bytes: 4096,
		protected_count: 1,
		protected_bytes: 2048,
		undetermined_count: 1,
		undetermined_bytes: 1024,
	},
	items: [
		{
			file: sampleEligibleFile,
			state: "eligible",
			reason: "已完成全站核对，零引用且超出 30 天保护期",
			age_days: 45,
			remaining_days: 0,
			reference_count: 0,
		},
		{
			file: {
				...sampleEligibleFile,
				id: "file-protected",
				original_name: "recent-draft.webp",
				size: 2048,
			},
			state: "protected",
			reason: "零引用但仍在 30 天保护期内",
			age_days: 5,
			remaining_days: 25,
			reference_count: 0,
		},
	],
	page: 1,
	limit: 20,
	total: 2,
	unresolved: [
		{
			id: "unres-1",
			owner_type: "post",
			owner_id: "post-1",
			field: "content",
			kind_label: "文章正文",
			owner_title: "独库公路，六天",
			owner_href: "/admin/posts/post-1/edit",
			raw_url: "https://cdn.example.com/uploads/post/2026/01/01/fog-lake.webp",
			candidate_file_id: "file-referenced",
			reason: "外链形式疑似指向站内素材，无法自动归一",
			created_at: "2026-06-01T10:00:00Z",
		},
	],
};

const sampleReferencedDetail: FileReferencesDetail = {
	file: sampleReferencedFile,
	references: [
		{
			id: "ref-bot",
			owner_type: "chat_bot",
			owner_id: "bot-1",
			field: "avatar_id",
			kind_label: "聊天 Bot 头像",
			protection: "active",
			is_protected: false,
			owner_title: "Rua 助手",
			owner_href: "/admin/chat-bots",
			created_at: "2026-05-01T00:00:00Z",
			updated_at: "2026-05-01T00:00:00Z",
		},
		{
			id: "ref-ver",
			owner_type: "post_version",
			owner_id: "ver-1",
			field: "revision",
			kind_label: "文章历史版本",
			protection: "history",
			is_protected: true,
			owner_title: "独库公路，六天 · 历史版本",
			owner_href: "/admin/posts/post-1/edit",
			created_at: "2026-05-02T00:00:00Z",
			updated_at: "2026-05-02T00:00:00Z",
		},
	],
	unresolved: [],
	can_delete: false,
	delete_block_reason:
		"该素材仍被 2 处内容引用（聊天 Bot 头像「Rua 助手」、文章历史版本「独库公路，六天 · 历史版本」），请先解除引用后再删除",
};

const sampleEligibleDetail: FileReferencesDetail = {
	file: sampleEligibleFile,
	references: [],
	unresolved: [],
	can_delete: true,
};

describe("MediaReferencesTab", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("未完成全站核对时显示待核对与只读提示，并允许触发立即核对", async () => {
		const auditResult: MediaReferenceAudit = {
			id: "audit-new",
			status: "completed",
			started_at: "2026-06-02T00:00:00Z",
			completed_at: "2026-06-02T00:00:03Z",
			checked_sources: ["posts", "chat_bots"],
			failed_sources: [],
			scanned_files: 10,
			total_references: 4,
			unresolved_count: 0,
		};
		apiGetMock.mockImplementation((url: string) => {
			if (url === "/admin/media/orphans/preview") {
				return Promise.resolve(sampleUnverifiedPreview);
			}
			return Promise.resolve(sampleEligibleDetail);
		});
		apiPostMock.mockResolvedValue(auditResult);

		const onSelectFileId = vi.fn();
		render(
			<MediaReferencesTab canDelete selectedFileId={null} onSelectFileId={onSelectFileId} />,
			{ wrapper: createWrapper() },
		);

		expect(await screen.findByText("尚未完成全站引用核对，禁止判定为可清理")).toBeTruthy();
		expect(
			screen.getByText("只读预览：不会改动任何内容或删除文件，当前未启用自动永久删除。"),
		).toBeTruthy();
		expect(screen.getByText("待核对")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /立即核对/ }));
		await waitFor(() => {
			expect(apiPostMock).toHaveBeenCalledWith("/admin/media/references/reconcile");
		});
	});

	it("展示三类孤儿汇总、未归一路径提示与受保护的持有来源详情（含 Bot 与历史版本）", async () => {
		apiGetMock.mockImplementation((url: string) => {
			if (url === "/admin/media/orphans/preview") {
				return Promise.resolve(sampleVerifiedPreview);
			}
			if (url === "/admin/media/file-referenced/references") {
				return Promise.resolve(sampleReferencedDetail);
			}
			return Promise.resolve(sampleEligibleDetail);
		});

		const onSelectFileId = vi.fn();
		render(
			<MediaReferencesTab
				canDelete
				selectedFileId="file-referenced"
				onSelectFileId={onSelectFileId}
			/>,
			{ wrapper: createWrapper() },
		);

		// 左栏展示已核对、三类候选和未归一路径提示
		expect(await screen.findByText("已核对")).toBeTruthy();
		expect(screen.getByText("old-unused.webp")).toBeTruthy();
		expect(screen.getByText("recent-draft.webp")).toBeTruthy();
		expect(screen.getByText(/未归一路径提示（1 条）/)).toBeTruthy();
		expect(
			screen.getByText("https://cdn.example.com/uploads/post/2026/01/01/fog-lake.webp"),
		).toBeTruthy();

		// 右栏展示持有来源与受保护徽章，且拦截删除并给出原因
		expect(await screen.findByText("持有来源（2 处）")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Rua 助手" }).getAttribute("href")).toBe(
			"/admin/chat-bots",
		);
		expect(screen.getByText("历史版本受保护")).toBeTruthy();
		expect(screen.getByText(/该素材仍被 2 处内容引用/)).toBeTruthy();
		const deleteBtn = screen.getByRole("button", { name: /删除素材/ });
		expect((deleteBtn as HTMLButtonElement).disabled).toBe(true);

		// 点选左侧候选条目触发切换
		fireEvent.click(screen.getByRole("button", { name: /recent-draft\.webp/ }));
		expect(onSelectFileId).toHaveBeenCalledWith("file-protected");
	});

	it("无 media:delete 权限时隐藏立即核对与删除素材按钮，仅保留只读预览", async () => {
		apiGetMock.mockImplementation((url: string) => {
			if (url === "/admin/media/orphans/preview") {
				return Promise.resolve(sampleVerifiedPreview);
			}
			return Promise.resolve(sampleEligibleDetail);
		});

		render(
			<MediaReferencesTab
				canDelete={false}
				selectedFileId="file-eligible"
				onSelectFileId={vi.fn()}
			/>,
			{ wrapper: createWrapper() },
		);

		expect(await screen.findByText("已核对")).toBeTruthy();
		expect(await screen.findByText("持有来源（0 处）")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /立即核对/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /删除素材/ })).toBeNull();
	});

	it("可删除素材确认软删除后调用删除接口并清理选中态", async () => {
		apiGetMock.mockImplementation((url: string) => {
			if (url === "/admin/media/orphans/preview") {
				return Promise.resolve(sampleVerifiedPreview);
			}
			return Promise.resolve(sampleEligibleDetail);
		});
		apiDeleteMock.mockResolvedValue(null);

		const onSelectFileId = vi.fn();
		render(
			<MediaReferencesTab
				canDelete
				selectedFileId="file-eligible"
				onSelectFileId={onSelectFileId}
			/>,
			{ wrapper: createWrapper() },
		);

		const deleteBtn = await screen.findByRole("button", { name: /删除素材/ });
		expect((deleteBtn as HTMLButtonElement).disabled).toBe(false);
		fireEvent.click(deleteBtn);

		const confirmBtn = await screen.findByRole("button", { name: "确认删除" });
		fireEvent.click(confirmBtn);

		await waitFor(() => {
			expect(apiDeleteMock).toHaveBeenCalledWith("/admin/media/file-eligible");
		});
		await waitFor(() => {
			expect(onSelectFileId).toHaveBeenCalledWith(null);
		});
	});

	it("孤儿预览加载失败时展示错误告警", async () => {
		apiGetMock.mockRejectedValue(new Error("后端暂不可用"));

		render(<MediaReferencesTab canDelete selectedFileId={null} onSelectFileId={vi.fn()} />, {
			wrapper: createWrapper(),
		});

		expect(await screen.findByText("加载孤儿预览失败")).toBeTruthy();
		expect(screen.getByText("后端暂不可用")).toBeTruthy();
	});
});
