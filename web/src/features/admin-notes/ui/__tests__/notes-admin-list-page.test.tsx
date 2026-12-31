import type {
	AdminNote,
	AdminNoteSummary,
	NoteSaveRequest,
} from "@features/admin-notes/model/types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NoteEditor } from "../NoteEditor";
import { NotesAdminListPage } from "../NotesAdminListPage";

const {
	mockAdminNote,
	mockCreate,
	mockSave,
	mockPublish,
	mockQuick,
	mockJournalFeed,
	mockToggleResolved,
	mockConvert,
	mockCreateNotebook,
} = vi.hoisted(() => ({
	mockToggleResolved: vi.fn(),
	mockConvert: vi.fn(),
	mockQuick: vi.fn(),
	mockJournalFeed: vi.fn(),
	mockCreateNotebook: vi.fn(),
	mockAdminNote: vi.fn<() => { data?: AdminNote; isLoading: boolean }>(),
	mockCreate: vi.fn<(request: NoteSaveRequest) => Promise<AdminNote>>(),
	mockSave: vi.fn<(request: NoteSaveRequest) => Promise<AdminNote>>(),
	mockPublish: vi.fn<() => Promise<AdminNote>>(),
}));

vi.mock("@features/admin-shared/ui/data-table", () => ({
	usePagedQuery: vi.fn(),
}));

vi.mock("@violet/ui", async (importOriginal) => ({
	...(await importOriginal<typeof import("@violet/ui")>()),
	DataTable: (props: { data: unknown[]; columns: unknown[] }) => (
		<div>
			<div data-testid="row-count">{props.data.length}</div>
			{props.data.map((row, i) => (
				<div key={i}>
					{(props.columns as { key: string; cell: (row: unknown) => ReactNode }[]).map(
						(col) => (
							<div key={col.key}>{col.cell(row as AdminNoteSummary)}</div>
						),
					)}
				</div>
			))}
		</div>
	),
}));

vi.mock("@features/admin-notes/api/queries", () => ({
	useAdminNotes: vi.fn(),
	useAdminNoteCounts: () => ({
		data: {
			all: 5,
			quick: 2,
			topic: 1,
			pitfall: 1,
			unclassified: 0,
			idea: 1,
			excerpt: 0,
			today: 2,
		},
	}),
	useAdminNotebooks: () => ({
		data: [
			{
				id: "b-1",
				author_id: "u-1",
				title: "Rust 笔记本",
				description: "所有权与并发笔记",
				sort_order: 0,
				note_count: 2,
				published_count: 1,
				created_at: "2026-09-01T00:00:00Z",
				updated_at: "2026-09-01T00:00:00Z",
			},
		],
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useAdminNote: mockAdminNote,
	useNotePostDraft: () => ({ data: null, isLoading: false }),
}));

vi.mock("@features/admin-notes/api/mutations", () => ({
	useCreateNote: () => ({ mutateAsync: mockCreate, isPending: false }),
	useSaveNote: () => ({ mutateAsync: mockSave, isPending: false }),
	usePublishNote: () => ({ mutateAsync: mockPublish, isPending: false }),
	useDeleteNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useCreateNotebook: () => ({ mutateAsync: mockCreateNotebook, isPending: false }),
	useUpdateNotebook: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useDeleteNotebook: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useConvertNoteToPostDraft: () => ({ mutate: vi.fn(), isPending: false }),
	useQuickNote: () => ({ mutate: mockQuick, isPending: false }),
	useTogglePitfallResolved: () => ({ mutate: mockToggleResolved, isPending: false }),
	useConvertListedNoteToPostDraft: () => ({ mutate: mockConvert, isPending: false }),
}));

vi.mock("@features/tags/api/queries", () => ({
	useTags: () => ({ data: [] }),
}));

vi.mock("@entities/note/api/queries", () => ({
	noteCommitDay: () => "2026-12-19",
	useNoteDayCommits: () => ({ data: undefined }),
	useJournalFeed: mockJournalFeed,
}));

vi.mock("@entities/project/api/queries", () => ({
	useProjects: () => ({
		data: [{ id: "675a602f-f596-4f71-b8c5-80627c78d202", title: "Violet" }],
	}),
}));

vi.mock("@features/editor", () => ({
	RichTextEditor: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
		<textarea
			aria-label="正文"
			value={value}
			onChange={(event) => onChange(event.target.value)}
		/>
	),
}));

vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		children,
		action,
		sticky,
	}: {
		title: string;
		children: ReactNode;
		action?: ReactNode;
		sticky?: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			{action}
			{sticky}
			{children}
		</div>
	),
}));

