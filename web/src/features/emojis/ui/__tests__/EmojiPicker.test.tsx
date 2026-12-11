import type { EmojiGroup } from "@entities/emoji/model/types";
import type { MineCustomEmojisRawDTO } from "@features/customemoji/model/types";
import { EmojiPicker } from "@features/emojis/ui/EmojiPicker";
import { httpClient } from "@shared/api/http";
import { useSessionStore } from "@shared/api/session";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError } from "axios";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const groups: EmojiGroup[] = [
	{
		id: 1,
		name: "默认",
		source: "system",
		sort_order: 0,
		is_enabled: true,
		type: 2,
		emojis: [{ id: 1, name: "赞", url: "/uploads/emojis/like.png" }],
	},
	{
		id: 2,
		name: "动态",
		source: "system",
		sort_order: 1,
		is_enabled: true,
		type: 2,
		emojis: [
			{
				id: 2,
				name: "开心",
				url: "/uploads/emojis/happy.png",
				gif_url: "/uploads/emojis/happy.gif",
			},
		],
	},
];

const originalAdapter = httpClient.defaults.adapter;
let queryClient: QueryClient;
let mine: MineCustomEmojisRawDTO;
let uploadedNames: string[];
let failEndpoint: string | null;
let failedRequests: string[];

beforeEach(() => {
	mine = { owned: [], favorited: [] };
	uploadedNames = [];
	failEndpoint = null;
	failedRequests = [];
	queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	useSessionStore.setState({ sessionActive: false, sessionVersion: 0 });
	httpClient.defaults.adapter = async (config) => {
		if (config.url === failEndpoint) {
			failedRequests.push(config.url);
			throw new AxiosError("请求失败", "ERR_BAD_RESPONSE", config, undefined, {
				data: { error: "INTERNAL", message: "请求失败" },
				status: 500,
				statusText: "Internal Server Error",
				headers: {},
				config,
			});
		}
		let data: unknown;
		switch (config.url) {
			case "/emojis":
				data = groups;
				break;
			case "/custom-emojis/mine":
				data = mine;
				break;
			case "/uploads/emoji": {
				if (!(config.data instanceof FormData)) {
					throw new Error("Missing upload form");
				}
				const file = config.data.get("file");
				if (!(file instanceof File)) {
					throw new Error("Missing upload file");
				}
				uploadedNames.push(file.name);
				data = {
					url: "/uploads/emojis/created.gif",
					filename: "created.gif",
					size: file.size,
					mime_type: file.type,
				};
				break;
			}
			case "/custom-emojis": {
				const body = JSON.parse(config.data);
				mine = {
					...mine,
					owned: [...mine.owned, { id: "created", name: body.name, url: body.url }],
				};
				data = mine.owned.at(-1);
				break;
			}
			default:
				throw new Error(`Unexpected request: ${config.url}`);
		}
		return { data: { data }, status: 200, statusText: "OK", headers: {}, config };
	};
});

afterEach(() => {
	cleanup();
	queryClient.clear();
	httpClient.defaults.adapter = originalAdapter;
	useSessionStore.setState({ sessionActive: false, sessionVersion: 0 });
	vi.restoreAllMocks();
	localStorage.removeItem("violet:recent-emojis");
});

it("左右切组不回绕，选择表情后重开仍保留刚浏览的分组", async () => {
	const onSelect = vi.fn();
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} closeOnSelect />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	fireEvent.click(await screen.findByRole("tab", { name: "默认" }));
	await screen.findByRole("option", { name: "赞" });
	fireEvent.click(screen.getByRole("button", { name: "下一组" }));
	const happy = await screen.findByRole("option", { name: "开心" });
	expect(screen.queryByRole("option", { name: "赞" })).toBeNull();
	expect(screen.getByRole("button", { name: "下一组" }).getAttribute("aria-disabled")).toBe(
		"true",
	);
	fireEvent.click(happy);
	expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));
	await waitFor(() => expect(screen.queryByRole("option", { name: "开心" })).toBeNull());

	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	await screen.findByRole("option", { name: "开心" });
	fireEvent.click(screen.getByRole("button", { name: "上一组" }));
	await screen.findByRole("option", { name: "赞" });
});

