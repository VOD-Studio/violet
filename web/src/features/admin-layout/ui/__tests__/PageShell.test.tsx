import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageShell } from "../PageShell";

/**
 * PageShell 内边距回归测试。
 *
 * 回归背景:内边距职责从 admin 布局 <main> 移入 PageShell 后,
 * 无标题区页面(description/action/sticky 均空)走 early return 裸 div,
 * 丢失内边距导致内容紧贴边缘(概览页)。
 */
describe("PageShell 内边距", () => {
	it("无标题区(early return)也保留页面内边距,内容不贴边", () => {
		const { container } = render(
			<PageShell title="概览">
				<p>内容</p>
			</PageShell>,
		);
		// 滚动容器无水平 padding(滚动条贴边),padding 下沉到内层 wrapper
		const wrapper = container.firstElementChild?.firstElementChild;
		expect(wrapper?.className).toContain("px-4");
	});

	it("有标题区(正常路径)内容区带内边距", () => {
		const { container } = render(
			<PageShell title="文章管理" description="管理博客文章">
				<p>内容</p>
			</PageShell>,
		);
		// .isolate 是滚动容器(无水平 padding),其内层 wrapper 带 padding
		const content = container.querySelector(".isolate > div");
		expect(content?.className).toContain("px-4");
	});
});

describe("PageShell 布局", () => {
	it("标题区底线常驻（未滚动时透明），滚动时不改变高度", () => {
		const { container } = render(
			<PageShell title="用户" sticky={<div>筛选</div>}>
				<p>内容</p>
			</PageShell>,
		);
		const header = container.querySelector(".isolate")?.previousElementSibling;
		expect(header?.className).toContain("border-b");
		expect(header?.className).toContain("border-transparent");
	});

	it("窄屏整页滚动并给内容区留出大半屏，宽屏才固定标题区、内容区单独滚动", () => {
		const { container } = render(
			<PageShell title="用户" sticky={<div>筛选</div>}>
				<p>内容</p>
			</PageShell>,
		);
		const outer = container.firstElementChild;
		expect(outer?.className).toContain("md:h-full");
		expect(outer?.className).not.toMatch(/(^|\s)h-full/);
		const body = container.querySelector(".isolate");
		expect(body?.className).toContain("min-h-[75dvh]");
		expect(body?.className).toContain("md:overflow-y-auto");
		expect(body?.className).toContain("md:[scrollbar-gutter:stable]");
	});

	it("没有标题区时窄屏也随外层一起滚，不另起一层全高滚动", () => {
		const { container } = render(
			<PageShell title="运行策略">
				<p>内容</p>
			</PageShell>,
		);
		const scroller = container.firstElementChild;
		expect(scroller?.className).toContain("md:overflow-y-auto");
		expect(scroller?.className).not.toMatch(/(^|\s)(h-full|overflow-y-auto)/);
	});
});
