import { ApiError } from "@shared/api/error";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatUser } from "../../model/types";

const user = (id: string, name: string): ChatUser => ({
	id,
	username: id,
	display_name: name,
	avatar_url: "",
});
const lin = user("lin", "林间");
const man = user("man", "小满");

const contacts = vi.hoisted(() => ({ data: [] as unknown[], isError: false }));
const create = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
const invite = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
const federation = vi.hoisted(() => ({
	fetchFederationSettings: vi.fn(),
	openFederatedDM: vi.fn(),
	inviteRemoteMember: vi.fn(),
}));

vi.mock("../../api/queries", () => ({
	useChatContacts: () => ({
		data: { pages: [{ data: contacts.data }] },
		isLoading: false,
		isError: contacts.isError,
		hasNextPage: false,
		refetch: vi.fn(),
	}),
	useCreateChatConversation: () => create,
	useInviteChatMember: () => invite,
}));
vi.mock("../../api/federation", () => ({ federationSettingsKey: ["federation"], ...federation }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { GatherPanel, type GatherPanelProps } from "../gather/GatherPanel";

function open(props: Partial<GatherPanelProps> = {}) {
	const handlers = { onClose: vi.fn(), onCreated: vi.fn(), onBrowseChannels: vi.fn() };
	render(
		<QueryClientProvider client={new QueryClient()}>
			<GatherPanel recent={[]} origin={() => ({ x: 0, y: 0 })} {...handlers} {...props} />
		</QueryClientProvider>,
	);
	return handlers;
}

beforeEach(() => {
	contacts.data = [lin, man];
	contacts.isError = false;
	create.mutateAsync.mockResolvedValue({ id: "c9" });
	invite.mutateAsync.mockResolvedValue({});
	federation.fetchFederationSettings.mockResolvedValue({ address: "me@violet.example" });
	federation.openFederatedDM.mockResolvedValue({ local_room_id: "c7" });
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe("发起聊天", () => {
	it("选一个人是私聊，再选一个变成建群，群名可以填", async () => {
		const { onCreated } = open();
		const go = screen.getByRole("button", { name: "选一个人开始" }) as HTMLButtonElement;
		expect(go.disabled).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: /^林间/ }));
		expect(screen.getByRole("button", { name: "和 林间 聊天" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /^小满/ }));
		fireEvent.change(screen.getByRole("textbox", { name: "群名" }), {
			target: { value: " 湖边 " },
		});
		fireEvent.click(screen.getByRole("button", { name: "建群，连你 3 个人" }));
		await waitFor(() => expect(onCreated).toHaveBeenCalledWith("c9"));
		expect(create.mutateAsync).toHaveBeenCalledWith({
			kind: "room",
			title: "湖边",
			participant_ids: ["lin", "man"],
		});
	});

	it("最近聊过的人单独一组，不在其他人里重复", () => {
		open({ recent: [{ user: lin, online: true }] });
		expect(screen.getByRole("region", { name: "最近聊过" }).textContent).toContain("林间");
		const others = screen.getByRole("region", { name: "其他人" });
		expect(others.textContent).toContain("小满");
		expect(others.textContent).not.toContain("林间");
	});

	it("跨站地址写错时说明格式，写对后切到新会话", async () => {
		const { onCreated } = open();
		fireEvent.click(screen.getByRole("button", { name: /用跨站地址找人/ }));
		const field = screen.getByRole("textbox", { name: "跨站地址" });
		fireEvent.change(field, { target: { value: "yiyu" } });
		fireEvent.click(screen.getByRole("button", { name: "找到 TA" }));
		expect(screen.getByRole("alert").textContent).toBe("地址要写成 名字@站点域名");
		expect(federation.openFederatedDM).not.toHaveBeenCalled();
		fireEvent.change(field, { target: { value: "yiyu@yuyu.space" } });
		fireEvent.click(screen.getByRole("button", { name: "找到 TA" }));
		await waitFor(() => expect(onCreated).toHaveBeenCalledWith("c7"));
	});

	it("本站没开跨站时不出现入口", async () => {
		federation.fetchFederationSettings.mockRejectedValue(
			new ApiError({ error: "not_found", message: "关闭", status: 404 }),
		);
		open();
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: /用跨站地址找人/ })).toBeNull(),
		);
	});
});

it("拉人进群时，已经在里面的人不能选，半路失败只留下没进去的", async () => {
	const zhou = user("zhou", "周舟");
	contacts.data = [lin, man, zhou];
	invite.mutateAsync.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("断网"));
	const { onClose } = open({
		room: { id: "r1", title: "湖边", memberIDs: new Set(["lin"]), canInviteRemote: false },
	});
	const inside = screen.getByRole("button", { name: /^林间/ }) as HTMLButtonElement;
	expect(inside.disabled).toBe(true);
	expect(inside.textContent).toContain("已经在里面了");
	fireEvent.click(screen.getByRole("button", { name: /^小满/ }));
	fireEvent.click(screen.getByRole("button", { name: /^周舟/ }));
	fireEvent.click(screen.getByRole("button", { name: "拉进来，2 个人" }));
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "拉进来，1 个人" })).toBeTruthy(),
	);
	expect(invite.mutateAsync).toHaveBeenLastCalledWith({ id: "r1", userId: "zhou" });
	expect(onClose).not.toHaveBeenCalled();
});
