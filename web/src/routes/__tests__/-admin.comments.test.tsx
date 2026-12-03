import * as commentApi from "@features/admin-comments/api/client";
import type { AdminComment } from "@features/admin-comments/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminCommentsWorkbench } from "../admin.comments";

let grantedPermissions = new Set<string>([
	"comment:view",
	"comment:approve",
	"comment:delete",
	"moderation:view",
	"moderation:manage",
]);

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => grantedPermissions.has(code),
}));

vi.mock("@features/auth/api/queries", () => ({
	useMe: () => ({
		data: {
			id: "u-mod",
			username: "alice_mod",
			email: "mod@example.com",
			role: "admin",
		},
	}),
}));

vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		action,
		sticky,
		children,
	}: {
		title: string;
		action?: ReactNode;
		sticky?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			<div>{action}</div>
			<div>{sticky}</div>
			<div>{children}</div>
		</div>
	),
}));

vi.mock("@tanstack/react-router", () => ({
	createFileRoute: () => () => ({}),
	Link: ({
		children,
		to,
		params,
		className,
	}: {
		children: ReactNode;
		to: string;
		params?: Record<string, string>;
		className?: string;
	}) => {
		const href = params?.slug ? to.replace("$slug", params.slug) : to;
		return (
			<a href={href} className={className}>
				{children}
			</a>
		);
	},
}));

vi.mock("@features/admin-comments/api/client", () => ({
	listAllComments: vi.fn(),
	countCommentsByStatus: vi.fn(),
	approveComment: vi.fn(),
	markCommentSpam: vi.fn(),
	deleteComment: vi.fn(),
	batchUpdateComments: vi.fn(),
	replyAdminComment: vi.fn(),
	blacklistCommentAuthor: vi.fn(),
}));

const COMMENT_1: AdminComment = {
	id: "c-1",
	post_id: "p-1",
	post_title: "关于异步队列的设计",
	post_slug: "async-queue",
	depth: 0,
	author_name: "林深",
	avatar_url: "",
	author_provider: "github",
	body: "这一段的状态机解释很清楚",
	pictures: [],
	is_author: false,
	anchor: {
		block_id: "blk-1",
		start_offset: 0,
		end_offset: 10,
		selected_text: "通过单队列保证顺序消费",
		block_text_hash: "hash-1",
	},
	status: "pending",
	created_at: "2026-12-03T06:00:00Z",
	has_ip_hash: true,
	has_email: true,
};

const COMMENT_2: AdminComment = {
	id: "c-2",
	post_id: "p-2",
	post_title: "前端状态管理实践",
	post_slug: "state-management",
	parent_id: "c-parent",
	reply_to_name: "老王",
	parent_body: "原评论讨论了缓存失效策略",
	depth: 1,
	author_name: "推广机器人",
	avatar_url: "",
	body: "点击看更多 https://a.test https://b.test https://c.test",
	pictures: [],
	is_author: false,
	status: "pending",
	created_at: "2026-12-03T06:10:00Z",
	moderation_hits: [
		{
			source: "local",
			rule_type: "link_limit",
			category: "ad",
			label: "包含 3 条链接（超过上限 2）",
			action: "review",
		},
	],
	has_ip_hash: true,
	has_email: false,
};

function renderWorkbench() {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={qc}>
			<AdminCommentsWorkbench />
		</QueryClientProvider>,
	);
}

