import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, expect, it } from "vitest";
import { WaterSearch } from "../water-search";

afterEach(cleanup);

it("有字时才能清空，清空后焦点回到输入框", () => {
	const ref = createRef<HTMLInputElement>();
	function Example() {
		const [value, setValue] = useState("");
		return <WaterSearch ref={ref} aria-label="搜索" value={value} onValueChange={setValue} />;
	}
	render(<Example />);
	const input = screen.getByRole("searchbox", { name: "搜索" });
	expect(ref.current).toBe(input);
	expect(screen.queryByRole("button")).toBeNull();
	fireEvent.change(input, { target: { value: "湖" } });
	fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
	expect(input).toHaveProperty("value", "");
	expect(document.activeElement).toBe(input);
	expect(screen.queryByRole("button")).toBeNull();
});

it("只读时不能清空", () => {
	render(<WaterSearch aria-label="搜索" value="湖" readOnly onValueChange={() => {}} />);
	expect(screen.queryByRole("button")).toBeNull();
});
