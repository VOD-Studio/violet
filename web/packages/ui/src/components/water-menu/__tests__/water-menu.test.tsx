import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterButton } from "../../water-button";
import {
	WaterContextMenu,
	WaterContextMenuContent,
	WaterContextMenuItem,
	WaterContextMenuTrigger,
	WaterMenu,
	WaterMenuContent,
	WaterMenuItem,
	WaterMenuTrigger,
} from "../water-menu";

afterEach(cleanup);

it("键盘打开后选中一项会执行并收起，不可用的项不执行", async () => {
	const onSelect = vi.fn();
	const onDisabled = vi.fn();
	render(
		<WaterMenu modal={false}>
			<WaterMenuTrigger asChild>
				<WaterButton>更多</WaterButton>
			</WaterMenuTrigger>
			<WaterMenuContent className="scheme">
				<WaterMenuItem disabled onSelect={onDisabled}>
					归档
				</WaterMenuItem>
				<WaterMenuItem danger onSelect={onSelect}>
					删除
				</WaterMenuItem>
			</WaterMenuContent>
		</WaterMenu>,
	);
	fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
	expect(screen.getByRole("menu").className).toContain("scheme");
	fireEvent.click(screen.getByRole("menuitem", { name: "归档" }));
	expect(onDisabled).not.toHaveBeenCalled();
	fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
	expect(onSelect).toHaveBeenCalledOnce();
	expect(screen.queryByRole("menu")).toBeNull();
});

it("右键打开，链接项保留地址", () => {
	render(
		<WaterContextMenu>
			<WaterContextMenuTrigger>链接卡片</WaterContextMenuTrigger>
			<WaterContextMenuContent>
				<WaterContextMenuItem asChild>
					<a href="https://example.com/">打开链接</a>
				</WaterContextMenuItem>
			</WaterContextMenuContent>
		</WaterContextMenu>,
	);
	fireEvent.contextMenu(screen.getByText("链接卡片"));
	expect(screen.getByRole("menuitem", { name: "打开链接" }).getAttribute("href")).toBe(
		"https://example.com/",
	);
});