describe("AdminCommentsWorkbench (#833)", () => {
	beforeEach(() => {
		grantedPermissions = new Set([
			"comment:view",
			"comment:approve",
			"comment:delete",
			"moderation:view",
			"moderation:manage",
		]);
		vi.clearAllMocks();
		vi.mocked(commentApi.listAllComments).mockResolvedValue({
			data: [COMMENT_1, COMMENT_2],
			pagination: { page: 1, limit: 20, total: 2, total_pages: 1 },
		});
		vi.mocked(commentApi.countCommentsByStatus).mockResolvedValue({
			all: 8,
			pending: 2,
			approved: 4,
			spam: 1,
			deleted: 1,
		});
	});

	it("切换评论时不串扰草稿与批注引用，且输入框内打字不触发快捷键、按 R 不静默删除", async () => {
		renderWorkbench();

		expect(await screen.findByText("通过单队列保证顺序消费")).toBeTruthy();
		expect(screen.getByText(/@alice_mod/)).toBeTruthy();
		// 绝不出现硬编码“站长”或无依据伪造字段
		expect(screen.queryByText(/站长/)).toBeNull();
		expect(screen.queryByText(/第 6 段/)).toBeNull();

		const replyBox = screen.getByLabelText("回复内容") as HTMLTextAreaElement;
		fireEvent.change(replyBox, { target: { value: "给第一条的草稿" } });
		expect(replyBox.value).toBe("给第一条的草稿");

		// 在输入框内按 J/K/A/S 不触发切项或审核
		fireEvent.keyDown(replyBox, { key: "j" });
		fireEvent.keyDown(replyBox, { key: "a" });
		fireEvent.keyDown(replyBox, { key: "s" });
		expect(commentApi.approveComment).not.toHaveBeenCalled();
		expect(commentApi.markCommentSpam).not.toHaveBeenCalled();
		expect(screen.getByText("通过单队列保证顺序消费")).toBeTruthy();

		// 焦点移出后按 R 不静默删除
		fireEvent.keyDown(document.body, { key: "r" });
		fireEvent.keyDown(document.body, { key: "R" });
		expect(commentApi.deleteComment).not.toHaveBeenCalled();

		// 按 J 切到第二条：草稿清空、批注引用不泄漏、展示真实父评论上下文与真实风控命中
		fireEvent.keyDown(document.body, { key: "j" });
		expect(await screen.findByText("包含 3 条链接（超过上限 2）")).toBeTruthy();
		expect(screen.getByText("原评论讨论了缓存失效策略")).toBeTruthy();
		expect(screen.queryByText("通过单队列保证顺序消费")).toBeNull();
		expect((screen.getByLabelText("回复内容") as HTMLTextAreaElement).value).toBe("");
	});

	it("审核通过失败时不前进到下一条，保持当前项", async () => {
		vi.mocked(commentApi.approveComment).mockRejectedValue(new Error("网络异常"));
		renderWorkbench();

		expect(await screen.findByText("通过单队列保证顺序消费")).toBeTruthy();
		fireEvent.keyDown(document.body, { key: "a" });

		await waitFor(() => {
			expect(commentApi.approveComment).toHaveBeenCalledWith("c-1");
		});
		// 失败后仍停留在第一条
		expect(screen.getByText("通过单队列保证顺序消费")).toBeTruthy();
		expect(screen.queryByText("包含 3 条链接（超过上限 2）")).toBeNull();
	});

	it("只回复与回复并通过发送对应 approve_parent 载荷", async () => {
		vi.mocked(commentApi.replyAdminComment).mockResolvedValue({
			reply: {
				...COMMENT_1,
				id: "r-1",
				body: "收到反馈",
				author_name: "alice_mod",
				status: "approved",
			},
			parent_approved: false,
		});

		renderWorkbench();
		await screen.findByText("通过单队列保证顺序消费");

		fireEvent.change(screen.getByLabelText("回复内容"), { target: { value: "收到反馈" } });
		fireEvent.click(screen.getByRole("button", { name: "只回复" }));
		await waitFor(() => {
			expect(commentApi.replyAdminComment).toHaveBeenCalledWith("c-1", {
				body: "收到反馈",
				approve_parent: false,
			});
		});

		vi.mocked(commentApi.replyAdminComment).mockResolvedValue({
			reply: {
				...COMMENT_1,
				id: "r-2",
				body: "已核实并公开",
				author_name: "alice_mod",
				status: "approved",
			},
			parent_approved: true,
		});
		fireEvent.change(screen.getByLabelText("回复内容"), {
			target: { value: "已核实并公开" },
		});
		fireEvent.click(screen.getByRole("button", { name: "回复并通过" }));
		await waitFor(() => {
			expect(commentApi.replyAdminComment).toHaveBeenCalledWith("c-1", {
				body: "已核实并公开",
				approve_parent: true,
			});
		});
	});

	it("仅有 comment:view 时隐藏审核、删除、回复、拉黑与规则入口", async () => {
		grantedPermissions = new Set(["comment:view"]);
		renderWorkbench();

		expect(await screen.findByText("通过单队列保证顺序消费")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /通过/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /标垃圾/ })).toBeNull();
		expect(screen.queryByRole("button", { name: "删除" })).toBeNull();
		expect(screen.queryByLabelText("回复内容")).toBeNull();
		expect(screen.queryByRole("link", { name: "审核规则" })).toBeNull();
		expect(screen.queryByRole("button", { name: "拉黑作者" })).toBeNull();
	});

	it("支持全选本页与批量通过操作", async () => {
		vi.mocked(commentApi.batchUpdateComments).mockResolvedValue({ affected: 2 });
		renderWorkbench();

		await screen.findByText("通过单队列保证顺序消费");
		const selectAll = screen.getByRole("checkbox", { name: "全选当前页评论" });
		fireEvent.click(selectAll);

		const toolbar = await screen.findByRole("toolbar", { name: "批量操作" });
		expect(within(toolbar).getByText("已选 2 项")).toBeTruthy();
		fireEvent.click(within(toolbar).getByRole("button", { name: "通过" }));

		await waitFor(() => {
			expect(commentApi.batchUpdateComments).toHaveBeenCalledWith({
				ids: ["c-1", "c-2"],
				status: "approved",
			});
		});
	});

	it("已通过页签勾选时不显示批量通过按钮，垃圾页签不显示批量标垃圾按钮", async () => {
		vi.mocked(commentApi.listAllComments).mockImplementation(async (query) => {
			if (query?.status === "approved") {
				return {
					data: [{ ...COMMENT_1, status: "approved" }],
					pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
				};
			}
			if (query?.status === "spam") {
				return {
					data: [{ ...COMMENT_2, status: "spam" }],
					pagination: { page: 1, limit: 10, total: 1, total_pages: 1 },
				};
			}
			return {
				data: [COMMENT_1, COMMENT_2],
				pagination: { page: 1, limit: 10, total: 2, total_pages: 1 },
			};
		});

		renderWorkbench();
		await screen.findByText("通过单队列保证顺序消费");

		// 切到「已通过」页签并勾选一条已通过评论
		fireEvent.mouseDown(screen.getByRole("tab", { name: /已通过/ }), { button: 0 });
		await waitFor(() => {
			expect(commentApi.listAllComments).toHaveBeenCalledWith(
				expect.objectContaining({ status: "approved" }),
			);
		});
		fireEvent.click(await screen.findByRole("checkbox", { name: "全选当前页评论" }));

		const approvedToolbar = await screen.findByRole("toolbar", { name: "批量操作" });
		expect(within(approvedToolbar).queryByRole("button", { name: "通过" })).toBeNull();
		expect(within(approvedToolbar).getByRole("button", { name: "标垃圾" })).toBeTruthy();

		// 切到「垃圾」页签并勾选一条垃圾评论
		fireEvent.mouseDown(screen.getByRole("tab", { name: /垃圾/ }), { button: 0 });
		await waitFor(() => {
			expect(commentApi.listAllComments).toHaveBeenCalledWith(
				expect.objectContaining({ status: "spam" }),
			);
		});
		fireEvent.click(await screen.findByRole("checkbox", { name: "全选当前页评论" }));

		const spamToolbar = await screen.findByRole("toolbar", { name: "批量操作" });
		expect(within(spamToolbar).getByRole("button", { name: "通过" })).toBeTruthy();
		expect(within(spamToolbar).queryByRole("button", { name: "标垃圾" })).toBeNull();
	});
});
