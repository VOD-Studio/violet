import type { Announcement } from "@features/settings/model/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readAnnouncementIds } from "../../lib/read-ids";
import { AnnouncementArticle } from "../AnnouncementArticle";

const announcement: Announcement = {
	id: 7,
	title: "停机半小时",
	content: "升级数据库。",
	severity: "warning",
	display: "banner",
	start_time: "2026-12-02T18:00:00Z",
	affects: ["全站", "聊天"],
	created_at: "2026-12-01T08:40:00Z",
};

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function show() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<AnnouncementArticle announcement={announcement} status="active" />
		</QueryClientProvider>,
	);
}

it("只写有的起止时间，并写明影响哪里", () => {
	show();
	expect(screen.getByText("生效中")).toBeTruthy();
	expect(screen.getByText("从").nextSibling?.textContent).toContain("02:00");
	expect(screen.queryByText("到")).toBeNull();
	expect(screen.getByText("全站、聊天")).toBeTruthy();
});

it("点过知道了就记住，下次打开直接是看过了，别的公告不受影响", () => {
	localStorage.setItem("announcement:read-ids", "[3]");
	show();
	fireEvent.click(screen.getByRole("button", { name: "知道了" }));
	expect([...readAnnouncementIds()]).toEqual([3, 7]);
	cleanup();
	show();
	expect(screen.getByText("看过了")).toBeTruthy();
	expect(screen.queryByRole("button", { name: "知道了" })).toBeNull();
});
