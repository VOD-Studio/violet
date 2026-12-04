import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RichTextEditor } from "../RichTextEditor";

const settleEditor = () =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(30);
	});

describe("RichTextEditor controlled value", () => {
	it("prop 驱动的 Markdown 载入与替换不会反向报告为用户修改", async () => {
		vi.useFakeTimers();
		try {
			const onChange = vi.fn();
			const { rerender } = render(
				<RichTextEditor
					value={"> 引用第一行  \n> 引用第二行\n\n## 人物锚点\n\n初始内容。"}
					onChange={onChange}
					contentType="markdown"
				/>,
			);
			await settleEditor();
			expect(onChange).not.toHaveBeenCalled();

			rerender(
				<RichTextEditor
					value="## 服务器新版本\n\n重新载入后的正文。"
					onChange={onChange}
					contentType="markdown"
				/>,
			);
			await settleEditor();
			expect(onChange).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("RichTextEditor 导入能力", () => {
	it.each(["boxed", "canvas"] as const)("%s 独立控制文件导入与链接导入", (appearance) => {
		const props = { appearance, toolbarVisible: true, value: "", onChange: vi.fn() };
		const { rerender } = render(
			<RichTextEditor {...props} disabledFeatures={["importFile"]} onImportUrl={vi.fn()} />,
		);
		expect(screen.queryByRole("button", { name: "从文件导入正文" })).toBeNull();
		expect(screen.getByRole("button", { name: "从链接导入正文" })).toBeTruthy();

		rerender(<RichTextEditor {...props} />);
		expect(screen.getByRole("button", { name: "从文件导入正文" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "从链接导入正文" })).toBeNull();
	});
});
