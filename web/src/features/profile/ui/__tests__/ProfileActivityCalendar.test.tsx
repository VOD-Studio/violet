import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProfileActivityCalendar } from "../ProfileActivityCalendar";

describe("逐日公开活动", () => {
	it("零活动日期可读，并支持按天与周移动焦点", () => {
		const days = Array.from({ length: 10 }, (_, index) => ({
			date: `2026-11-${String(index + 1).padStart(2, "0")}`,
			count: index === 9 ? 2 : 0,
		}));
		render(
			<ProfileActivityCalendar
				activity={{
					timezone: "UTC",
					start_date: "2026-11-01",
					end_date: "2026-11-10",
					total: 2,
					days,
				}}
			/>,
		);
		const last = screen.getByRole("button", { name: "11 月 10 日，2 次" });
		expect(screen.getByRole("status").textContent).toBe("1 天留下过东西，一共 2 次");
		act(() => last.focus());
		expect(screen.getByRole("status").textContent).toBe("11 月 10 日，2 次");
		fireEvent.keyDown(last, { key: "ArrowLeft" });
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "11 月 3 日，没有留下什么" }),
		);
		fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Home" });
		expect(document.activeElement).toBe(
			screen.getByRole("button", { name: "11 月 1 日，没有留下什么" }),
		);
	});
});
