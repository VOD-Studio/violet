import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConversationMessageSearch } from "./ConversationMessageSearch";

const fetchPage = vi.hoisted(() => vi.fn());
vi.mock("@shared/api/request", async (original) => ({
	...(await original<typeof import("@shared/api/request")>()),
	apiGetPaged: fetchPage,
}));

afterEach(() => {
	cleanup();
	fetchPage.mockReset();
});

function setup() {
	const onSelect = vi.fn();
	render(
		<QueryClientProvider
			client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
		>
			<ConversationMessageSearch
				conversationID="c"
				loadedCount={0}
				onSelect={onSelect}
				onClose={() => {}}
			/>
		</QueryClientProvider>,
	);
	return { onSelect, input: screen.getByLabelText("搜索这个会话") };
}
const page = (ids: string[], next: string | null = null) => ({
	data: ids.map((id) => ({ id, is_deleted: false })),
	pagination: { next_cursor: next },
});

it("在全部历史里找，跳到最近的一条，翻到头接着取更早的", async () => {
	fetchPage.mockResolvedValueOnce(page(["3", "2"], "older")).mockResolvedValueOnce(page(["1"]));
	const { onSelect, input } = setup();
	fireEvent.change(input, { target: { value: " 报告 " } });
	await waitFor(() => expect(onSelect).toHaveBeenLastCalledWith("3"));
	expect(fetchPage.mock.calls[0][1].params.q).toBe("报告");
	expect(screen.getByRole("status").textContent).toBe("1 / 2+");
	fireEvent.keyDown(input, { key: "Enter" });
	expect(onSelect).toHaveBeenLastCalledWith("2");
	fireEvent.keyDown(input, { key: "Enter" });
	await waitFor(() => expect(onSelect).toHaveBeenLastCalledWith("1"));
	expect(screen.getByRole("status").textContent).toBe("3 / 3");
	fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
	expect(onSelect).toHaveBeenLastCalledWith("2");
});

it("没查到时可以再查一次，没有结果时说明", async () => {
	fetchPage.mockRejectedValueOnce(new Error("断网了")).mockResolvedValueOnce(page([]));
	const { onSelect, input } = setup();
	fireEvent.change(input, { target: { value: "球" } });
	fireEvent.click(await screen.findByRole("button", { name: "再查一次" }));
	await waitFor(() => expect(screen.getByRole("status").textContent).toBe("没有"));
	expect(onSelect).not.toHaveBeenCalled();
});
