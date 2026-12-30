import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EmojiPickerGroup, EmojiPickerItem } from "..";
import { EmojiPickerPanel } from "..";

const item = (id: string, extra: Partial<EmojiPickerItem> = {}): EmojiPickerItem => ({
	id,
	name: id,
	content: id,
	placeholder: `[${id}]`,
	...extra,
});
const many = (prefix: string, count: number) =>
	Array.from({ length: count }, (_, index) => item(`${prefix}${index}`));

const groups: EmojiPickerGroup[] = [
	{
		id: "recent",
		label: "最近用过",
		icon: "🕘",
		sections: [
			{
				id: "recent",
				label: "最近用过",
				density: "small",
				items: [],
				emptyMessage: "用过的表情会出现在这里",
			},
		],
	},
	{
		id: "faces",
		label: "小黄脸",
		note: "来自 B 站",
		sections: [
			{
				id: "faces",
				label: "小黄脸",
				density: "small",
				items: [
					item("微笑", { aliases: ["wx"] }),
					item("锁住", { disabledReason: "会员专属" }),
					item("点赞", { selected: true }),
					...many("脸", 9),
				],
			},
		],
	},
	{
		id: "mine",
		label: "收藏",
		sections: [
			{
				id: "owned",
				label: "我上传的",
				note: "3 / 100",
				density: "large",
				items: many("猫", 5),
				action: <button type="button">上传表情</button>,
			},
		],
	},
	{
		id: "text",
		label: "颜文字",
		sections: [{ id: "text", label: "颜文字", density: "text", items: many("字", 3) }],
	},
];

const button = (name: string) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });

afterEach(cleanup);

