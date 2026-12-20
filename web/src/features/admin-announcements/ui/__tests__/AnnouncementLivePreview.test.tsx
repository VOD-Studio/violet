import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ total: 1 }));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));
vi.mock("../../api/queries", () => ({
	SCHEDULE_REFRESH_MS: 60_000,
	useAdminAnnouncements: () => ({
		data: {
			data: [{ id: 1, title: "新年快乐", display: "card", severity: "info", type: "info" }],
			pagination: { page: 1, limit: 100, total: state.total },
		},
		isLoading: false,
	}),
}));

import { AnnouncementLivePreview } from "../AnnouncementLivePreview";

afterEach(cleanup);

describe("AnnouncementLivePreview", () => {
	it("进行中的公告超过一页时说明还有多少条没列出", () => {
		state.total = 130;
		render(<AnnouncementLivePreview />);
		expect(
			screen.getByText("另有 129 条进行中的公告未在此列出，可在「进行中」页签查看全部"),
		).toBeTruthy();
	});

	it("全部列出时不加说明", () => {
		state.total = 1;
		render(<AnnouncementLivePreview />);
		expect(screen.queryByText(/未在此列出/)).toBeNull();
	});
});
