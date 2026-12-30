import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterButton } from "../water-button";

afterEach(cleanup);

it("默认不提交表单，等待时点击和提交都被忽略", () => {
	const onClick = vi.fn();
	const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
	const { rerender } = render(
		<form onSubmit={onSubmit}>
			<WaterButton onClick={onClick}>发送</WaterButton>
		</form>,
	);
	fireEvent.click(screen.getByRole("button"));
	expect(onClick).toHaveBeenCalledOnce();
	expect(onSubmit).not.toHaveBeenCalled();

	rerender(
		<form onSubmit={onSubmit}>
			<WaterButton type="submit" loading onClick={onClick}>
				发送
			</WaterButton>
		</form>,
	);
	const button = screen.getByRole("button", { name: "发送" });
	expect(button.getAttribute("aria-busy")).toBe("true");
	expect(button).toHaveProperty("disabled", false);
	fireEvent.click(button);
	expect(onClick).toHaveBeenCalledOnce();
	expect(onSubmit).not.toHaveBeenCalled();
});

it("asChild 保留链接本身和它的点击", () => {
	const onClick = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
	render(
		<WaterButton asChild variant="soft" onClick={onClick}>
			<a href="https://example.com/">下一步</a>
		</WaterButton>,
	);
	const link = screen.getByRole("link", { name: "下一步" });
	expect(link.className).toContain("v-water-button--soft");
	expect(link.hasAttribute("type")).toBe(false);
	fireEvent.click(link);
	expect(onClick).toHaveBeenCalledOnce();
});
