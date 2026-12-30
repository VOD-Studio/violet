import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, expect, it } from "vitest";
import { WaterButton } from "../../water-button";
import { WaterDialog } from "../water-dialog";

afterEach(cleanup);

function Example({ children, footer }: { children?: ReactNode; footer?: ReactNode }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<WaterButton onClick={() => setOpen(true)}>打开</WaterButton>
			<WaterDialog open={open} onOpenChange={setOpen} title="退出房间" footer={footer}>
				{children}
			</WaterDialog>
		</>
	);
}

const openDialog = async () => {
	const trigger = screen.getByRole("button", { name: "打开" });
	act(() => trigger.focus());
	fireEvent.click(trigger);
	return { trigger, dialog: await screen.findByRole("dialog", { name: "退出房间" }) };
};

it("没有字段时焦点落在主按钮，Esc 关闭后回到打开它的按钮", async () => {
	render(<Example footer={<WaterButton>退出</WaterButton>} />);
	const { trigger, dialog } = await openDialog();
	expect(document.activeElement).toBe(screen.getByRole("button", { name: "退出" }));
	fireEvent.keyDown(dialog, { key: "Escape" });
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	await waitFor(() => expect(document.activeElement).toBe(trigger));
});

it("有字段时焦点留在弹窗上，关闭按钮可以关", async () => {
	render(
		<Example>
			<input aria-label="名称" />
		</Example>,
	);
	const { dialog } = await openDialog();
	expect(document.activeElement).toBe(dialog);
	fireEvent.click(screen.getByRole("button", { name: "关闭" }));
	await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
