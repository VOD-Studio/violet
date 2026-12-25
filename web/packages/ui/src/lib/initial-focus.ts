/** 聚焦后会出现光标、在触屏上弹出键盘的控件。 */
const TEXT_ENTRY =
	"input:not([type='button'], [type='checkbox'], [type='color'], [type='file'], [type='image'], [type='radio'], [type='range'], [type='reset'], [type='submit']), textarea, [contenteditable]:not([contenteditable='false'])";

/**
 * 浮层打开时的落点。
 *
 * @remarks 打开浮层不替用户点输入框：键盘弹出会顶动正在进场的面板。原本要落到输入框时改为面板本身，按一次 Tab 就到它的第一个控件。
 * @param content - 浮层面板，须能以脚本聚焦（`tabIndex={-1}`）
 * @param target - 原本要聚焦的控件
 */
export function openingFocus(content: HTMLElement, target: HTMLElement | null): HTMLElement {
	return target && !target.matches(TEXT_ENTRY) ? target : content;
}
