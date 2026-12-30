import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterRow } from "../water-row";

afterEach(cleanup);

it("整行是一个按钮，标出当前项，没有第二行时不留空行", () => {
	const onClick = vi.fn();
	const { rerender } = render(
		<WaterRow
			title="深夜书房"
			meta="12:30"
			detail="晚安"
			aria-current="true"
			onClick={onClick}
		/>,
	);
	const row = screen.getByRole("button", { name: /深夜书房/ });
	expect(row.getAttribute("aria-current")).toBe("true");
	fireEvent.click(screen.getByText("晚安"));
	expect(onClick).toHaveBeenCalledOnce();
	rerender(<WaterRow title="深夜书房" />);
	expect(row.querySelectorAll(".v-water-row__line")).toHaveLength(1);
});
