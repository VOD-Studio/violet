import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type {
	ChatConversation,
	ChatMember,
	ChatMessage,
	ChatUser,
	RoomManagement,
} from "../../model/types";

const api = vi.hoisted(() => {
	const mutation = () => ({
		mutate: vi.fn((_input: unknown, options?: { onSuccess?: () => void }) =>
			options?.onSuccess?.(),
		),
		mutateAsync: vi.fn(),
		isPending: false,
	});
	return {
		speaking: mutation(),
		silence: mutation(),
		role: mutation(),
		rename: mutation(),
		remove: mutation(),
		mute: mutation(),
		pin: mutation(),
		leave: mutation(),
		create: mutation(),
		invite: mutation(),
		transfer: mutation(),
		unban: mutation(),
		decide: mutation(),
		resolve: mutation(),
		rules: mutation(),
		management: { data: undefined as RoomManagement | undefined },
	};
});

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const fetchPage = vi.hoisted(() => vi.fn());
vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	apiGetPaged: fetchPage,
}));
vi.mock("../../api/queries", () => ({
	useChatConversations: () => ({ data: { data: [] } }),
	useSetBotSpeaking: () => api.speaking,
	useSetMemberSilenced: () => api.silence,
	useSetMemberRole: () => api.role,
	useRenameChatConversation: () => api.rename,
	useRemoveChatMember: () => api.remove,
	useSetChatMuted: () => api.mute,
	useSetConversationPinned: () => api.pin,
	useLeaveChatConversation: () => api.leave,
	useCreateChatConversation: () => api.create,
	useInviteChatMember: () => api.invite,
}));
vi.mock("../../api/room-management", () => ({
	useRoomManagement: () => api.management,
	useSetRoomRules: () => api.rules,
	useDecideJoin: () => api.decide,
	useUnbanMember: () => api.unban,
	useResolveReports: () => api.resolve,
	useTransferOwner: () => api.transfer,
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("../ChatAvatar", () => ({ ChatAvatar: () => null }));
vi.mock("../RoomAvatar", () => ({ RoomAvatar: () => null }));
vi.mock("../gather/GatherPanel", () => ({
	GatherPanel: ({ room }: { room: { canInviteRemote: boolean } }) => (
		<p>{room.canInviteRemote ? "可拉外站" : "只拉本站"}</p>
	),
}));

import { DetailsPanel } from "./DetailsPanel";

const user = (id: string, extra: Partial<ChatUser> = {}): ChatUser => ({
	id,
	username: id,
	display_name: id,
	avatar_url: "",
	...extra,
});
const member = (id: string, extra: Partial<ChatMember> = {}): ChatMember => ({
	user: user(id),
	role: "member",
	joined_at: "2026-08-20T08:00:00Z",
	is_muted: false,
	online: false,
	can_speak: true,
	...extra,
});
const owner = member("阿青", { role: "owner" });
const mofu = member("Mofu", {
	user: user("Mofu", { is_bot: true }),
	description: "看板娘，爱推荐歌",
});
const room: ChatConversation = {
	id: "c1",
	kind: "room",
	title: "周末球局",
	owner: owner.user,
	unread_count: 0,
	created_at: "2026-08-20T08:00:00Z",
	updated_at: "2026-08-20T08:30:00Z",
};
const federated = (role: "owner" | "mirror"): ChatConversation => ({
	...room,
	federation: {
		local_room_id: "c1",
		federated: true,
		role,
		owner_domain: "peer.example",
		read_only: false,
	},
});

interface Options {
	conversation?: ChatConversation;
	me?: string;
	canManageChannel?: boolean;
}
const spies = {
	onClose: vi.fn(),
	onOpenConversation: vi.fn(),
	onMention: vi.fn(),
	onImages: vi.fn(),
	onVideo: vi.fn(),
};
const show = (members: ChatMember[], options: Options = {}) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<DetailsPanel
				conversation={options.conversation ?? room}
				currentUserID={options.me ?? "阿青"}
				members={members}
				canManageChannel={options.canManageChannel}
				onClose={spies.onClose}
				onOpenConversation={spies.onOpenConversation}
				onMention={spies.onMention}
				onImages={spies.onImages}
				onVideo={spies.onVideo}
			/>
		</QueryClientProvider>,
	);
const openCard = async (name: string) => {
	fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}`) }));
	return within(await screen.findByRole("dialog", { name }));
};

beforeAll(() => {
	window.matchMedia ??= ((media: string) => ({
		matches: false,
		media,
		addEventListener: () => {},
		removeEventListener: () => {},
	})) as unknown as typeof window.matchMedia;
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	api.management.data = undefined;
});

it("房主在前，灵伴写介绍，被禁言的写还剩多久", () => {
	const quiet = member("小满", {
		can_speak: false,
		silenced_until: new Date(Date.now() + 1_790_000).toISOString(),
	});
	show([mofu, quiet, owner]);
	const rows = within(screen.getByRole("list", { name: "成员" })).getAllByRole("listitem");
	expect(rows[0].textContent).toContain("房主");
	expect(rows[1].textContent).toContain("看板娘，爱推荐歌");
	expect(rows[2].textContent).toContain("禁言中，还剩 30 分钟");
	expect(screen.getByText("3 位成员")).toBeTruthy();
	expect(screen.queryByRole("button", { name: /^阿青/ })).toBeNull();
});

it("房主可以决定本站的灵伴在不在这里说话", () => {
	show([owner, mofu]);
	fireEvent.click(screen.getByRole("switch", { name: "让它在这里说话" }));
	expect(api.speaking.mutate).toHaveBeenCalledWith({ id: "c1", userId: "Mofu", allowed: false });
});

it("别的站点的灵伴和普通成员看到的灵伴都没有说话开关", () => {
	const remote = { ...mofu, user: { ...mofu.user, federation_id: "mofu@peer.example" } };
	show([owner, remote]);
	expect(screen.queryByRole("switch", { name: "让它在这里说话" })).toBeNull();
	expect(screen.getByText("mofu@peer.example")).toBeTruthy();
	cleanup();
	show([owner, mofu, member("小满")], { me: "小满" });
	expect(screen.queryByRole("switch", { name: "让它在这里说话" })).toBeNull();
});

it("禁言在同一张卡里选时长和原因", async () => {
	show([owner, member("小满")]);
	const card = await openCard("小满");
	fireEvent.click(card.getByRole("button", { name: "禁言" }));
	fireEvent.click(card.getByRole("radio", { name: "1 天" }));
	expect(card.getByText(/明天 .* 自动解除/)).toBeTruthy();
	fireEvent.click(card.getByRole("button", { name: "广告" }));
	fireEvent.click(card.getByRole("button", { name: "禁言" }));
	expect(api.silence.mutate.mock.calls[0][0]).toEqual({
		id: "c1",
		userId: "小满",
		silenced: true,
		duration_seconds: 86400,
		reason: "广告",
	});
	await waitFor(() => expect(screen.queryByRole("dialog", { name: "小满" })).toBeNull());
});

it("移出前先在卡里确认，可以退回", async () => {
	show([owner, member("小满")]);
	const card = await openCard("小满");
	fireEvent.click(card.getByRole("button", { name: "移出房间" }));
	expect(api.remove.mutate).not.toHaveBeenCalled();
	fireEvent.click(card.getByRole("button", { name: "返回" }));
	fireEvent.click(card.getByRole("button", { name: "移出房间" }));
	fireEvent.click(card.getByRole("button", { name: "移出房间" }));
	expect(api.remove.mutate.mock.calls[0][0]).toEqual({ id: "c1", userId: "小满" });
});

it("移出时可以删掉消息、不再让他加入，移完能请回来", async () => {
	show([owner, member("小满")]);
	const card = await openCard("小满");
	fireEvent.click(card.getByRole("button", { name: "移出房间" }));
	fireEvent.click(card.getByRole("checkbox", { name: "删掉 TA 在这里的消息" }));
	fireEvent.click(card.getByRole("checkbox", { name: "以后不能再加入" }));
	fireEvent.click(card.getByRole("button", { name: "移出房间" }));
	expect(api.remove.mutate.mock.calls[0][0]).toEqual({
		id: "c1",
		userId: "小满",
		clear_messages: true,
		ban: true,
	});
	toast.success.mock.calls[0][1].action.onClick();
	await waitFor(() =>
		expect(api.invite.mutateAsync).toHaveBeenCalledWith({ id: "c1", userId: "小满" }),
	);
	expect(api.unban.mutateAsync).toHaveBeenCalledWith("小满");
	cleanup();
	show([owner, mofu]);
	const bot = await openCard("Mofu");
	fireEvent.click(bot.getByRole("button", { name: "移出房间" }));
	expect(bot.queryByRole("checkbox")).toBeNull();
});

it("房主只能转给房管，转之前再确认一次", async () => {
	show([owner, member("林间", { role: "admin" }), member("小满")]);
	expect((await openCard("小满")).queryByRole("button", { name: "把房主转给 TA" })).toBeNull();
	cleanup();
	show([owner, member("林间", { role: "admin" })]);
	const card = await openCard("林间");
	fireEvent.click(card.getByRole("button", { name: "把房主转给 TA" }));
	expect(api.transfer.mutate).not.toHaveBeenCalled();
	fireEvent.click(card.getByRole("button", { name: "转给 林间" }));
	expect(api.transfer.mutate.mock.calls[0][0]).toBe("林间");
});

it("房管在管理里改规则、处理申请和举报，不能改群名", () => {
	const bad = {
		id: "m9",
		type: "text",
		content: "加我看片",
		sender: user("小满"),
	} as ChatMessage;
	api.management.data = {
		join_requests: [{ user: user("周舟"), invited_by: user("小满"), created_at: "" }],
		reports: [
			{
				message: bad,
				reasons: [{ user: user("林间"), reason: "广告或骗钱", created_at: "" }],
			},
		],
		banned: [user("何止")],
		logs: [
			{
				id: 1,
				actor: user("林间"),
				action: "mute",
				target: user("小满"),
				detail: "10 分钟",
				created_at: "2026-08-20T08:00:00Z",
			},
		],
	};
	show([owner, member("林间", { role: "admin" }), member("小满")], { me: "林间" });
	fireEvent.click(screen.getByRole("radio", { name: "管理" }));
	expect(screen.queryByRole("textbox", { name: "群名" })).toBeNull();
	fireEvent.click(screen.getByRole("switch", { name: "只让房主和房管说话" }));
	expect(api.rules.mutate).toHaveBeenLastCalledWith({ only_admins_speak: true });
	fireEvent.click(screen.getByRole("radio", { name: "1 分钟" }));
	expect(api.rules.mutate).toHaveBeenLastCalledWith({ slow_mode_seconds: 60 });
	fireEvent.click(screen.getByRole("button", { name: "同意 周舟 进来" }));
	expect(api.decide.mutate).toHaveBeenCalledWith({ userId: "周舟", accept: true });
	expect(screen.getByText("你说是「广告或骗钱」")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "禁言 TA 1 小时" }));
	expect(api.silence.mutate.mock.calls[0][0]).toMatchObject({
		userId: "小满",
		duration_seconds: 3600,
		reason: "广告或骗钱",
	});
	expect(api.resolve.mutate).toHaveBeenCalledWith("m9");
	fireEvent.click(screen.getByRole("button", { name: "放行 何止" }));
	expect(api.unban.mutate).toHaveBeenCalledWith("何止");
	expect(screen.getByText("你禁言了 小满（10 分钟）")).toBeTruthy();
});

it("被移出后只能看，能从列表拿掉", () => {
	show([owner, member("林间")], {
		me: "小满",
		conversation: { ...room, removed: { at: "2026-08-20T09:00:00Z" } },
	});
	expect(screen.getByText("你已经不在这个房间")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "邀请人进来" })).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "从列表拿掉" }));
	fireEvent.click(screen.getByRole("button", { name: "拿掉" }));
	expect(api.leave.mutate.mock.calls[0][0]).toBe("c1");
});

it("房管管得了成员，管不了别的房管；普通成员只能找人说话", async () => {
	const people = [
		owner,
		member("林间", { role: "admin" }),
		member("何止", { role: "admin" }),
		member("小满"),
	];
	show(people, { me: "林间" });
	expect((await openCard("何止")).queryByRole("button", { name: "禁言" })).toBeNull();
	cleanup();
	show(people, { me: "林间" });
	const card = await openCard("小满");
	expect(card.getByRole("button", { name: "移出房间" })).toBeTruthy();
	expect(card.queryByRole("button", { name: "设为房管" })).toBeNull();
	cleanup();
	show(people, { me: "小满" });
	const plain = await openCard("何止");
	expect(plain.queryByRole("button", { name: "禁言" })).toBeNull();
	fireEvent.click(plain.getByRole("button", { name: "在这里 @ TA" }));
	expect(spies.onMention).toHaveBeenCalledWith(people[2].user);
});

it("频道里有管理权限才能禁言，不能移人", async () => {
	const channel: ChatConversation = { ...room, kind: "channel" };
	const people = [member("林间"), member("小满")];
	show(people, { conversation: channel, me: "林间", canManageChannel: true });
	const card = await openCard("小满");
	expect(card.getByRole("button", { name: "禁言" })).toBeTruthy();
	expect(card.queryByRole("button", { name: "移出房间" })).toBeNull();
	cleanup();
	show(people, { conversation: channel, me: "林间" });
	expect((await openCard("小满")).queryByRole("button", { name: "禁言" })).toBeNull();
});

it("发私信会打开那个会话", async () => {
	api.create.mutateAsync.mockResolvedValue({ id: "dm1" });
	show([owner, member("小满")]);
	fireEvent.click((await openCard("小满")).getByRole("button", { name: "发私信" }));
	await waitFor(() => expect(spies.onOpenConversation).toHaveBeenCalledWith("dm1"));
	expect(api.create.mutateAsync).toHaveBeenCalledWith({
		kind: "direct",
		participant_ids: ["小满"],
	});
});

it("别的站点的群里不能管人，能拍一拍", async () => {
	show([owner, member("小满")], { conversation: federated("mirror") });
	expect(screen.queryByRole("radio", { name: "管理" })).toBeNull();
	const card = await openCard("小满");
	expect(card.queryByRole("button", { name: "禁言" })).toBeNull();
	expect(card.getByRole("button", { name: "拍一拍" })).toBeTruthy();
});

it("自己站点的跨站群能拉外站的人", () => {
	show([owner], { conversation: federated("owner") });
	fireEvent.click(screen.getByRole("button", { name: "邀请人进来" }));
	expect(screen.getByText("可拉外站")).toBeTruthy();
});

it("房主在管理里改群名", () => {
	show([owner]);
	fireEvent.click(screen.getByRole("radio", { name: "管理" }));
	const input = screen.getByRole("textbox", { name: "群名" });
	expect(screen.getByRole<HTMLButtonElement>("button", { name: "改名" }).disabled).toBe(true);
	fireEvent.change(input, { target: { value: " 湖边 " } });
	fireEvent.click(screen.getByRole("button", { name: "改名" }));
	expect(api.rename.mutate.mock.calls[0][0]).toEqual({ id: "c1", title: "湖边" });
});

it("断开跨站和离开群都要再确认一次", () => {
	show([owner], { conversation: federated("owner") });
	fireEvent.click(screen.getByRole("button", { name: "离开这个群" }));
	expect(api.leave.mutate).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("button", { name: "离开" }));
	expect(api.leave.mutate.mock.calls[0][0]).toBe("c1");
	fireEvent.click(screen.getByRole("radio", { name: "管理" }));
	fireEvent.click(screen.getByRole("button", { name: "断开跨站" }));
	expect(screen.getByRole("button", { name: "断开并归档" })).toBeTruthy();
});

const message = (id: string, extra: Partial<ChatMessage>): ChatMessage =>
	({
		id,
		type: "text",
		sender: user("小满"),
		created_at: "2026-08-20T08:00:00Z",
		is_deleted: false,
		...extra,
	}) as ChatMessage;

it("图片页收集图片和视频，已删除的不算", async () => {
	const media = (id: string, mime_type: string, extra = {}) => ({
		id,
		url: `/${id}`,
		mime_type,
		size: 1,
		...extra,
	});
	const first = media("a", "image/png", { alt: "湖" });
	const last = media("b", "image/png", { alt: "山" });
	const clip = media("v", "video/mp4");
	fetchPage.mockResolvedValue({
		data: [
			message("3", { type: "image", media: [last] }),
			message("2", { type: "video", media: [clip] }),
			message("1", { type: "image", media: [first] }),
			message("4", {
				type: "image",
				media: [media("s", "image/png", { emoji_size: "sticker", alt: "贴纸" })],
			}),
			message("5", { type: "image", media: [media("d", "image/png")], is_deleted: true }),
		],
		pagination: { next_cursor: null },
	});
	show([owner]);
	fireEvent.click(screen.getByRole("radio", { name: "图片" }));
	expect(screen.queryByRole("button", { name: "贴纸" })).toBeNull();
	fireEvent.click(await screen.findByRole("button", { name: "湖" }));
	expect(fetchPage.mock.calls[0][1].params.kind).toBe("media");
	expect(spies.onImages.mock.calls[0].slice(0, 2)).toEqual([[last, first], 1]);
	fireEvent.click(screen.getByRole("button", { name: "播放视频" }));
	expect(spies.onVideo.mock.calls[0][0]).toBe(clip);
});

it("找到的都不能显示时再往前找，一个都没有时说明", async () => {
	fetchPage
		.mockResolvedValueOnce({ data: [], pagination: { next_cursor: "older" } })
		.mockResolvedValueOnce({ data: [], pagination: { next_cursor: null } });
	show([owner]);
	fireEvent.click(screen.getByRole("radio", { name: "文件" }));
	fireEvent.click(await screen.findByRole("button", { name: "再往前找" }));
	expect(await screen.findByText("还没有文件和链接")).toBeTruthy();
	expect(fetchPage.mock.lastCall?.[1].params).toMatchObject({ kind: "file", cursor: "older" });
});
