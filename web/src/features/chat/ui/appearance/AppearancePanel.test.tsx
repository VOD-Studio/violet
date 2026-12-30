import { CHAT_BADGES } from "@entities/chat-badge";
import { ApiError } from "@shared/api/error";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AnimatePresence } from "motion/react";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchOwnAppearance, saveOwnAppearance } from "../../api/appearance";
import { appearanceKeys } from "../../api/appearance-queries";
import { fetchOwnBadges } from "../../api/chat-badges";
import { useChatAppearance } from "../../hooks/useChatAppearance";
import type { ChatAppearanceState } from "../../model/appearance";
import { useChatBackgroundStore } from "../../model/appearance-background";
import { EMPTY_APPEARANCE } from "../../model/appearance-catalog";
import { AppearancePanel } from "./AppearancePanel";
import { ChatAppearanceProvider } from "./ChatAppearanceProvider";
import { useChatBackground } from "./useChatBackground";

vi.mock("../../api/appearance", () => ({
	fetchOwnAppearance: vi.fn(),
	fetchAppearances: vi.fn(async () => ({})),
	saveOwnAppearance: vi.fn(),
}));
vi.mock("../../api/chat-badges", () => ({ fetchOwnBadges: vi.fn() }));
vi.mock("../ChatAvatar", () => ({ ChatAvatar: () => null }));

const user = {
	id: "11111111-1111-4111-8111-111111111111",
	username: "lin",
	display_name: "林间",
	avatar_url: "",
};
const otherID = "22222222-2222-4222-8222-222222222222";
const initial: ChatAppearanceState = { ...EMPTY_APPEARANCE, badge_ids: [], revision: 1 };

/** 对话里别处看到的样子：气泡和背景。 */
function Look({ id }: { id: string }) {
	return (
		<output data-testid={id}>
			{`${useChatAppearance(id).bubble_theme_id || "lake"} ${useChatBackground(id)}`}
		</output>
	);
}
const look = (id = user.id) => screen.getByTestId(id).textContent;

function openPanel(saved = initial) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	client.setQueryData(appearanceKeys.own(user.id), saved);
	vi.mocked(fetchOwnAppearance).mockResolvedValue(saved);
	function Harness() {
		const [open, setOpen] = useState(false);
		const conversation = useRef<HTMLDivElement>(null);
		return (
			<ChatAppearanceProvider currentUserID={user.id} userIDs={[otherID]}>
				<button type="button" onClick={() => setOpen(true)}>
					聊天外观
				</button>
				<div ref={conversation}>
					<Look id={user.id} />
					<Look id={otherID} />
				</div>
				<AnimatePresence>
					{open && (
						<AppearancePanel
							user={user}
							conversationRef={conversation}
							onClose={() => setOpen(false)}
						/>
					)}
				</AnimatePresence>
			</ChatAppearanceProvider>
		);
	}
	render(
		<QueryClientProvider client={client}>
			<Harness />
		</QueryClientProvider>,
	);
	const opener = screen.getByRole("button", { name: "聊天外观" });
	opener.focus();
	fireEvent.click(opener);
	return { opener, client };
}
const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const closed = () => waitFor(() => expect(screen.queryByRole("complementary")).toBeNull());

beforeEach(() => {
	vi.resetAllMocks();
	useChatBackgroundStore.setState({ backgrounds: {} });
	localStorage.removeItem("violet:chat-backgrounds");
	vi.mocked(fetchOwnBadges).mockResolvedValue([]);
	vi.mocked(saveOwnAppearance).mockImplementation(async (state) => ({
		...state,
		revision: state.revision + 1,
	}));
});