describe("EmojiPickerPanel", () => {
	it("所有分组连成一条列表，打开时停在第一个有表情的组", () => {
		render(<EmojiPickerPanel groups={groups} onSelect={vi.fn()} />);
		expect(tab("小黄脸").getAttribute("aria-selected")).toBe("true");
		expect(screen.getByText("用过的表情会出现在这里")).toBeTruthy();
		expect(button("微笑")).toBeTruthy();
		expect(button("猫0")).toBeTruthy();
		expect(button("字0")).toBeTruthy();
		expect(screen.getByText("3 / 100")).toBeTruthy();
	});

	it("指针选取不抢编辑器的焦点，把按钮交给宿主；锁住和已回应的不能选", () => {
		const onSelect = vi.fn();
		render(
			<>
				<textarea aria-label="正文" />
				<EmojiPickerPanel groups={groups} onSelect={onSelect} />
			</>,
		);
		const editor = screen.getByRole("textbox", { name: "正文" });
		editor.focus();
		expect(fireEvent.mouseDown(button("微笑"))).toBe(false);
		fireEvent.click(button("微笑"));
		expect(document.activeElement).toBe(editor);
		expect(onSelect).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ placeholder: "[微笑]" }),
			button("微笑"),
		);
		expect(button("锁住").getAttribute("aria-description")).toContain("会员专属");
		fireEvent.click(button("锁住"));
		fireEvent.click(button("点赞，已回应"));
		expect(onSelect).toHaveBeenCalledOnce();
	});

	it("allowSelected 时已回应的可以再选来取消，锁住的仍不行", () => {
		const onSelect = vi.fn();
		render(<EmojiPickerPanel groups={groups} onSelect={onSelect} allowSelected />);
		fireEvent.click(button("点赞，已回应"));
		fireEvent.click(button("锁住"));
		expect(onSelect).toHaveBeenCalledOnce();
	});

	it("表情只占一个 Tab 停靠点，方向键按列走到下一组，上传格占位但不会被选中", () => {
		render(<EmojiPickerPanel groups={groups} onSelect={vi.fn()} />);
		const list = screen.getByRole("group", { name: "表情" });
		expect(
			within(list)
				.getAllByRole("button")
				.filter((entry) => entry.tabIndex === 0 && entry.textContent !== "上传表情"),
		).toEqual([button("微笑")]);
		const press = (key: string) =>
			fireEvent.keyDown(document.activeElement as HTMLElement, { key });
		button("微笑").focus();
		press("ArrowDown");
		expect(document.activeElement).toBe(button("脸5"));
		// 大表情第一格是上传，正下方最近的是它右边那张
		press("ArrowDown");
		expect(document.activeElement).toBe(button("猫0"));
		press("End");
		expect(document.activeElement).toBe(button("字2"));
		press("ArrowRight");
		expect(document.activeElement).toBe(button("字2"));
		press("Home");
		expect(document.activeElement).toBe(button("微笑"));
	});

	it("标签左右循环，键盘换组后焦点跟着走", () => {
		render(<EmojiPickerPanel groups={groups} onSelect={vi.fn()} />);
		tab("小黄脸").focus();
		fireEvent.keyDown(tab("小黄脸"), { key: "End" });
		expect(document.activeElement).toBe(tab("颜文字"));
		fireEvent.keyDown(tab("颜文字"), { key: "ArrowRight" });
		expect(document.activeElement).toBe(tab("最近用过"));
		expect(tab("最近用过").getAttribute("aria-selected")).toBe("true");
		expect(tab("颜文字").tabIndex).toBe(-1);
	});

	it("按名字、别名或分组名搜索，搜到的也能用方向键选", () => {
		const onSelect = vi.fn();
		render(<EmojiPickerPanel groups={groups} onSelect={onSelect} />);
		const search = screen.getByRole("searchbox", { name: "搜表情" });
		fireEvent.change(search, { target: { value: "WX" } });
		const results = screen.getByRole("group", { name: "搜到的表情" });
		expect(within(results).getAllByRole("button")).toHaveLength(1);
		expect(screen.queryByRole("tablist")).toBeNull();
		fireEvent.change(search, { target: { value: "小黄脸" } });
		expect(within(results).getAllByRole("button")).toHaveLength(12);
		const first = within(results).getByRole("button", { name: "微笑" });
		first.focus();
		fireEvent.keyDown(first, { key: "ArrowDown" });
		fireEvent.click(document.activeElement as HTMLElement);
		expect(onSelect).toHaveBeenCalledWith(
			expect.objectContaining({ id: "脸5" }),
			expect.any(HTMLElement),
		);
		fireEvent.change(search, { target: { value: "没有的" } });
		expect(screen.getByRole("status").textContent).toBe("没有叫这个的，换个词试试");
	});

	it("全部分组写明数量和来历，点一组就收起并跳过去", async () => {
		render(<EmojiPickerPanel groups={groups} onSelect={vi.fn()} />);
		fireEvent.click(button("看全部分组"));
		const overview = screen.getByRole("group", { name: "全部分组" });
		expect(within(overview).getByText("12，来自 B 站")).toBeTruthy();
		fireEvent.click(within(overview).getByRole("button", { name: /颜文字/ }));
		expect(button("看全部分组").getAttribute("aria-pressed")).toBe("false");
		expect(tab("颜文字").getAttribute("aria-selected")).toBe("true");
		await waitFor(() => expect(screen.queryByRole("group", { name: "全部分组" })).toBeNull());
	});

	it("加载和出错时不露出旧表情，出错可以重试", () => {
		const onRetry = vi.fn();
		const { rerender } = render(
			<EmojiPickerPanel groups={groups} onSelect={vi.fn()} status="loading" />,
		);
		expect(screen.getByRole("status", { name: "正在加载表情" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "微笑" })).toBeNull();
		rerender(
			<EmojiPickerPanel
				groups={groups}
				onSelect={vi.fn()}
				status="error"
				errorMessage="连不上"
				onRetry={onRetry}
			/>,
		);
		expect(screen.getByRole("alert").textContent).toContain("连不上");
		fireEvent.click(button("重新加载"));
		expect(onRetry).toHaveBeenCalledOnce();
	});
});
