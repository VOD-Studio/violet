import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterOption } from "../water-option";

afterEach(cleanup);

it("是普通按钮，不会顺带提交表单，禁用时点不动", () => {
	const onClick = vi.fn();
	const onSubmit = vi.fn();
	const view = (disabled: boolean) => (
		<form onSubmit={onSubmit}>
			<WaterOption emphasis disabled={disabled} onClick={onClick}>
				同意
			</WaterOption>
		</form>
	);
	const { rerender } = render(view(false));
	const button = screen.getByRole("button", { name: "同意" });
	expect(button.hasAttribute("data-emphasis")).toBe(true);
	fireEvent.click(button);
	expect(onClick).toHaveBeenCalledOnce();
	expect(onSubmit).not.toHaveBeenCalled();
	rerender(view(true));
	fireEvent.click(button);
	expect(onClick).toHaveBeenCalledOnce();
});
