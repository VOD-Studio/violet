import type { EmojiGroup } from "@entities/emoji/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render as rtlRender, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const perms = vi.hoisted(() => ({ codes: new Set<string>() }));
const calls = vi.hoisted(() => ({ update: vi.fn(), size: vi.fn() }));
const data = vi.hoisted(() => ({ groups: [] as EmojiGroup[], pendingGroupId: 0 }));

vi.mock("@features/auth/hooks/usePermissions", () => ({
	useHasPermission: (code: string) => perms.codes.has(code),
}));
vi.mock("@features/admin-layout/ui/PageShell", () => ({
	PageShell: ({
		title,
		action,
		children,
	}: {
		title: string;
		action?: ReactNode;
		children: ReactNode;
	}) => (
		<div>
			<h1>{title}</h1>
			{action}
			{children}
		</div>
	),
}));
vi.mock("@features/admin-customemojis/ui/CustomEmojiAdminSection", () => ({
	CustomEmojiAdminSection: () => <p>用户表情审核</p>,
}));
vi.mock("../../api/queries", () => ({
	useAllEmojiGroupsAdmin: () => ({
		data: data.groups,
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	}),
	useGroupEmojisAdmin: (id: number) =>
		id === data.pendingGroupId
			? { data: undefined, isPending: true }
			: { data: data.groups.find((g) => g.id === id)?.emojis ?? [], isPending: false },
	useRefetchStatus: () => ({
		data: {
			state: "done",
			groups_done: 2,
			groups_total: 2,
			finished_at: "2026-11-28T03:12:00Z",
		},
	}),
	useBilibiliCookieDefault: () => ({ data: { cookie: "" } }),
}));
vi.mock("../../api/mutations", () => {
	const idle = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
	return {
		useUpdateEmojiGroup: () => ({ mutate: calls.update, isPending: false }),
		useSetEmojiGroupSize: () => ({ mutate: calls.size, isPending: false }),
		useDeleteEmojiGroup: idle,
		useCreateEmojiGroup: idle,
		useCreateEmoji: idle,
		useUpdateEmoji: idle,
		useDeleteEmoji: idle,
		useRefetchBilibiliEmojis: idle,
	};
});

import { AdminEmojiPage } from "../AdminEmojiPage";