it.each([
	false,
	true,
])("禁用入口会关闭已打开的浮层，重新启用不自动复活（自定义入口：%s）", async (custom) => {
	const onSelect = vi.fn();
	const trigger = custom ? <button type="button">选择自定义表情</button> : undefined;
	const name = custom ? "选择自定义表情" : "添加表情";
	const { rerender } = render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} trigger={trigger} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name }));
	await screen.findByRole("tab", { name: "默认" });
	rerender(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} trigger={trigger} disabled />
		</QueryClientProvider>,
	);
	await waitFor(() => expect(screen.queryByRole("dialog", { name: "表情选择器" })).toBeNull());
	expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
	fireEvent.click(screen.getByRole("button", { name }));
	expect(onSelect).not.toHaveBeenCalled();
	rerender(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} trigger={trigger} />
		</QueryClientProvider>,
	);
	expect(screen.queryByRole("dialog", { name: "表情选择器" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name }));
	await screen.findByRole("tab", { name: "默认" });
});

it("方向键切组后在网格激活表情，连续插入不关闭", async () => {
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={vi.fn()} closeOnSelect={false} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	const first = await screen.findByRole("tab", { name: "默认" });
	act(() => first.focus());
	fireEvent.keyDown(first, { key: "ArrowRight" });
	const second = screen.getByRole("tab", { name: "动态" });
	expect(document.activeElement).toBe(second);
	const happy = await screen.findByRole("option", { name: "开心" });
	const grid = screen.getByRole("listbox");
	act(() => grid.focus());
	fireEvent.keyDown(grid, { key: "Home" });
	expect(grid.getAttribute("aria-activedescendant")).toBe(happy.id);
	fireEvent.keyDown(grid, { key: "Enter" });
	expect(screen.getByRole("dialog", { name: "表情选择器" })).toBeTruthy();
	expect(document.activeElement).toBe(grid);
});

it("最近使用排第一，登录收藏分开显示自传与收藏，上传后可立即插入", async () => {
	useSessionStore.setState({ sessionActive: true, sessionVersion: 1 });
	mine = {
		owned: [{ id: "owned", name: "自传猫", url: "/owned.gif" }],
		favorited: [{ id: "favorite", name: "收藏狗", url: "/favorite.gif" }],
	};
	const onSelect = vi.fn();
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	expect(screen.getAllByRole("tab")[0].getAttribute("aria-label")).toBe("最近使用");
	fireEvent.click(screen.getByRole("tab", { name: "收藏" }));
	await screen.findByRole("option", { name: "收藏狗" });
	expect(screen.getByRole("option", { name: "自传猫" })).toBeTruthy();
	const input = screen.getByLabelText("选择表情图片");
	fireEvent.change(input, {
		target: { files: [new File(["gif"], "my_cat.gif", { type: "image/gif" })] },
	});
	expect(screen.queryByRole("textbox", { name: "表情名称" })).toBeNull();
	const created = await screen.findByRole("option", { name: "mycat" });
	expect(uploadedNames).toEqual(["my_cat.gif"]);
	fireEvent.click(created);
	expect(onSelect).toHaveBeenCalledWith(
		expect.objectContaining({ name: "mycat", custom_emoji_id: "created", relation: "owned" }),
	);
});

it("仅系统表情的回应入口不显示个人分组，已选表情不可再次选择", async () => {
	useSessionStore.setState({ sessionActive: true, sessionVersion: 1 });
	const onSelect = vi.fn();
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} showMyEmojis={false} selectedIds={new Set([1])} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	fireEvent.click(await screen.findByRole("tab", { name: "默认" }));
	const selected = await screen.findByRole("option", { name: /赞.*已回应/ });
	expect(screen.queryByRole("tab", { name: "收藏" })).toBeNull();
	expect(screen.queryByRole("button", { name: "上传表情" })).toBeNull();
	expect(selected.getAttribute("aria-disabled")).toBe("true");
	fireEvent.click(selected);
	expect(onSelect).not.toHaveBeenCalled();
});

it.each([
	"/uploads/emoji",
	"/custom-emojis",
])("%s失败后不留中间状态，重新选择文件即可重试", async (endpoint) => {
	useSessionStore.setState({ sessionActive: true, sessionVersion: 1 });
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={vi.fn()} />
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
	fireEvent.click(await screen.findByRole("tab", { name: "收藏" }));
	await screen.findByRole("button", { name: "上传表情" });
	failEndpoint = endpoint;
	fireEvent.change(screen.getByLabelText("选择表情图片"), {
		target: { files: [new File(["gif"], "保留动图.gif", { type: "image/gif" })] },
	});
	await waitFor(() => expect(failedRequests).toEqual([endpoint]));
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "上传表情" }).hasAttribute("disabled")).toBe(
			false,
		),
	);
	expect(screen.queryByRole("textbox", { name: "表情名称" })).toBeNull();
	failEndpoint = null;
	fireEvent.change(screen.getByLabelText("选择表情图片"), {
		target: { files: [new File(["gif"], "保留动图.gif", { type: "image/gif" })] },
	});
	await screen.findByRole("option", { name: "保留动图" });
});

