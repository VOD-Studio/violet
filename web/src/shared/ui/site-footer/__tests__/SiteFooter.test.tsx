import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { SiteFooter } from "../SiteFooter";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ to, ...props }: ComponentProps<"a"> & { to: string }) => <a href={to} {...props} />,
}));

describe("SiteFooter", () => {
	it("自定义版权文案优先于默认版权行", () => {
		render(<SiteFooter siteName="Violet" tagline="x" year={2026} copyright="版权所有" />);
		expect(screen.getByText("版权所有")).toBeTruthy();
	});

	it("外链在新标签页打开且带 noopener", () => {
		render(
			<SiteFooter
				siteName="Violet"
				tagline="x"
				year={2026}
				githubHref="https://github.com/xunrua"
				rssHref="/rss.xml"
			/>,
		);
		const github = screen.getByRole("link", { name: "GitHub" });
		expect(github.getAttribute("target")).toBe("_blank");
		expect(github.getAttribute("rel")).toContain("noopener");
		expect(screen.getByRole("link", { name: "RSS 订阅" }).getAttribute("href")).toBe(
			"/rss.xml",
		);
	});

	it("未提供 RSS 与 GitHub 地址时不渲染这两项", () => {
		render(<SiteFooter siteName="Violet" tagline="x" year={2026} />);
		expect(screen.queryByRole("link", { name: "GitHub" })).toBeNull();
		expect(screen.queryByRole("link", { name: "RSS 订阅" })).toBeNull();
	});

	it("域名与挂件按需渲染", () => {
		const { rerender } = render(
			<SiteFooter
				siteName="Violet"
				tagline="x"
				year={2026}
				domain="xunrua.top"
				ornament={<i data-testid="orn" />}
			/>,
		);
		expect(screen.getByText("xunrua.top")).toBeTruthy();
		expect(screen.getByTestId("orn")).toBeTruthy();
		rerender(<SiteFooter siteName="Violet" tagline="x" year={2026} />);
		expect(screen.queryByText("xunrua.top")).toBeNull();
	});

	it("提供 ICP 备案号时渲染指向工信部的外链，并在有域名时以分隔点并排", () => {
		const { rerender } = render(
			<SiteFooter
				siteName="Violet"
				tagline="x"
				year={2026}
				domain="xunrua.top"
				icpNumber="皖ICP备2025106353号"
			/>,
		);
		const icpLink = screen.getByRole("link", { name: "皖ICP备2025106353号" });
		expect(icpLink.getAttribute("href")).toBe("https://beian.miit.gov.cn/");
		expect(icpLink.getAttribute("target")).toBe("_blank");
		expect(icpLink.getAttribute("rel")).toContain("noopener");
		expect(screen.getByText("·")).toBeTruthy();

		rerender(
			<SiteFooter
				siteName="Violet"
				tagline="x"
				year={2026}
				icpNumber="皖ICP备2025106353号"
			/>,
		);
		expect(screen.getByRole("link", { name: "皖ICP备2025106353号" })).toBeTruthy();
		expect(screen.queryByText("·")).toBeNull();

		rerender(<SiteFooter siteName="Violet" tagline="x" year={2026} icpNumber="   " />);
		expect(screen.queryByRole("link", { name: "皖ICP备2025106353号" })).toBeNull();
	});

	it("提供公安联网备案号时自动提取数字生成核验链接，并与域名、ICP 并排展示", () => {
		const { rerender } = render(
			<SiteFooter
				siteName="Violet"
				tagline="x"
				year={2026}
				domain="xunrua.top"
				icpNumber="皖ICP备2025106353号"
				policeBeian="皖公网安备 34010402700001号"
			/>,
		);
		const policeLink = screen.getByRole("link", { name: "皖公网安备 34010402700001号" });
		expect(policeLink.getAttribute("href")).toBe(
			"https://beian.mps.gov.cn/#/query/webSearch?code=34010402700001",
		);
		expect(policeLink.getAttribute("target")).toBe("_blank");
		expect(policeLink.getAttribute("rel")).toContain("noopener");
		expect(screen.getAllByText("·")).toHaveLength(2);

		rerender(
			<SiteFooter siteName="Violet" tagline="x" year={2026} policeBeian="无编号备案文案" />,
		);
		expect(screen.getByRole("link", { name: "无编号备案文案" }).getAttribute("href")).toBe(
			"https://beian.mps.gov.cn/",
		);
		expect(screen.queryByText("·")).toBeNull();
	});
});