const render = (ui: ReactNode) =>
	rtlRender(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

const groups: EmojiGroup[] = [
	{
		id: 1,
		name: "小电视",
		source: "bilibili",
		sort_order: 1,
		is_enabled: true,
		type: 2,
		meta: { size: 1 },
		emojis: [
			{ id: 11, name: "[tv_doge]", url: "/e/tv_doge.png", meta: { size: 1 } },
			{ id: 12, name: "[tv_vip]", url: "/e/tv_vip.png", meta: { size: 1, type: 2 } },
		],
	},
	{
		id: 2,
		name: "小猫",
		source: "custom",
		sort_order: 2,
		is_enabled: false,
		type: 2,
		meta: { size: 2 },
		emojis: [{ id: 21, name: "[cat_hi]", url: "/e/cat_hi.png", meta: { size: 2 } }],
	},
	{
		id: 3,
		name: "颜文字",
		source: "custom",
		sort_order: 3,
		is_enabled: true,
		type: 1,
		emojis: [{ id: 31, name: "开心", url: "", text_content: "(・∀・)" }],
	},
];

const ALL = [
	"emoji:view",
	"emoji:manage-group",
	"emoji:create",
	"emoji:delete",
	"emoji:refetch",
	"customemoji:manage",
];

beforeEach(() => {
	data.groups = groups;
	calls.update.mockReset();
	data.pendingGroupId = 0;
	calls.size.mockReset();
});
afterEach(cleanup);

describe("AdminEmojiPage", () => {
	it("左栏按来源分组列包，右栏紧凑展示控制条与表情网格，顶部收口单搜索与同步入口", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);

		const bili = screen.getByRole("region", { name: "B站同步" });
		expect(within(bili).getByText("2 个 · 小表情")).toBeTruthy();
		const custom = screen.getByRole("region", { name: "本站上传" });
		expect(within(custom).getByText("1 个 · 贴纸 · 已停用")).toBeTruthy();
		expect(within(custom).getByText("1 个 · 颜文字")).toBeTruthy();
		expect(screen.getByRole("button", { name: /B站表情同步/ })).toBeTruthy();
		expect(screen.getAllByRole("searchbox")).toHaveLength(1);

		const detail = screen.getByRole("region", { name: "小电视 详情" });
		expect(within(detail).getByText("[tv_doge]")).toBeTruthy();
		expect(within(detail).getByText("会员专属")).toBeTruthy();
		expect(within(detail).queryByRole("button", { name: "上传" })).toBeNull();
		expect(screen.getByRole("tab", { name: /表情包\s*3/ })).toBeTruthy();
	});

	it("切换到停用的包可以启用，切换尺寸走整包接口", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		fireEvent.click(screen.getByRole("button", { name: /小猫/ }));

		const detail = screen.getByRole("region", { name: "小猫 详情" });
		expect(within(detail).getByText(/停用后选择器里不再出现这个包/)).toBeTruthy();
		expect(within(detail).getByRole("button", { name: "上传" })).toBeTruthy();
		fireEvent.click(within(detail).getByRole("switch"));
		expect(calls.update).toHaveBeenCalledWith(
			{ id: 2, name: "小猫", body: { is_enabled: true } },
			expect.anything(),
		);

		fireEvent.click(within(detail).getByRole("radio", { name: "小表情" }));
		expect(calls.size).toHaveBeenCalledWith({ id: 2, size: 1 }, expect.anything());
	});

	it("尺寸采用紧凑分段单选并附像素提示，支持按需弹出效果预览", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		const small = within(detail).getByRole("radio", { name: "小表情" });
		const sticker = within(detail).getByRole("radio", { name: "贴纸" });
		expect(small.getAttribute("aria-checked")).toBe("true");
		expect(small.getAttribute("title")).toContain("20px");
		expect(sticker.getAttribute("title")).toContain("120px");
		expect(within(detail).getByRole("button", { name: "预览" })).toBeTruthy();
	});

	it("切到还没读完的包时先用占位格撑住网格，不先显示空态", () => {
		perms.codes = new Set(ALL);
		data.pendingGroupId = 2;
		render(<AdminEmojiPage />);
		fireEvent.click(screen.getByRole("button", { name: /小猫/ }));
		const detail = screen.getByRole("region", { name: "小猫 详情" });
		expect(within(detail).getByRole("status", { name: "正在读取表情" })).toBeTruthy();
		expect(within(detail).queryByText(/点上方「上传」添加表情/)).toBeNull();
	});

	it("占位格按搜索后的结果数铺，已知是空包时直接显示空态", () => {
		perms.codes = new Set(ALL);
		data.pendingGroupId = 1;
		render(<AdminEmojiPage />);
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		expect(within(detail).getByRole("status", { name: "正在读取表情" }).children).toHaveLength(
			2,
		);
		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "tv_vip" } });
		const narrowed = screen.getByRole("region", { name: "小电视 详情" });
		expect(
			within(narrowed).getByRole("status", { name: "正在读取表情" }).children,
		).toHaveLength(1);

		cleanup();
		data.groups = [{ ...groups[1], emojis: [] }];
		data.pendingGroupId = 2;
		render(<AdminEmojiPage />);
		const empty = screen.getByRole("region", { name: "小猫 详情" });
		expect(within(empty).queryByRole("status", { name: "正在读取表情" })).toBeNull();
		expect(within(empty).getByText("暂无表情")).toBeTruthy();
	});

	it("尺寸单选组只占一个 Tab 位，方向键切到下一档", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		const small = within(detail).getByRole("radio", { name: "小表情" });
		const sticker = within(detail).getByRole("radio", { name: "贴纸" });
		expect(small.tabIndex).toBe(0);
		expect(sticker.tabIndex).toBe(-1);
		fireEvent.keyDown(small, { key: "ArrowRight" });
		expect(document.activeElement).toBe(sticker);
		expect(calls.size).toHaveBeenCalledWith({ id: 1, size: 2 }, expect.anything());
	});

	it("颜文字没有尺寸档位", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		fireEvent.click(screen.getByRole("button", { name: /颜文字/ }));
		const detail = screen.getByRole("region", { name: "颜文字 详情" });
		expect(within(detail).queryByRole("radio", { name: "贴纸" })).toBeNull();
		expect(within(detail).getByText("复制时取文字")).toBeTruthy();
	});

	it("按名字找表情会筛到含该短码的包", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "cat_hi" } });
		expect(screen.queryByRole("button", { name: /小电视/ })).toBeNull();
		expect(screen.getByRole("region", { name: "小猫 详情" })).toBeTruthy();

		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "不存在" } });
		expect(screen.getByText("没有找到「不存在」")).toBeTruthy();
	});

	it("包名命中时右栏展示整包，不再按表情名过滤", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "小电视" } });
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		expect(within(detail).getByText("[tv_doge]")).toBeTruthy();
		expect(within(detail).getByText("[tv_vip]")).toBeTruthy();
	});

	it("按别名找到的表情在右栏也能看到", () => {
		perms.codes = new Set(ALL);
		data.groups = [
			{
				...groups[0],
				emojis: [
					{
						id: 11,
						name: "[tv_doge]",
						url: "/e/tv_doge.png",
						meta: { size: 1, alias: "狗头" },
					},
					{ id: 12, name: "[tv_vip]", url: "/e/tv_vip.png", meta: { size: 1 } },
				],
			},
		];
		render(<AdminEmojiPage />);
		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "狗头" } });
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		expect(within(detail).getByText("[tv_doge]")).toBeTruthy();
		expect(within(detail).queryByText("[tv_vip]")).toBeNull();
	});

	it("顶部搜索词变化时，包内表情回到第一页", () => {
		perms.codes = new Set(ALL);
		data.groups = [
			{
				...groups[0],
				emojis: Array.from({ length: 45 }, (_, i) => ({
					id: 100 + i,
					name: `[e_${String(i).padStart(2, "0")}]`,
					url: `/e/${i}.png`,
					meta: { size: 1 },
				})),
			},
		];
		render(<AdminEmojiPage />);
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		fireEvent.click(within(detail).getByRole("button", { name: "第 2 页" }));
		expect(within(detail).getByText("[e_44]")).toBeTruthy();

		fireEvent.change(screen.getByLabelText("按名字找表情"), { target: { value: "e_03" } });
		expect(
			within(screen.getByRole("region", { name: "小电视 详情" })).getByText("[e_03]"),
		).toBeTruthy();
	});

	it("只读权限看不到管理入口、同步按钮和用户上传页签", () => {
		perms.codes = new Set(["emoji:view"]);
		render(<AdminEmojiPage />);
		expect(screen.queryByRole("tab")).toBeNull();
		expect(screen.queryByRole("button", { name: /B站表情同步/ })).toBeNull();
		expect(screen.queryByRole("button", { name: "新建表情包" })).toBeNull();
		const detail = screen.getByRole("region", { name: "小电视 详情" });
		expect(within(detail).getByRole("switch").hasAttribute("disabled")).toBe(true);
		expect(within(detail).queryByRole("button", { name: /编辑表情/ })).toBeNull();
	});

	it("窄屏从包进入内容后可以返回列表", () => {
		perms.codes = new Set(ALL);
		render(<AdminEmojiPage />);
		fireEvent.click(screen.getByRole("button", { name: /小猫/ }));
		const aside = screen.getByRole("complementary", { name: "表情包分组" });
		expect(aside.className).toContain("max-lg:hidden");
		fireEvent.click(screen.getByRole("button", { name: "返回表情包" }));
		expect(aside.className).not.toContain("max-lg:hidden");
		expect(screen.getByRole("region", { name: "小猫 详情" })).toBeTruthy();
	});
});
