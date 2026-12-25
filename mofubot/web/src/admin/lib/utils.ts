import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** 打开时焦点落在面板本身：聚焦输入框会弹出键盘，把正在进场的面板顶开。按一次 Tab 就到第一个控件 */
export function focusPanel(event: Event) {
	event.preventDefault();
	(event.currentTarget as HTMLElement).focus({ preventScroll: true });
}