const denied = vi.hoisted(() => new Set<string>());
vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => !denied.has(code),
}));

vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => vi.fn(),
	Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { usePagedQuery } from "@features/admin-shared/ui/data-table";

const mockPaged = vi.mocked(usePagedQuery);

function summary(overrides: Partial<AdminNoteSummary>): AdminNoteSummary {
	return {
		id: "n-1",
		author_id: "u-1",
		title: "测试笔记",
		status: "published",
		tags: [],
		created_at: "2026-09-02T00:00:00Z",
		updated_at: "2026-09-02T00:00:00Z",
		published_at: "2026-09-02T00:00:00Z",
		excerpt: "",
		journal: {
			type: "quick",
			project_id: null,
			notebook_id: null,
			notebook_order: 0,
			pitfall: null,
		},
		...overrides,
	};
}

function setPaged(rows: AdminNoteSummary[]) {
	mockPaged.mockReturnValue({
		data: { data: rows },
		isLoading: false,
		error: null,
		refetch: vi.fn(),
		pagination: {} as never,
		setPage: vi.fn(),
	} as never);
}

function selectOption(label: string, option: string) {
	fireEvent.click(screen.getByRole("combobox", { name: label }));
	fireEvent.click(screen.getByRole("option", { name: option }));
}

beforeEach(() => {
	mockAdminNote.mockReset().mockReturnValue({ isLoading: false });
	mockCreate.mockReset();
	mockSave.mockReset();
	mockPublish.mockReset();
	mockQuick.mockReset();
	mockCreateNotebook.mockReset();
	mockJournalFeed.mockReset().mockReturnValue({
		entries: [],
		progress: null,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
		hasMore: false,
		loadingMore: false,
		loadMoreFailed: false,
		loadMore: vi.fn(),
	});
});