it("最近页连续点击同一位置不重排，关闭重开后再应用新的最近顺序", async () => {
	localStorage.setItem("violet:recent-emojis", JSON.stringify(["system:1", "system:2"]));
	const onSelect = vi.fn();
	render(
		<QueryClientProvider client={queryClient}>
			<EmojiPicker onSelect={onSelect} closeOnSelect={false} />
		</QueryClientProvider>,
	);
	const trigger = screen.getByRole("button", { name: "添加表情" });
	fireEvent.click(trigger);
	await screen.findByRole("option", { name: "开心" });

	fireEvent.click(screen.getAllByRole("option")[1]);
	expect(
		screen.getAllByRole("option").map((option) => option.getAttribute("aria-label")),
	).toEqual(["赞", "开心"]);
	fireEvent.click(screen.getAllByRole("option")[1]);
	expect(onSelect.mock.calls.map(([emoji]) => emoji.id)).toEqual([2, 2]);

	fireEvent.click(trigger);
	await waitFor(() => expect(screen.queryByRole("dialog", { name: "表情选择器" })).toBeNull());
	fireEvent.click(trigger);
	await screen.findByRole("option", { name: "开心" });
	expect(
		screen.getAllByRole("option").map((option) => option.getAttribute("aria-label")),
	).toEqual(["开心", "赞"]);
});

it("内置默认表情使用短名展示，同时提交带命名空间前缀的占位符", async () => {
	const original = [...groups];
	groups.splice(0, groups.length, {
		id: 25,
		name: "默认表情",
		source: "system",
		sort_order: -100,
		is_enabled: true,
		type: 2,
		emojis: [
			{
				id: 790,
				name: "[默认_点赞]",
				url: "/emoji-defaults/1f44d.svg",
				text_content: "👍",
				meta: { alias: "点赞", size: 1 },
			},
		],
	});
	try {
		const onSelect = vi.fn();
		render(
			<QueryClientProvider client={queryClient}>
				<EmojiPicker onSelect={onSelect} />
			</QueryClientProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
		fireEvent.click(await screen.findByRole("tab", { name: "默认表情" }));
		const option = await screen.findByRole("option", { name: "点赞" });
		fireEvent.click(option);
		expect(onSelect).toHaveBeenCalledWith(
			expect.objectContaining({ id: 790, name: "[默认_点赞]" }),
		);
	} finally {
		groups.splice(0, groups.length, ...original);
	}
});

it("导入的 B 站付费/大会员表情分组不再上锁，并支持按表情类型动态决定选后关闭", async () => {
	const original = [...groups];
	groups.splice(0, groups.length, {
		id: 23,
		name: "大会员专属表情包",
		source: "bilibili",
		sort_order: 1,
		is_enabled: true,
		type: 2,
		meta: { size: 2, type: 2 },
		emojis: [
			{
				id: 901,
				name: "[大会员_点赞]",
				url: "/uploads/emojis/vip-like.png",
				meta: { type: 2, size: 2 },
			},
			{
				id: 902,
				name: "[tv_可爱]",
				url: "/uploads/emojis/tv-cute.png",
				meta: { type: 1, size: 1 },
			},
		],
	});
	try {
		const onSelect = vi.fn();
		render(
			<QueryClientProvider client={queryClient}>
				<EmojiPicker
					onSelect={onSelect}
					closeOnSelect={false}
					shouldCloseOnSelect={(emoji) => emoji.meta?.size === 2}
				/>
			</QueryClientProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "添加表情" }));
		fireEvent.click(await screen.findByRole("tab", { name: "大会员专属表情包" }));

		const small = await screen.findByRole("option", { name: "tv_可爱" });
		const big = await screen.findByRole("option", { name: "大会员_点赞" });
		expect(big.getAttribute("aria-disabled")).not.toBe("true");

		// 小表情选完保持打开
		fireEvent.click(small);
		expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 902 }));
		expect(screen.getByRole("dialog", { name: "表情选择器" })).toBeTruthy();

		// 大表情选完立即关闭
		fireEvent.click(big);
		expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 901 }));
		await waitFor(() =>
			expect(screen.queryByRole("dialog", { name: "表情选择器" })).toBeNull(),
		);
	} finally {
		groups.splice(0, groups.length, ...original);
	}
});
