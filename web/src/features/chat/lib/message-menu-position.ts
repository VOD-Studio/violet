/** 相对聊天区域的矩形，单位像素。 */
export interface MenuRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface Size {
	width: number;
	height: number;
}

export interface MessageMenuPosition {
	menu: { x: number; y: number };
	/** 没有回应托盘时为 null。 */
	tray: { x: number; y: number } | null;
}

/** 菜单、托盘与聊天区域边缘的最小距离。 */
const EDGE = 10;
/** 与消息之间的空隙。 */
const GAP = 8;
/** 比这更宽的消息，菜单优先放在旁边而不是上面。 */
const WIDE_MESSAGE = 300;

const clamp = (value: number, low: number, high: number) =>
	Math.max(low, Math.min(value, Math.max(low, high)));

/**
 * 消息留在原地，在它四周给回应托盘和菜单找空位。
 *
 * @remarks 托盘先上后下；菜单依次试下方、上方、旁边，都放不下时贴着底边盖在消息上。
 */
export function placeMessageMenu({
	message,
	area,
	menu,
	tray,
	mine,
}: {
	message: MenuRect;
	area: Size;
	menu: Size;
	tray: Size | null;
	mine: boolean;
}): MessageMenuPosition {
	const right = message.x + message.width;
	const bottom = message.y + message.height;
	const trayRoom = tray ? tray.height + GAP : 0;
	const trayAbove = message.y - trayRoom >= EDGE;
	const trayBelow = !trayAbove && bottom + trayRoom <= area.height - EDGE;
	const trayX = tray
		? clamp(mine ? right - tray.width : message.x, EDGE, area.width - tray.width - EDGE)
		: 0;
	const trayY = tray ? (trayAbove ? message.y - trayRoom : trayBelow ? bottom + GAP : EDGE) : 0;

	const alignedX = clamp(
		mine ? right - menu.width : message.x,
		EDGE,
		area.width - menu.width - EDGE,
	);
	const belowY = bottom + GAP + (trayBelow ? trayRoom : 0);
	const aboveY = message.y - (trayAbove ? trayRoom : 0) - GAP - menu.height;
	const besideX = mine
		? Math.min(message.x, tray ? trayX : message.x) - GAP - menu.width
		: Math.max(right, tray ? trayX + tray.width : right) + GAP;
	const besideFits = besideX >= EDGE && besideX + menu.width <= area.width - EDGE;
	const aboveFits = aboveY >= EDGE;

	const lowest = area.height - menu.height - EDGE;
	let place: { x: number; y: number };
	if (belowY <= lowest) place = { x: alignedX, y: belowY };
	else if (aboveFits && message.width < WIDE_MESSAGE) place = { x: alignedX, y: aboveY };
	else if (besideFits) place = { x: besideX, y: clamp(bottom - menu.height, EDGE, lowest) };
	else if (aboveFits) place = { x: alignedX, y: aboveY };
	else place = { x: alignedX, y: Math.max(EDGE, lowest) };
	return { menu: place, tray: tray && { x: trayX, y: trayY } };
}