describe("NotesAdminListPage", () => {
	it("渲染页头、快记卡与按形态计数的筛选", () => {
		setPaged([]);
		render(<NotesAdminListPage />);
		expect(screen.getByRole("heading", { name: "笔记" })).toBeTruthy();
		expect(screen.getByRole("region", { name: "快记" })).toBeTruthy();
		expect(screen.getByRole("searchbox", { name: "搜索笔记" })).toBeTruthy();
		expect(screen.queryByRole("combobox", { name: "状态筛选" })).toBeNull();
		expect(screen.getByText("今天已经记了 2 条")).toBeTruthy();
		expect(screen.getByRole("tab", { name: /全部\s*5/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /随记\s*2/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /主题笔记\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /踩坑\s*1/ })).toBeTruthy();
		expect(screen.getByRole("tab", { name: /笔记本\s*1/ })).toBeTruthy();
	});

	it("快记一条关联项目的踩坑：存草稿只创建不发布，记下会发布", () => {
		setPaged([]);
		render(<NotesAdminListPage />);
		const save = screen.getByRole("button", { name: "存草稿" });
		expect(save.hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("textbox", { name: "快记正文" }).getAttribute("placeholder")).toBe(
			"记一句想法、摘录或随手灵感",
		);
		fireEvent.click(screen.getByRole("button", { name: "踩坑" }));
		expect(screen.getByRole("textbox", { name: "快记正文" }).getAttribute("placeholder")).toBe(
			"现象、原因、怎么修",
		);
		selectOption("关联项目", "Violet");
		fireEvent.change(screen.getByRole("textbox", { name: "快记正文" }), {
			target: { value: "连接池在高峰被打满" },
		});
		expect(screen.getByText(/现象、根因、修法/)).toBeTruthy();
		fireEvent.click(save);
		expect(mockQuick).toHaveBeenLastCalledWith(
			{
				request: {
					title: "",
					content_md: "连接池在高峰被打满",
					tags: [],
					journal: {
						type: "pitfall",
						project_id: "675a602f-f596-4f71-b8c5-80627c78d202",
						notebook_id: null,
						notebook_order: 0,
						pitfall: { symptom: "", cause: "", remedy: "", resolved: false, code: "" },
					},
				},
				publish: false,
			},
			expect.anything(),
		);
		fireEvent.click(screen.getByRole("button", { name: "记下" }));
		expect(mockQuick).toHaveBeenLastCalledWith(
			expect.objectContaining({ publish: true }),
			expect.anything(),
		);
	});

	it("清单展示摘要、类型与解决状态、归属笔记本与关联项目", () => {
		setPaged([
			summary({
				id: "p1",
				title: "",
				excerpt: "连接池在高峰被打满",
				status: "draft",
				journal: {
					type: "pitfall",
					project_id: "675a602f-f596-4f71-b8c5-80627c78d202",
					notebook_id: "b-1",
					notebook_order: 0,
					pitfall: { symptom: "", cause: "", remedy: "", resolved: false, code: "" },
				},
			}),
		]);
		render(<NotesAdminListPage />);
		expect(screen.getByText("连接池在高峰被打满")).toBeTruthy();
		expect(screen.getByText("未解决")).toBeTruthy();
		expect(screen.getAllByText("踩坑").length).toBeGreaterThan(1);
		expect(screen.getByText("草稿")).toBeTruthy();
		expect(screen.getAllByText("Rust 笔记本").length).toBeGreaterThan(0);
		expect(screen.getAllByText("Violet").length).toBeGreaterThan(0);
	});

	it("切换到笔记本标签页可展示与新建笔记本", async () => {
		setPaged([]);
		mockCreateNotebook.mockResolvedValue({
			id: "b-2",
			author_id: "u-1",
			title: "Go 笔记",
			description: "",
			sort_order: 1,
			note_count: 0,
			published_count: 0,
			created_at: "2026-09-02T00:00:00Z",
			updated_at: "2026-09-02T00:00:00Z",
		});
		render(<NotesAdminListPage />);
		const tab = screen.getByRole("tab", { name: /笔记本/ });
		fireEvent.mouseDown(tab);
		fireEvent.click(tab);
		expect(screen.getByText("Rust 笔记本")).toBeTruthy();
		expect(screen.getByText("1/2 篇")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "新建笔记本" }));
		fireEvent.change(screen.getByRole("textbox", { name: "名称" }), {
			target: { value: "Go 笔记" },
		});
		fireEvent.click(screen.getByRole("button", { name: "创建" }));
		await waitFor(() =>
			expect(mockCreateNotebook).toHaveBeenCalledWith({
				title: "Go 笔记",
				description: "",
			}),
		);
	});

	it("仓库进展是只读视图，注明来源且不显示搜索框", () => {
		setPaged([]);
		mockJournalFeed.mockReturnValue({
			entries: [
				{
					kind: "progress",
					progress: {
						day: "2026-12-19",
						project: { id: "p", title: "Violet", slug: "violet" },
						first_at: "2026-12-19T01:00:00Z",
						last_at: "2026-12-19T03:00:00Z",
						commit_count: 3,
						release_count: 0,
						summary: "补齐手记快记",
						commits: [],
						releases: [],
					},
				},
			],
			progress: { state: "ready", reason: null, last_synced_at: null },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
			hasMore: false,
			loadingMore: false,
			loadMoreFailed: false,
			loadMore: vi.fn(),
		});
		render(<NotesAdminListPage />);
		fireEvent.mouseDown(screen.getByRole("tab", { name: "仓库进展" }));
		fireEvent.click(screen.getByRole("tab", { name: "仓库进展" }));
		expect(screen.getByText(/按项目和日期自动汇总。只读/)).toBeTruthy();
		expect(screen.getByText("补齐手记快记")).toBeTruthy();
		expect(screen.getByText(/3 个提交/)).toBeTruthy();
		expect(screen.queryByRole("searchbox", { name: "搜索笔记" })).toBeNull();
		expect(mockJournalFeed).toHaveBeenCalledWith({ type: "progress" });
		const tab = screen.getByRole("tab", { name: "仓库进展" });
		const panel = screen.getByRole("tabpanel");
		expect(tab.getAttribute("aria-controls")).toBe(panel.id);
		expect(panel.textContent).toContain("补齐手记快记");
	});

	it("行尾菜单：踩坑可以标为已解决，可以转成文章", async () => {
		setPaged([
			summary({
				id: "p1",
				title: "连接池",
				journal: {
					type: "pitfall",
					project_id: null,
					notebook_id: null,
					notebook_order: 0,
					pitfall: { symptom: "", cause: "", remedy: "", resolved: false, code: "" },
				},
			}),
			summary({
				id: "i1",
				title: "点子",
				journal: {
					type: "idea",
					project_id: null,
					notebook_id: null,
					notebook_order: 0,
					pitfall: null,
				},
			}),
		]);
		const user = userEvent.setup();
		render(<NotesAdminListPage />);
		await user.click(screen.getByRole("button", { name: "更多操作：连接池" }));
		await user.click(screen.getByRole("menuitem", { name: /标为已解决/ }));
		expect(mockToggleResolved).toHaveBeenCalledWith("p1", expect.anything());

		await user.click(screen.getByRole("button", { name: "更多操作：点子" }));
		expect(screen.queryByRole("menuitem", { name: /标为已解决/ })).toBeNull();
		await user.click(screen.getByRole("menuitem", { name: /转成文章/ }));
		expect(mockConvert).toHaveBeenCalledWith("i1", expect.anything());
	});

	it("转成文章只看接口要的查看笔记与新建文章两项权限", async () => {
		denied.add("note:manage");
		setPaged([
			summary({
				id: "i1",
				title: "点子",
				journal: {
					type: "idea",
					project_id: null,
					notebook_id: null,
					notebook_order: 0,
					pitfall: null,
				},
			}),
		]);
		const user = userEvent.setup();
		render(<NotesAdminListPage />);
		await user.click(screen.getByRole("button", { name: "更多操作：点子" }));
		expect(
			screen.getByRole("menuitem", { name: /转成文章/ }).getAttribute("aria-disabled"),
		).not.toBe("true");
		expect(screen.getByRole("menuitem", { name: /编辑/ }).getAttribute("aria-disabled")).toBe(
			"true",
		);
		denied.clear();
	});

	it("切到仓库进展再切回来，搜索框里还是原来的词", () => {
		setPaged([]);
		mockJournalFeed.mockReturnValue({
			entries: [],
			progress: { state: "ready", reason: null, last_synced_at: null },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
			hasMore: false,
			loadingMore: false,
			loadMoreFailed: false,
			loadMore: vi.fn(),
		});
		render(<NotesAdminListPage />);
		const search = screen.getByRole("searchbox", { name: "搜索笔记" });
		fireEvent.change(search, { target: { value: "连接池" } });
		fireEvent.keyDown(search, { key: "Enter" });
		for (const name of ["仓库进展", /全部/]) {
			const tab = screen.getByRole("tab", { name });
			fireEvent.mouseDown(tab);
			fireEvent.click(tab);
		}
		expect(
			(screen.getByRole("searchbox", { name: "搜索笔记" }) as HTMLInputElement).value,
		).toBe("连接池");
	});

	it("无标题笔记行以 ID 前缀兜底显示", () => {
		setPaged([
			summary({ id: "abc12345-xxxx", title: "" }),
			summary({ id: "n2", title: "有标题" }),
		]);
		render(<NotesAdminListPage />);
		expect(screen.getByText("（无标题）abc12345")).toBeTruthy();
		expect(screen.getByText("有标题")).toBeTruthy();
	});

	it("快记卡里的完整编辑能够唤起抽屉", () => {
		setPaged([]);
		render(<NotesAdminListPage />);
		const createButton = screen.getByRole("button", { name: "完整编辑" });
		fireEvent.click(createButton);
		expect(screen.getByRole("dialog")).toBeTruthy();
		expect(screen.getByText("新建笔记", { selector: "h2" })).toBeTruthy();
	});

	it("在抽屉创建踩坑笔记，并可重新打开查看已保存的字段", async () => {
		const journal = {
			type: "pitfall",
			project_id: "675a602f-f596-4f71-b8c5-80627c78d202",
			notebook_id: null,
			notebook_order: 0,
			pitfall: {
				symptom: "请求超时",
				cause: "连接池耗尽",
				remedy: "释放连接",
				resolved: true,
				code: "defer conn.Close()",
			},
		} satisfies AdminNote["journal"];
		const saved: AdminNote = {
			...summary({ title: "连接池" }),
			content_md: "正文",
			content_html: "<p>正文</p>",
			journal,
		};
		setPaged([]);
		mockCreate.mockResolvedValue(saved);
		const page = render(<NotesAdminListPage />);
		fireEvent.click(screen.getByRole("button", { name: "完整编辑" }));
		expect(screen.getByRole("combobox", { name: "形态" }).textContent).toBe("随记");
		fireEvent.change(screen.getByRole("textbox", { name: "笔记标题" }), {
			target: { value: "连接池" },
		});
		fireEvent.change(screen.getByRole("textbox", { name: "正文" }), {
			target: { value: "正文" },
		});
		selectOption("形态", "踩坑");
		selectOption("关联项目", "Violet");
		fireEvent.change(screen.getByRole("textbox", { name: "现象" }), {
			target: { value: "请求超时" },
		});
		fireEvent.change(screen.getByRole("textbox", { name: "根因" }), {
			target: { value: "连接池耗尽" },
		});
		fireEvent.change(screen.getByRole("textbox", { name: "修法" }), {
			target: { value: "释放连接" },
		});
		fireEvent.click(screen.getByRole("checkbox", { name: "已解决" }));
		fireEvent.change(screen.getByRole("textbox", { name: "代码" }), {
			target: { value: "defer conn.Close()" },
		});
		fireEvent.click(screen.getByRole("button", { name: "创建" }));
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(mockCreate).toHaveBeenCalledWith({
			title: "连接池",
			content_md: "正文",
			tags: [],
			journal,
		});

		setPaged([{ ...saved, excerpt: "正文" }]);
		mockAdminNote.mockReturnValue({ data: saved, isLoading: false });
		page.rerender(<NotesAdminListPage />);
		fireEvent.click(screen.getByRole("button", { name: "连接池" }));
		expect(screen.getByRole("combobox", { name: "关联项目" }).textContent).toBe("Violet");
		expect(screen.getByRole("checkbox", { name: "已解决" }).getAttribute("aria-checked")).toBe(
			"true",
		);
		expect(screen.getByDisplayValue("defer conn.Close()")).toBe(
			screen.getByRole("textbox", { name: "代码" }),
		);
		expect(screen.getByRole("link", { name: "查看前台公开页" }).getAttribute("href")).toBe(
			"/notes/n-1",
		);
	});
});

