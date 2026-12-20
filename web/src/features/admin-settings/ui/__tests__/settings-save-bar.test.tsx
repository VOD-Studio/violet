import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { countDirtyFields, SettingsSaveBar } from "../SettingsSaveBar";

describe("SettingsSaveBar 设置保存条", () => {
	it("没有改动时不显示", () => {
		const { container } = render(
			<SettingsSaveBar count={0} pending={false} onSave={vi.fn()} />,
		);
		expect(container.textContent).toBe("");
	});

	it("写明几项没保存，⌘S 与按钮都能保存，放弃回到已保存", () => {
		const onSave = vi.fn();
		const onDiscard = vi.fn();
		render(<SettingsSaveBar count={2} pending={false} onSave={onSave} onDiscard={onDiscard} />);
		expect(screen.getByText("有 2 项改动还没保存")).toBeTruthy();
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		fireEvent.keyDown(window, { key: "S", ctrlKey: true });
		fireEvent.click(screen.getByRole("button", { name: "保存" }));
		expect(onSave).toHaveBeenCalledTimes(3);
		fireEvent.click(screen.getByRole("button", { name: "放弃" }));
		expect(onDiscard).toHaveBeenCalledTimes(1);
	});

	it("保存不可用时快捷键也不触发", () => {
		const onSave = vi.fn();
		render(<SettingsSaveBar count pending={false} disabled onSave={onSave} />);
		expect(screen.getByText("有改动还没保存")).toBeTruthy();
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		expect(onSave).not.toHaveBeenCalled();
	});

	it("数出嵌套 dirtyFields 里为 true 的叶子", () => {
		expect(
			countDirtyFields({ a: true, b: { c: true, d: false }, e: [true, false, { f: true }] }),
		).toBe(4);
		expect(countDirtyFields(undefined)).toBe(0);
	});
});
