import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterSwitch } from "../water-switch";

afterEach(cleanup);

it("由标签命名，点标签也能切换，禁用时不变", () => {
	const onCheckedChange = vi.fn();
	const { rerender } = render(
		<label htmlFor="notify">
			消息通知
			<WaterSwitch id="notify" checked={false} onCheckedChange={onCheckedChange} />
		</label>,
	);
	const control = screen.getByRole("switch", { name: "消息通知" });
	expect(control.getAttribute("aria-checked")).toBe("false");
	fireEvent.click(control);
	expect(onCheckedChange).toHaveBeenCalledWith(true);
	rerender(
		<WaterSwitch aria-label="消息通知" checked disabled onCheckedChange={onCheckedChange} />,
	);
	fireEvent.click(screen.getByRole("switch"));
	expect(onCheckedChange).toHaveBeenCalledOnce();
});
