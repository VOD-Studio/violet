import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatChannel, ChatConversation, ChatMessage } from "../../model/types";
import { ChannelDirectory } from "../ChannelDirectory";
import { ChannelPreviewPanel } from "../ChannelPreviewPanel";

const state = vi.hoisted(() => ({
	channels: [] as unknown[],
	preview: [] as unknown[],
	join: vi.fn(),
}));
vi.mock("../../api/channels", () => ({
	useChatChannels: () => ({ data: state.channels, isLoading: false, isError: false }),
	useChannelPreview: () => ({ data: { data: state.preview }, isLoading: false, isError: false }),
	useJoinChatChannel: () => ({ mutate: state.join, isPending: false }),
}));
vi.mock("../ChatAvatar", () => ({ ChatAvatar: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const channel = (id: string, overrides: Partial<ChatChannel> = {}): ChatChannel => ({
	id,
	title: id === "lobby" ? "大厅" : "公告",
	description: id === "lobby" ? "随便聊" : "",
	member_count: 23,
	joined: false,
	muted: false,
	archived_at: null,
	created_at: "2026-12-01T00:00:00Z",
	...overrides,
});

const joinedConversation: ChatConversation = {
	id: "notice",
	kind: "channel",
	title: "公告",
	owner: { id: "admin", username: "admin", display_name: "站长", avatar_url: "" },
	members: [],
	unread_count: 0,
	created_at: "2026-12-01T00:00:00Z",
	updated_at: "2026-12-01T00:00:00Z",
};

beforeEach(() => {
	state.channels = [channel("lobby"), channel("notice", { joined: true })];
	state.preview = [];
	state.join.mockReset();
});
afterEach(cleanup);

describe("ChannelDirectory", () => {
	it("已加入的频道用会话行，其余列在还可以加入里，点开进入预览", () => {
		const onPreview = vi.fn();
		const onSelect = vi.fn();
		render(
			<ChannelDirectory
				joined={[joinedConversation]}
				currentUserID="me"
				selectedID={null}
				previewID={null}
				onSelect={onSelect}
				onPreview={onPreview}
			/>,
		);
		expect(screen.getByText("#公告")).toBeTruthy();
		const discover = screen.getByRole("region", { name: "还可以加入" });
		expect(discover.textContent).toContain("#大厅");
		expect(discover.textContent).toContain("23 人");
		expect(discover.textContent).not.toContain("#公告");
		fireEvent.click(screen.getByRole("button", { name: /#大厅/ }));
		expect(onPreview).toHaveBeenCalledWith("lobby");
	});

	it("目录标为已加入、但不在会话第一页的频道归到已加入，点开直接进会话", () => {
		state.channels = [channel("lobby"), channel("notice", { joined: true })];
		const onPreview = vi.fn();
		const onSelect = vi.fn();
		render(
			<ChannelDirectory
				joined={[]}
				currentUserID="me"
				selectedID={null}
				previewID={null}
				onSelect={onSelect}
				onPreview={onPreview}
			/>,
		);
		const discover = screen.getByRole("region", { name: "还可以加入" });
		expect(discover.textContent).not.toContain("#公告");
		fireEvent.click(screen.getByRole("button", { name: /#公告/ }));
		expect(onSelect).toHaveBeenCalledWith("notice");
		expect(onPreview).not.toHaveBeenCalled();
	});

	it("已加入的归档频道仍列在已加入里，标明已归档，点开进会话看历史", () => {
		state.channels = [channel("notice", { joined: true, archived_at: "2026-12-01T00:00:00Z" })];
		const onSelect = vi.fn();
		render(
			<ChannelDirectory
				joined={[]}
				currentUserID="me"
				selectedID={null}
				previewID={null}
				onSelect={onSelect}
				onPreview={vi.fn()}
			/>,
		);
		const row = screen.getByRole("button", { name: /#公告/ });
		expect(row.textContent).toContain("已归档");
		fireEvent.click(row);
		expect(onSelect).toHaveBeenCalledWith("notice");
	});

	it("没有公开频道时给出空状态", () => {
		state.channels = [];
		render(
			<ChannelDirectory
				joined={[]}
				currentUserID="me"
				selectedID={null}
				previewID={null}
				onSelect={vi.fn()}
				onPreview={vi.fn()}
			/>,
		);
		expect(screen.getByText("还没有公开频道")).toBeTruthy();
	});
});

describe("ChannelPreviewPanel", () => {
	it("按时间顺序显示最近消息，加入后切到会话", async () => {
		state.preview = [
			{
				id: "m2",
				type: "text",
				content: "大家好",
				sender: { id: "u1", username: "momo", display_name: "Momo", avatar_url: "" },
				created_at: "2026-12-19T10:26:00Z",
			},
			{
				id: "m1",
				type: "system",
				content: "Momo加入了频道",
				sender: { id: "u1", username: "momo", display_name: "Momo", avatar_url: "" },
				created_at: "2026-12-19T10:25:00Z",
			},
		] as Partial<ChatMessage>[];
		state.join.mockImplementation(
			(_id: string, options: { onSuccess: (c: { id: string }) => void }) =>
				options.onSuccess({ id: "lobby" }),
		);
		const onJoined = vi.fn();
		render(
			<QueryClientProvider client={new QueryClient()}>
				<ChannelPreviewPanel
					channelID="lobby"
					currentUserID="me"
					onBack={vi.fn()}
					onJoined={onJoined}
				/>
			</QueryClientProvider>,
		);

		expect(screen.getByRole("heading", { name: "#大厅" })).toBeTruthy();
		expect(screen.getByText(/23 人，随便聊/)).toBeTruthy();
		const history = screen.getByRole("region", { name: "频道最近的消息" }).textContent ?? "";
		expect(history.indexOf("Momo加入了频道")).toBeLessThan(history.indexOf("大家好"));

		fireEvent.click(screen.getByRole("button", { name: "加入" }));
		await waitFor(() => expect(onJoined).toHaveBeenCalledWith("lobby"));
		expect(state.join).toHaveBeenCalledWith("lobby", expect.anything());
	});
});
