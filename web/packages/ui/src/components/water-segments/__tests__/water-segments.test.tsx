import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterSegmentLinks, WaterSegments } from "../water-segments";

afterEach(cleanup);

it("是一组有名称的单选，选另一段时报出新值", () => {
	const onValueChange = vi.fn();
	render(
		<WaterSegments
			label="会话类型"
			value="all"
			onValueChange={onValueChange}
			segments={[
				{ value: "all", label: "全部" },
				{ value: "unread", label: "未读" },
			]}
		/>,
	);
	expect(screen.getByRole("radiogroup", { name: "会话类型" })).toBeTruthy();
	expect(screen.getByRole("radio", { name: "全部" })).toHaveProperty("checked", true);
	fireEvent.click(screen.getByRole("radio", { name: "未读" }));
	expect(onValueChange).toHaveBeenCalledWith("unread");
});

it("链接形态是一组普通链接，当前项带 aria-current", () => {
	render(
		<WaterSegmentLinks
			label="博客视图"
			value="series"
			segments={[
				{ value: "posts", label: "文章" },
				{ value: "series", label: "系列" },
			]}
			renderLink={(value, props) => <a key={value} href={`/${value}`} {...props} />}
		/>,
	);
	expect(screen.getByRole("group", { name: "博客视图" })).toBeTruthy();
	expect(screen.getByRole("link", { name: "系列" }).getAttribute("aria-current")).toBe("page");
	expect(screen.getByRole("link", { name: "文章" }).hasAttribute("aria-current")).toBe(false);
});