describe("NoteEditor", () => {
	it("切换形态和清除关联后保存空值，并允许发布", async () => {
		const note: AdminNote = {
			...summary({ status: "draft", published_at: null }),
			content_md: "正文",
			content_html: "<p>正文</p>",
			journal: {
				type: "pitfall",
				project_id: "675a602f-f596-4f71-b8c5-80627c78d202",
				notebook_id: null,
				notebook_order: 0,
				pitfall: {
					symptom: "旧现象",
					cause: "",
					remedy: "",
					resolved: false,
					code: "",
				},
			},
		};
		mockAdminNote.mockReturnValue({ data: note, isLoading: false });
		const editor = render(<NoteEditor id={note.id} />);
		expect(screen.getByDisplayValue("旧现象")).toBe(
			screen.getByRole("textbox", { name: "现象" }),
		);
		selectOption("形态", "主题笔记");
		selectOption("关联项目", "不关联项目");
		expect(screen.queryByRole("textbox", { name: "现象" })).toBeNull();
		selectOption("形态", "踩坑");
		expect(screen.queryByDisplayValue("旧现象")).toBeNull();
		selectOption("形态", "主题笔记");
		expect(screen.getByText(/未保存/)).toBeTruthy();

		// 同一笔记的后台刷新不能覆盖编辑中的形态或项目。
		mockAdminNote.mockReturnValue({ data: { ...note }, isLoading: false });
		editor.rerender(<NoteEditor id={note.id} />);
		expect(screen.getByRole("combobox", { name: "形态" }).textContent).toBe("主题笔记");

		const journal = {
			type: "topic",
			project_id: null,
			notebook_id: null,
			notebook_order: 0,
			pitfall: null,
		} as const;
		mockSave.mockResolvedValue({ ...note, journal });
		mockPublish.mockResolvedValue({ ...note, journal, status: "published" });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		await waitFor(() => expect(screen.queryByText(/未保存/)).toBeNull());
		expect(mockSave).toHaveBeenCalledWith({
			title: note.title,
			content_md: "正文",
			tags: [],
			journal,
		});
		fireEvent.click(screen.getByRole("button", { name: "发布" }));
		expect(mockPublish).toHaveBeenCalledOnce();
	});
});
