import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WaterField, WaterInput, WaterPassword, WaterTextarea } from "../water-input";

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

it("框里的按钮和输入框各自可用", () => {
	const onSend = vi.fn();
	render(
		<WaterInput
			aria-label="验证码"
			end={
				<button type="button" onClick={onSend}>
					发给我
				</button>
			}
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "发给我" }));
	expect(onSend).toHaveBeenCalledOnce();
	expect(screen.getByRole("textbox", { name: "验证码" })).toBeTruthy();
});

it("看一眼密码只换显示方式，写了的字还在", () => {
	render(<WaterPassword aria-label="密码" defaultValue="secret" />);
	const input = screen.getByLabelText("密码") as HTMLInputElement;
	const peek = screen.getByRole("button", { name: "看一眼密码" });
	expect(input.type).toBe("password");
	fireEvent.click(peek);
	expect([input.type, input.value]).toEqual(["text", "secret"]);
	expect(peek.getAttribute("aria-pressed")).toBe("true");
});

it("表单项给输入框接上名字和错误", () => {
	render(
		<WaterField label="站名" error="站名要写">
			<WaterInput controlSize="lg" />
		</WaterField>,
	);
	const input = screen.getByRole("textbox", { name: "站名" });
	expect(input.getAttribute("aria-invalid")).toBe("true");
	const described = document.getElementById(input.getAttribute("aria-describedby") ?? "");
	expect(described?.textContent).toBe("站名要写");
});
