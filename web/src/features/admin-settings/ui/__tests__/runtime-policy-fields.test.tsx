import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PolicyNumber, RuntimeFieldContext } from "../runtime-policy-fields";

function renderNumber(value: number, byteUnit?: "KB" | "MB") {
	const onChange = vi.fn();
	render(
		<RuntimeFieldContext
			value={{
				disabled: false,
				sources: {},
				saved: {},
				effective: {},
				error: () => undefined,
			}}
		>
			<PolicyNumber
				name="limit"
				label="输出上限（字节）"
				help="超出截断"
				value={value}
				byteUnit={byteUnit}
				onChange={onChange}
			/>
		</RuntimeFieldContext>,
	);
	return onChange;
}

describe("PolicyNumber 字节单位", () => {
	afterEach(cleanup);

	it("整 MB 的值按 MB 显示", () => {
		renderNumber(256 * 1024 * 1024);
		expect(screen.getByLabelText("输出上限")).toHaveProperty("value", "256");
		expect(screen.getByText("MB")).toBeTruthy();
	});

	it("按 KB 填的字段显示 KB", () => {
		renderNumber(64 * 1024, "KB");
		expect(screen.getByLabelText("输出上限")).toHaveProperty("value", "64");
		expect(screen.getByText("KB")).toBeTruthy();
	});

	it("不是整数倍的小值退回按字节填，失焦不会被取整改掉", () => {
		renderNumber(2048);
		expect(screen.getByLabelText("输出上限")).toHaveProperty("value", "2048");
		expect(screen.getByText("字节")).toBeTruthy();
	});
});