describe("聊天外观侧栏", () => {
	it("挑的时候对话马上换样子，没保存就关掉会还原，焦点回到按钮", async () => {
		const { opener } = openPanel();
		expect(document.activeElement).toBe(screen.getByRole("heading", { name: "聊天外观" }));
		pick("墨色");
		pick("背景");
		pick("素面");
		expect(look()).toBe("basic-ink plain");
		expect(look(otherID)).toBe("lake lake");
		press("关闭");
		await closed();
		expect(look()).toBe("lake lake");
		expect(saveOwnAppearance).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(opener);
		fireEvent.click(opener);
		expect(screen.getByRole("radio", { name: "湖水", checked: true })).toBeTruthy();
	});

	it("保存期间不能关，存好后收起并留下新样子", async () => {
		const pending = Promise.withResolvers<ChatAppearanceState>();
		vi.mocked(saveOwnAppearance).mockReturnValue(pending.promise);
		const { client } = openPanel();
		pick("墨色");
		press("保存");
		await waitFor(() => expect(saveOwnAppearance).toHaveBeenCalledTimes(1));
		fireEvent.keyDown(screen.getByRole("complementary"), { key: "Escape" });
		expect(screen.getByRole("complementary", { name: "聊天外观" })).toBeTruthy();
		const saved = { ...initial, bubble_theme_id: "basic-ink", revision: 2 };
		await act(async () => pending.resolve(saved));
		await closed();
		expect(client.getQueryData(appearanceKeys.own(user.id))).toEqual(saved);
		expect(look()).toBe("basic-ink lake");
	});

	it("别的设备改过时留着这份，可以读新的，也可以用我这份", async () => {
		vi.mocked(saveOwnAppearance).mockRejectedValueOnce(
			new ApiError({ status: 409, error: "conflict", message: "conflict" }),
		);
		openPanel();
		pick("和纸");
		press("保存");
		expect((await screen.findByRole("alert")).textContent).toContain("没有存进去");
		expect(look()).toBe("basic-washi lake");
		vi.mocked(fetchOwnAppearance).mockResolvedValue({
			...initial,
			bubble_theme_id: "basic-paper",
			revision: 3,
		});
		press("用我这份");
		await closed();
		expect(saveOwnAppearance).toHaveBeenLastCalledWith({
			...initial,
			bubble_theme_id: "basic-washi",
			revision: 3,
		});
	});

	it("读新的以后换成服务端那份", async () => {
		vi.mocked(saveOwnAppearance).mockRejectedValueOnce(
			new ApiError({ status: 409, error: "conflict", message: "conflict" }),
		);
		openPanel();
		pick("和纸");
		press("保存");
		await screen.findByRole("alert");
		vi.mocked(fetchOwnAppearance).mockResolvedValue({
			...initial,
			bubble_theme_id: "basic-paper",
			revision: 3,
		});
		press("读新的");
		await waitFor(() => expect(look()).toBe("basic-paper lake"));
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("只换背景不发请求，其余装饰照旧，并按账号记在本机", async () => {
		const custom = {
			...initial,
			bubble_theme_id: "moon-letter",
			avatar_frame_id: "moon-cloud",
			badge_ids: ["rua"],
		};
		openPanel(custom);
		pick("背景");
		pick("素面");
		press("保存");
		await closed();
		expect(saveOwnAppearance).not.toHaveBeenCalled();
		expect(look()).toBe("moon-letter plain");
		expect(localStorage.getItem("violet:chat-backgrounds")).toContain("plain");
	});

	it("徽章按点的顺序戴，满三枚后其余不能点，没得到的一直不能点", async () => {
		const owned = CHAT_BADGES.slice(0, 4);
		vi.mocked(fetchOwnBadges).mockResolvedValue(
			owned.map(({ id }) => ({ badge_id: id, awarded_at: "2026-12-01T00:00:00Z" })),
		);
		openPanel();
		pick("徽章");
		const badge = (index: number) =>
			screen.getByRole<HTMLButtonElement>("button", {
				name: new RegExp(`^${CHAT_BADGES[index].name}`),
			});
		await waitFor(() => badge(0));
		expect(badge(4).disabled).toBe(true);
		for (const index of [0, 1, 2]) fireEvent.click(badge(index));
		expect(badge(3).disabled).toBe(true);
		fireEvent.click(badge(0));
		fireEvent.click(badge(3));
		expect(badge(3).textContent).toContain("第 3 枚");
		press("保存");
		await closed();
		expect(saveOwnAppearance).toHaveBeenCalledWith({
			...initial,
			badge_ids: [owned[1].id, owned[2].id, owned[3].id],
		});
	});
});
