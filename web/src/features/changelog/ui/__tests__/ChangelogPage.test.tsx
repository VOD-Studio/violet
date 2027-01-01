import type { ReleasesData } from "@shared/api/releases";
import { releasesKeys } from "@shared/api/releases";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangelogPage } from "../ChangelogPage";

const scrolled = vi.fn();
beforeEach(() => {
	scrolled.mockClear();
	Element.prototype.scrollTo = vi.fn() as typeof Element.prototype.scrollTo;
	Element.prototype.scrollIntoView = function (this: Element) {
		scrolled(this.id);
	};
});
afterEach(() => {
	cleanup();
	window.history.replaceState(null, "", "/");
});

function show(count: number, items: string[] = ["**web:** 改了一处"]) {
	const releases = Array.from({ length: count }, (_, index) => ({
		tag: `v1.${count - index}.0`,
		name: "",
		published_at: "2026-12-30T08:00:00Z",
		body: "",
		categories: [{ label: "修复", items }],
		breaking: false,
		html_url: "",
	}));
	const data: ReleasesData = { current_version: `v1.${count}.0`, releases };
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
	});
	client.setQueryData(releasesKeys.all, data);
	render(
		<QueryClientProvider client={client}>
			<ChangelogPage />
		</QueryClientProvider>,
	);
}

describe("更新日志", () => {
	it("先列十版，往前翻再接着列，数量按全部算", () => {
		show(13);
		expect(screen.getByText("从 v1.1.0 到现在，一共 13 版")).toBeTruthy();
		expect(screen.getAllByRole("article")).toHaveLength(10);
		fireEvent.click(screen.getByRole("button", { name: "再往前翻" }));
		expect(screen.getAllByRole("article")).toHaveLength(13);
		expect(screen.queryByRole("button", { name: "更早的版本" })).toBeNull();
	});

	it("地址指向还没列出来的一版时，先列到那里再翻过去", () => {
		window.history.replaceState(null, "", "/changelog#rel-v1.2.0");
		show(13);
		expect(screen.getByRole("heading", { name: "v1.2.0" })).toBeTruthy();
		expect(scrolled).toHaveBeenCalledWith("rel-v1.2.0");
	});

	it("一类改动太多时先收起，展开后可以再收", () => {
		show(
			1,
			Array.from({ length: 8 }, (_, index) => `**web:** 第 ${index + 1} 处`),
		);
		const list = within(screen.getByRole("article"));
		expect(list.getAllByRole("listitem")).toHaveLength(6);
		fireEvent.click(list.getByRole("button", { name: "展开全部 8 条" }));
		expect(list.getAllByRole("listitem")).toHaveLength(8);
		fireEvent.click(list.getByRole("button", { name: "收起" }));
		expect(list.getAllByRole("listitem")).toHaveLength(6);
	});
});
