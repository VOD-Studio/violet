import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChatConversation, ChatMember } from "../../model/types";

vi.mock("../../api/client", () => ({
	fetchChatUser: vi.fn(),
}));

const setSpeaking = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
const setSilenced = vi.hoisted(() => ({
	mutate: vi.fn(),
	mutateAsync: vi.fn().mockResolvedValue({}),
	isPending: false,
}));
const setMemberRole = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));

vi.mock("../../api/queries", () => ({
	useChatSettings: () => ({ data: { hide_online: false } }),
	useSetBotSpeaking: () => setSpeaking,
	useSetMemberSilenced: () => setSilenced,
	useSetMemberRole: () => setMemberRole,
	useRenameChatConversation: () => ({ mutateAsync: vi.fn() }),
	useInviteChatMember: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useRemoveChatMember: () => ({ mutate: vi.fn(), isPending: false }),
	useSetChatMuted: () => ({ mutate: vi.fn() }),
	useLeaveChatConversation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const push = vi.hoisted(() => ({
	permission: "default",
	enabled: false,
	subscribed: false,
	supported: true,
	busy: false,
	enable: vi.fn(),
	disable: vi.fn(),
	updatePreview: vi.fn(),
}));

vi.mock("../../hooks/useChatPushNotifications", () => ({
	useChatPushNotifications: () => push,
}));

vi.mock("../ChatAvatar", () => ({ ChatAvatar: () => null }));

import { RoomDetails } from "../RoomDetails";

const mockUser = {
	id: "u_me",
	username: "xfy",
	display_name: "xfy",
	avatar_url: "",
};

const mockConversation: ChatConversation = {
	id: "c_1",
	kind: "room",
	title: "周末球局",
	owner: mockUser,
	unread_count: 0,
	created_at: "2026-08-20T08:00:00Z",
	updated_at: "2026-08-20T08:30:00Z",
};

const mockMembers: ChatMember[] = [
	{
		user: mockUser,
		role: "owner",
		joined_at: "2026-08-20T08:00:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	},
];

const stubMatchMedia = (matches: boolean) => {
	Object.defineProperty(window, "matchMedia", {
		writable: true,
		configurable: true,
		value: vi.fn().mockImplementation((query: string) => ({
			matches,
			media: query,
			onchange: null,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		})),
	});
};

afterEach(() => {
	cleanup();
	push.enabled = false;
	push.subscribed = false;
	push.permission = "default";
	vi.clearAllMocks();
	// jsdom 原生无 matchMedia，删除以恢复「未定义」的默认状态
	Reflect.deleteProperty(window, "matchMedia");
});

it("已有通知权限但没有订阅时，设置按钮可以重新启用通知", () => {
	stubMatchMedia(true);
	push.enabled = true;
	push.permission = "granted";
	render(
		<RoomDetails
			open
			conversation={mockConversation}
			currentUserID={mockUser.id}
			members={mockMembers}
			onClose={() => {}}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "浏览器通知" }));
	fireEvent.click(screen.getByRole("button", { name: "启用浏览器通知" }));
	expect(push.enable).toHaveBeenCalledWith(false);
	expect(push.disable).not.toHaveBeenCalled();
});

it("在场的角色与成员分开列出，角色带简介，成员数不含角色", () => {
	stubMatchMedia(true);
	const rua = { id: "u_rua", username: "rua", display_name: "Rua", avatar_url: "", is_bot: true };
	const members: ChatMember[] = [
		...mockMembers,
		{
			user: rua,
			description: "看板娘，爱推荐歌",
			role: "member",
			joined_at: "2026-08-20T08:05:00Z",
			is_muted: false,
			online: false,
			can_speak: true,
		},
	];
	render(
		<RoomDetails
			open
			conversation={mockConversation}
			currentUserID={mockUser.id}
			members={members}
			onClose={vi.fn()}
		/>,
	);
	const roles = screen.getByRole("region", { name: "在场的角色" });
	expect(roles.textContent).toContain("Rua");
	expect(roles.textContent).toContain("看板娘，爱推荐歌");
	expect(screen.getByText("在场的角色 · 1")).toBeTruthy();
	expect(screen.getByText("成员 · 1")).toBeTruthy();
});

it("没有角色时不显示在场的角色分区", () => {
	stubMatchMedia(true);
	render(
		<RoomDetails
			open
			conversation={mockConversation}
			currentUserID={mockUser.id}
			members={mockMembers}
			onClose={vi.fn()}
		/>,
	);
	expect(screen.queryByRole("region", { name: "在场的角色" })).toBeNull();
});

const rua = { id: "u_rua", username: "rua", display_name: "Rua", avatar_url: "", is_bot: true };
const withRua = (canSpeak: boolean): ChatMember[] => [
	...mockMembers,
	{
		user: rua,
		role: "member",
		joined_at: "2026-08-20T08:05:00Z",
		is_muted: false,
		online: false,
		can_speak: canSpeak,
	},
];
const renderDetails = (members: ChatMember[], currentUserID = mockUser.id) =>
	render(
		<RoomDetails
			open
			conversation={mockConversation}
			currentUserID={currentUserID}
			members={members}
			onClose={vi.fn()}
		/>,
	);

it("房主可以切换角色的发言权限", () => {
	stubMatchMedia(true);
	renderDetails(withRua(true));
	const toggle = screen.getByRole("switch", { name: "允许 Rua 发言" });
	expect(toggle.getAttribute("aria-checked")).toBe("true");
	fireEvent.click(toggle);
	expect(setSpeaking.mutate).toHaveBeenCalledWith({
		id: "c_1",
		userId: "u_rua",
		allowed: false,
	});
});

it("其他站点的机器人不提供发言开关", () => {
	stubMatchMedia(true);
	const [me, rua] = withRua(true);
	renderDetails([me, { ...rua, user: { ...rua.user, federation_id: "rua@site-b.example" } }]);
	expect(screen.queryByRole("switch", { name: "允许 Rua 发言" })).toBeNull();
	expect(screen.getByText("rua@site-b.example")).toBeTruthy();
});

it("非房主看不到发言开关，被禁言的角色显示已禁言", () => {
	stubMatchMedia(true);
	const guest = { id: "u_guest", username: "guest", display_name: "Guest", avatar_url: "" };
	renderDetails(
		[
			...withRua(false),
			{
				user: guest,
				role: "member",
				joined_at: "2026-08-20T08:06:00Z",
				is_muted: false,
				online: false,
				can_speak: true,
			},
		],
		guest.id,
	);
	expect(screen.queryByRole("switch", { name: "允许 Rua 发言" })).toBeNull();
	expect(screen.getByText("已禁言")).toBeTruthy();
});

it("站长带站长标记，没有简介的角色显示用户名", () => {
	stubMatchMedia(true);
	renderDetails([
		{ ...mockMembers[0], user: { ...mockUser, is_site_owner: true } },
		...withRua(true).slice(1),
	]);
	expect(screen.getByText("站长")).toBeTruthy();
	expect(screen.getByText("@rua")).toBeTruthy();
});

it("跨站成员展示来源站自定义身份徽标、房管标记与禁言状态及原因", () => {
	stubMatchMedia(true);
	const remoteAdmin: ChatMember = {
		user: {
			id: "u_remote_admin",
			username: "remote_a",
			display_name: "隔壁超管",
			avatar_url: "",
			federation_id: "alice@peer.example",
			site_badges: [{ label: "协管", tone: "accent" }],
		},
		role: "admin",
		joined_at: "2026-08-20T08:05:00Z",
		is_muted: false,
		online: true,
		can_speak: false,
		silenced_until: new Date(Date.now() + 3600_000).toISOString(),
		silenced_reason: "广告刷屏",
	};
	renderDetails([...mockMembers, remoteAdmin]);
	expect(screen.getByText("协管")).toBeTruthy();
	expect(screen.getByText("房管")).toBeTruthy();
	expect(screen.getByText("已禁言")).toBeTruthy();
	expect(screen.getByText(/广告刷屏/)).toBeTruthy();
});

it("房主可以通过成员管理菜单禁言成员并设置房间管理员", async () => {
	stubMatchMedia(true);
	const guest: ChatMember = {
		user: { id: "u_guest", username: "guest", display_name: "Guest", avatar_url: "" },
		role: "member",
		joined_at: "2026-08-20T08:06:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	};
	renderDetails([...mockMembers, guest]);

	fireEvent.pointerDown(screen.getByRole("button", { name: "管理 Guest" }));
	fireEvent.click(await screen.findByRole("menuitem", { name: "设为房间管理员" }));
	expect(setMemberRole.mutate).toHaveBeenCalledWith({
		id: "c_1",
		userId: "u_guest",
		role: "admin",
	});

	fireEvent.pointerDown(screen.getByRole("button", { name: "管理 Guest" }));
	fireEvent.click(await screen.findByRole("menuitem", { name: "禁言成员…" }));
	fireEvent.click(await screen.findByRole("radio", { name: "10 分钟" }));
	fireEvent.change(screen.getByLabelText("禁言原因"), { target: { value: "违规发言" } });
	fireEvent.click(screen.getByRole("button", { name: "确认禁言" }));
	expect(setSilenced.mutateAsync).toHaveBeenCalledWith({
		id: "c_1",
		userId: "u_guest",
		silenced: true,
		duration_seconds: 600,
		reason: "违规发言",
	});
});

it("跨站镜像房间不显示本地成员治理菜单", () => {
	stubMatchMedia(true);
	const guest: ChatMember = {
		user: { id: "u_guest", username: "guest", display_name: "Guest", avatar_url: "" },
		role: "member",
		joined_at: "2026-08-20T08:06:00Z",
		is_muted: false,
		online: false,
		can_speak: true,
	};
	const queryClient = new QueryClient();
	render(
		<QueryClientProvider client={queryClient}>
			<RoomDetails
				open
				conversation={{
					...mockConversation,
					federation: {
						local_room_id: "c_1",
						federated: true,
						role: "mirror",
						owner_domain: "peer.example",
						read_only: false,
					},
				}}
				currentUserID={mockUser.id}
				members={[...mockMembers, guest]}
				onClose={vi.fn()}
			/>
		</QueryClientProvider>,
	);
	expect(screen.queryByRole("button", { name: "管理 Guest" })).toBeNull();
});
