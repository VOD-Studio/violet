import { setTimeout as delay } from "node:timers/promises";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { getAdminSections } from "../../model/navigation";
import { AdminRailFlyout, type RailFlyoutState } from "../AdminRailFlyout";

function Rail() {
	const [flyout, setFlyout] = useState<RailFlyoutState | null>(null);
	return (
		<AdminRailFlyout
			sections={getAdminSections(["*"])}
			desktop
			currentSection="management"
			flyout={flyout}
			setFlyout={setFlyout}
			renderTrigger={(section) => <button type="button">{section.label}</button>}
			renderPanel={(section) => <a href="/admin">{section.label}入口</a>}
		/>
	);
}

// 覆盖进入延迟与离开宽限期，不能仅在 pointerleave 的那一帧断言仍展示。
const settleHover = () => act(() => delay(200));

describe("后台收起轨的分区浮卡", () => {
	it("能从按钮移入预览；首次点击钉住，不被旁边的悬停抢走，再次点击关闭", async () => {
		render(<Rail />);
		const content = screen.getByRole("button", { name: "内容" });
		const interaction = screen.getByRole("button", { name: "互动" });
		fireEvent.pointerEnter(content, { pointerType: "mouse" });
		const card = await screen.findByRole("dialog", { name: "内容分区" });
		fireEvent.pointerLeave(content);
		fireEvent.pointerEnter(card);
		await settleHover();
		expect(screen.getByRole("dialog")).toBe(card);

		fireEvent.click(content);
		fireEvent.pointerLeave(card);
		fireEvent.pointerEnter(interaction, { pointerType: "mouse" });
		await settleHover();
		expect(screen.getByRole("dialog")).toBe(card);
		fireEvent.click(content);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it("切换预览沿用同一个对话框，更新内容和 Tab 的起点", async () => {
		render(<Rail />);
		const interaction = screen.getByRole("button", { name: "互动" });
		const management = screen.getByRole("button", { name: "管理" });
		fireEvent.pointerEnter(interaction, { pointerType: "mouse" });
		const card = await screen.findByRole("dialog", { name: "互动分区" });
		fireEvent.pointerLeave(interaction);
		fireEvent.pointerEnter(management, { pointerType: "mouse" });
		expect(await screen.findByRole("dialog", { name: "管理分区" })).toBe(card);
		expect(within(card).getByRole("link").textContent).toBe("管理入口");
		expect(management.parentElement?.contains(card)).toBe(true);
		expect(interaction.getAttribute("aria-expanded")).toBe("false");
		expect(management.getAttribute("aria-expanded")).toBe("true");
	});

	it("浮卡最后一个链接不取消 Tab 的原生动作；Esc 退出并回焦", async () => {
		render(<Rail />);
		const trigger = screen.getByRole("button", { name: "内容" });
		act(() => trigger.focus());
		fireEvent.click(trigger);
		const dialog = await screen.findByRole("dialog", { name: "内容分区" });
		const link = within(dialog).getByRole("link", { name: "内容入口" });
		act(() => link.focus());
		expect(fireEvent.keyDown(link, { key: "Tab" })).toBe(true);
		fireEvent.keyDown(link, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(document.activeElement).toBe(trigger);
	});
});
