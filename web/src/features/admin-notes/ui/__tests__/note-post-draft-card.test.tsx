import type { NotePostDraft, NotePostDraftResult } from "@features/admin-notes/model/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotePostDraftCard } from "../NotePostDraftCard";

const { mockNavigate, mockMutate, mockToast, state } = vi.hoisted(() => ({
	mockNavigate: vi.fn(),
	mockMutate: vi.fn(),
	mockToast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
	state: { existing: null as NotePostDraft | null, canCreate: true, canView: true },
}));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, params }: { children: React.ReactNode; params: { id: string } }) => (
		<a href={`/admin/posts/${params.id}`}>{children}</a>
	),
	useNavigate: () => mockNavigate,
}));

vi.mock("sonner", () => ({ toast: mockToast }));

vi.mock("@features/admin-notes/api/queries", () => ({
	useNotePostDraft: () => ({ data: state.existing, isLoading: false }),
}));

vi.mock("@features/admin-notes/api/mutations", () => ({
	useConvertNoteToPostDraft: () => ({ mutate: mockMutate, isPending: false }),
}));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => (code === "post:view" ? state.canView : state.canCreate),
}));

const draft: NotePostDraft = { post_id: "p1", title: "脚本排障", status: "draft", trashed: false };

function resolveWith(result: NotePostDraftResult) {
	mockMutate.mockImplementation(
		(_: unknown, options: { onSuccess: (r: NotePostDraftResult) => void }) =>
			options.onSuccess(result),
	);
}

describe("NotePostDraftCard", () => {
	beforeEach(() => {
		state.existing = null;
		state.canCreate = true;
		state.canView = true;
		mockNavigate.mockReset();
		mockMutate.mockReset();
		for (const fn of Object.values(mockToast)) fn.mockReset();
	});

	afterEach(() => {
		cleanup();
	});

	it("新建草稿后跳到写作工作台", () => {
		resolveWith({ post: draft, created: true });
		render(<NotePostDraftCard noteId="n1" dirty={false} />);
		fireEvent.click(screen.getByRole("button", { name: "转为文章草稿" }));
		expect(mockNavigate).toHaveBeenCalledWith({ to: "/admin/posts/$id", params: { id: "p1" } });
		expect(mockToast.success).toHaveBeenCalled();
	});

	it("重复转换时提示已有文章而不跳转", () => {
		resolveWith({ post: { ...draft, trashed: true }, created: false });
		render(<NotePostDraftCard noteId="n1" dirty />);
		expect(screen.getByText(/转换会用上次保存的版本/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "转为文章草稿" }));
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockToast.info).toHaveBeenCalledWith(expect.stringContaining("在回收站"));
	});

	it("已转出时显示文章入口与当前状态，不再提供转换按钮", () => {
		state.existing = { ...draft, status: "published" };
		render(<NotePostDraftCard noteId="n1" dirty={false} />);
		expect(screen.getByRole("link", { name: "脚本排障" }).getAttribute("href")).toBe(
			"/admin/posts/p1",
		);
		expect(screen.getByText(/当前已发布/)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "转为文章草稿" })).toBeNull();
	});

	it("没有建文章权限且从未转出时不显示", () => {
		state.canCreate = false;
		const { container } = render(<NotePostDraftCard noteId="n1" dirty={false} />);
		expect(container.textContent).toBe("");
	});

	it("没有文章查看权限时转换后不跳转，已转出的标题也不给链接", () => {
		state.canView = false;
		resolveWith({ post: draft, created: true });
		const { unmount } = render(<NotePostDraftCard noteId="n1" dirty={false} />);
		fireEvent.click(screen.getByRole("button", { name: "转为文章草稿" }));
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockToast.success).toHaveBeenCalledWith(expect.stringContaining("已转为文章草稿"));
		unmount();

		state.existing = draft;
		render(<NotePostDraftCard noteId="n1" dirty={false} />);
		expect(screen.queryByRole("link", { name: "脚本排障" })).toBeNull();
		expect(screen.getByText("脚本排障")).toBeTruthy();
	});
});
