import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterSegments } from "../water-segments";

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
