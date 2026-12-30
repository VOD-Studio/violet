import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterInput, WaterTextarea } from "../water-input";

afterEach(cleanup);

it("属性和 ref 落在原生输入框上", () => {
	const onChange = vi.fn();
	let node: HTMLInputElement | null = null;
	render(
		<WaterInput
			ref={(element) => {
				node = element;
			}}
			aria-label="名称"
			aria-invalid
			maxLength={80}
			className="extra"
			onChange={onChange}
		/>,
	);
	const input = screen.getByRole("textbox", { name: "名称" }) as HTMLInputElement;
	fireEvent.change(input, { target: { value: "读书角" } });
	expect(node).toBe(input);
	expect(onChange).toHaveBeenCalledOnce();
	expect(input.maxLength).toBe(80);
	expect(input.className).toContain("extra");
	expect(input.getAttribute("aria-invalid")).toBe("true");
});

it("多行输入框是原生 textarea", () => {
	render(<WaterTextarea aria-label="简介" defaultValue="两行" />);
	expect(screen.getByRole("textbox", { name: "简介" }).tagName).toBe("TEXTAREA");
});
