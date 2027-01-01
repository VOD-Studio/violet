import type { Project } from "@entities/project/model/types";
import { render, screen, within } from "@testing-library/react";
import { TooltipProvider } from "@violet/ui";
import { describe, expect, it, vi } from "vitest";
import { ProjectRow } from "../ProjectRow";

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		to,
		params,
		children,
	}: React.ComponentProps<"a"> & { to: string; params: { slug: string } }) => (
		<a href={to.replace("$slug", params.slug)}>{children}</a>
	),
}));

const release = {
	tag: "v1.4.0",
	published_at: "2025-10-29T18:00:00Z",
	count: 12,
	html_url: "https://github.com/example/violet/releases/tag/v1.4.0",
};

const project = (overrides: Partial<Project> = {}): Project => ({
	id: "p1",
	title: "Violet",
	slug: "violet",
	description: "一个博客系统",
	url: "",
	github_url: "",
	docs_url: "",
	status: "stable",
	image_url: "",
	tech_stack: ["Go", "React"],
	sort_order: 1,
	created_at: "2026-08-01T00:00:00Z",
	...overrides,
});

const show = (overrides?: Partial<Project>) =>
	render(
		<TooltipProvider>
			<ul>
				<ProjectRow project={project(overrides)} first />
			</ul>
		</TooltipProvider>,
	);

describe("ProjectRow", () => {
	it("名字通向详情，写明状态、简介和技术栈", () => {
		show();

		const heading = screen.getByRole("heading", { level: 2, name: "Violet" });
		expect(within(heading).getByRole("link").getAttribute("href")).toBe("/projects/violet");
		expect(screen.getByText("稳定迭代")).toBeTruthy();
		expect(screen.getByText("一个博客系统")).toBeTruthy();
		expect(screen.getByRole("list", { name: "技术栈" }).textContent).toBe("GoReact");
		expect(screen.getAllByRole("link")).toHaveLength(1);
	});

	it("没有技术栈时不留空的列表", () => {
		show({ tech_stack: null as unknown as string[] });
		expect(screen.queryByRole("list", { name: "技术栈" })).toBeNull();
	});

	it("版本链接到它的发布页，日期按上海时间算", () => {
		show({ release });

		expect(screen.getByRole("link", { name: "v1.4.0" }).getAttribute("href")).toBe(
			release.html_url,
		);
		expect(screen.getByText("2025年10月30日").getAttribute("datetime")).toBe(
			release.published_at,
		);
		expect(screen.getByText("一共 12 版")).toBeTruthy();
	});

	it("发布地址对不上这个版本时只写版本号", () => {
		show({ release: { ...release, html_url: "https://github.com/example/violet/issues/1" } });

		expect(screen.getByText("v1.4.0")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "v1.4.0" })).toBeNull();
	});

	it("源码、文档和访问各有自己的链接，站内文档在当前页打开", () => {
		show({
			url: "https://example.com/demo",
			github_url: "https://github.com/example/violet",
			docs_url: "/guide#getting-started",
		});

		expect(screen.getByRole("link", { name: "打开看看" }).getAttribute("href")).toBe(
			"https://example.com/demo",
		);
		expect(screen.getByRole("link", { name: "源码" }).getAttribute("href")).toBe(
			"https://github.com/example/violet",
		);
		const docs = screen.getByRole("link", { name: "文档" });
		expect(docs.getAttribute("href")).toBe("/guide#getting-started");
		expect(docs.getAttribute("target")).toBeNull();
		expect(docs.parentElement?.closest("a")).toBeNull();
	});

	it("危险或不完整的地址不显示", () => {
		show({
			url: "example.com/demo",
			github_url: "javascript:alert(1)",
			docs_url: "/\\other.example/guide",
		});
		expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Violet"]);
	});
});
