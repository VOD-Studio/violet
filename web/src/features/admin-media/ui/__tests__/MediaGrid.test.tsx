import type { MediaFile } from "@entities/media/model/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaGrid } from "../MediaGrid";

const file = (over: Partial<MediaFile>): MediaFile => ({
	id: "f1",
	owner_id: "u",
	purpose: "material",
	original_name: "dukuroad.webp",
	url: "/uploads/material/dukuroad.webp",
	size: 2048,
	mime_type: "image/webp",
	width: 1920,
	height: 1080,
	thumbnail: "",
	status: "ready",
	created_at: "2026-12-19T00:00:00Z",
	...over,
});

afterEach(cleanup);

describe("MediaGrid", () => {
	it("卡片下方显示体积与可取到的尺寸，音频与文件只显示体积", () => {
		render(
			<MediaGrid
				files={[
					file({}),
					file({
						id: "a",
						original_name: "wind.mp3",
						mime_type: "audio/mpeg",
						width: undefined,
						height: undefined,
					}),
				]}
			/>,
		);
		expect(screen.getByText(/1920×1080/)).toBeTruthy();
		expect(screen.getAllByText(/×/)).toHaveLength(1);
	});

	it("可勾选素材用于批量处理，选中后其他卡片也露出勾选框", () => {
		const onToggle = vi.fn();
		const files = [file({}), file({ id: "f2", original_name: "lake.webp" })];
		const { rerender } = render(
			<MediaGrid files={files} selectedIds={new Set()} onToggleSelect={onToggle} />,
		);
		fireEvent.click(screen.getByRole("checkbox", { name: "选择 dukuroad.webp" }));
		expect(onToggle).toHaveBeenCalledWith(files[0]);

		rerender(
			<MediaGrid files={files} selectedIds={new Set(["f1"])} onToggleSelect={onToggle} />,
		);
		expect(
			(screen.getByRole("checkbox", { name: "选择 dukuroad.webp" }) as HTMLInputElement)
				.checked,
		).toBe(true);
		const other = screen.getByRole("checkbox", { name: "选择 lake.webp" }).closest("label");
		expect(other?.className).toContain("opacity-100");
	});

	it("没有批量权限时不显示勾选框", () => {
		render(<MediaGrid files={[file({})]} />);
		expect(screen.queryByRole("checkbox")).toBeNull();
	});
});
