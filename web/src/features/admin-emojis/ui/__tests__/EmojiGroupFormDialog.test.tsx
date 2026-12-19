import type { EmojiGroup } from "@entities/emoji/model/types";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const update = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());

vi.mock("@features/admin-emojis/api/mutations", () => ({
	useCreateEmojiGroup: () => ({ mutate: create, isPending: false }),
	useUpdateEmojiGroup: () => ({ mutate: update, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { EmojiGroupFormDialog } from "../EmojiGroupFormDialog";

const group = {
	id: 3,
	name: "贴纸",
	source: "custom",
	sort_order: 1,
	is_enabled: true,
	type: 1,
	meta: { size: 2 },
} as EmojiGroup;

describe("EmojiGroupFormDialog", () => {
	afterEach(() => {
		cleanup();
		update.mockReset();
		create.mockReset();
	});

	it("编辑时不再提供大小选择，提交不带尺寸、由服务端沿用当前档位", async () => {
		render(
			<EmojiGroupFormDialog
				open
				onOpenChange={vi.fn()}
				editingGroup={group}
				groupCount={3}
			/>,
		);
		expect(screen.queryByLabelText("表情大小")).toBeNull();
		expect(screen.getByText("在表情包详情里调整，会同时改到组内每个表情。")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "更新" }));
		await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
		const [{ body }] = update.mock.calls[0];
		expect(body.meta.size, "不写回可能过期的尺寸").toBeUndefined();
	});

	it("创建时仍可选择大小", () => {
		render(
			<EmojiGroupFormDialog open onOpenChange={vi.fn()} editingGroup={null} groupCount={3} />,
		);
		expect(screen.getByLabelText("表情大小")).toBeTruthy();
	});
});
