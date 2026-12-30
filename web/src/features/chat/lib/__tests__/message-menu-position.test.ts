import { expect, it } from "vitest";
import { placeMessageMenu } from "../message-menu-position";

const area = { width: 800, height: 700 };
const menu = { width: 190, height: 220 };
const tray = { width: 360, height: 50 };
const at = (y: number, height = 40, width = 200, x = 100) => ({ x, y, width, height });

it("上下都有空位时托盘在上、菜单在下", () => {
	expect(placeMessageMenu({ message: at(300), area, menu, tray, mine: false })).toEqual({
		tray: { x: 100, y: 242 },
		menu: { x: 100, y: 348 },
	});
});

it("消息贴着顶部时托盘到下面，菜单再往下", () => {
	const place = placeMessageMenu({ message: at(10), area, menu, tray, mine: false });
	expect(place.tray?.y).toBe(58);
	expect(place.menu.y).toBe(116);
});

it("消息贴着底部时短消息的菜单在上面，不盖住托盘", () => {
	const place = placeMessageMenu({ message: at(650), area, menu, tray, mine: false });
	expect(place.tray?.y).toBe(592);
	expect(place.menu.y + menu.height).toBeLessThanOrEqual(592);
});

it("自己的消息靠右对齐，窄屏不超出边缘", () => {
	const phone = { width: 375, height: 700 };
	const place = placeMessageMenu({
		message: at(300, 40, 60, 299),
		area: phone,
		menu,
		tray: { width: 355, height: 50 },
		mine: true,
	});
	expect(place.menu.x + menu.width).toBe(359);
	expect(place.tray?.x).toBe(10);
});

it("消息占满整屏时菜单贴底，仍在区域内", () => {
	const place = placeMessageMenu({
		message: at(0, 700, 620, 90),
		area,
		menu,
		tray,
		mine: false,
	});
	expect(place.menu.y + menu.height).toBeLessThanOrEqual(690);
	expect(place.menu.y).toBeGreaterThanOrEqual(10);
});
