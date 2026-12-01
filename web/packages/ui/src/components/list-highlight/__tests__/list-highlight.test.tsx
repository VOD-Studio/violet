import { render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListHighlight, ListHighlightItem } from "../list-highlight";

function KeyboardTarget({ selected }: { selected: boolean }) {
	return (
		<ListHighlight mode="active">
			<nav aria-label="目录">
				<ListHighlightItem active selected={selected}>
					<a href="#media" aria-current={selected ? "page" : undefined}>
						素材
					</a>
				</ListHighlightItem>
			</nav>
		</ListHighlight>
	);
}

describe("持久选中与临时滑块", () => {
	it("服务端首帧直接标记选中，不向原生链接推断选项角色或 aria-selected", () => {
		const html = renderToString(<KeyboardTarget selected />);
		expect(html).toContain('data-list-highlight-selected="true"');
		expect(html).toContain('aria-current="page"');
		expect(html).not.toContain("aria-selected");
		expect(html).not.toContain('role="option"');
	});

	it("焦点落点不变时，受控选中收起同一行的中性底色，撤销选中后仍回到该落点", async () => {
		const { rerender } = render(<KeyboardTarget selected={false} />);
		const list = screen.getByRole("navigation", { name: "目录" });
		expect(list.getAttribute("data-list-highlight-visible")).toBe("true");
		rerender(<KeyboardTarget selected />);
		await waitFor(() => expect(list.getAttribute("data-list-highlight-visible")).toBe("false"));
		rerender(<KeyboardTarget selected={false} />);
		await waitFor(() => expect(list.getAttribute("data-list-highlight-visible")).toBe("true"));
	});
});
