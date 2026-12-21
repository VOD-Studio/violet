import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDrawSettings } from "../../model/storage";
import { AdminDrawPage } from "../AdminDrawPage";

vi.mock("@entities/media/hooks/use-chunked-upload", () => ({
	useChunkedUpload: () => ({ uploadFile: vi.fn() }),
}));
vi.mock("@entities/media/ui/MediaPicker", () => ({
	MediaPicker: ({
		open,
		title,
		onConfirm,
	}: {
		open: boolean;
		title?: string;
		onConfirm: (files: { url: string; mime_type: string }[]) => void;
	}) =>
		open ? (
			<button
				type="button"
				onClick={() =>
					onConfirm([
						{ url: "/m/a.avi", mime_type: "video/x-msvideo" },
						{ url: "/m/b.mp4", mime_type: "video/mp4" },
						{ url: "/m/c.webp", mime_type: "image/webp" },
						{ url: "/m/d.mp3", mime_type: "audio/mpeg" },
					])
				}
			>
				确认选择：{title}
			</button>
		) : null,
}));

describe("AdminDrawPage", () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	afterEach(() => {
		cleanup();
	});

	it("按玩法、名单、外观、卡面与素材、必中规则排列，右侧有打开与分享", () => {
		render(<AdminDrawPage />);

		const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
		expect(headings).toEqual(["玩法", "参与名单", "外观", "卡面与素材", "必中规则"]);
		const aside = screen.getByRole("complementary", { name: "抽签页预览与分享" });
		expect(within(aside).getByRole("link", { name: "打开抽签页" })).toBeTruthy();
		expect(within(aside).getByRole("button", { name: "复制分享短链" })).toBeTruthy();
	});

	it("选玩法卡片会保存，翻牌模式在名单下显示签文并带焦点签", () => {
		render(<AdminDrawPage />);

		const modes = screen.getByRole("group", { name: "抽签模式" });
		fireEvent.click(within(modes).getByRole("radio", { name: /翻牌抽签/ }));

		expect(loadDrawSettings().mode).toBe("flip");
		expect(screen.getByRole("heading", { name: "参与名单与签文" })).toBeTruthy();
		expect(screen.getByRole("textbox", { name: "签文 1" })).toBeTruthy();
		expect(screen.getByText("焦点签")).toBeTruthy();
		expect(screen.queryByRole("switch", { name: "允许重复中奖" })).toBeNull();
	});

	it("切到极简风格时收起卡面与素材，也不显示专属卡面入口", () => {
		render(<AdminDrawPage />);
		expect(screen.getAllByRole("button", { name: /给.*选专属卡面/ }).length).toBeGreaterThan(0);

		fireEvent.click(screen.getByRole("radio", { name: /极简/ }));

		expect(loadDrawSettings().style).toBe("minimal");
		expect(screen.queryByRole("heading", { name: "卡面与素材" })).toBeNull();
		expect(screen.queryByText("拆卡包怎么抽")).toBeNull();
		expect(screen.queryByRole("button", { name: /选专属卡面/ })).toBeNull();
	});

	it("快捷人数调整名单条数", () => {
		render(<AdminDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "4 人" }));

		expect(loadDrawSettings().participants).toHaveLength(4);
		expect(screen.getAllByRole("textbox", { name: /^成员 / })).toHaveLength(4);
		expect(screen.getByRole("spinbutton", { name: "参与人数" })).toHaveProperty("value", "4");
	});

	it("开启必中规则后按玩法显示字段，指定轮次时出现轮次步进器", () => {
		render(<AdminDrawPage />);
		expect(screen.queryByText("必中的人")).toBeNull();

		fireEvent.click(screen.getByRole("switch", { name: "启用必中规则" }));
		expect(loadDrawSettings().rig.enabled).toBe(true);
		expect(screen.getByText("必中的人")).toBeTruthy();

		fireEvent.click(screen.getByRole("radio", { name: "指定轮次" }));
		const round = screen.getByRole("spinbutton", { name: "第几轮" });
		fireEvent.change(round, { target: { value: "2" } });
		fireEvent.blur(round);
		expect(loadDrawSettings().rig.singleTriggerRound).toBe(2);

		fireEvent.click(
			within(screen.getByRole("group", { name: "抽签模式" })).getByRole("radio", {
				name: /互抽配对/,
			}),
		);
		expect(screen.getByText("谁来抽")).toBeTruthy();
		expect(screen.getByText("必抽到谁")).toBeTruthy();
	});

	it("从素材库选卡面时只收图片和抽签页能播放的视频", () => {
		render(<AdminDrawPage />);

		fireEvent.click(screen.getByRole("button", { name: "从素材库多选" }));
		fireEvent.click(screen.getByRole("button", { name: /确认选择/ }));

		expect(loadDrawSettings().customArtworks).toEqual(["/m/b.mp4", "/m/c.webp"]);
	});

	it("清空人数再失焦时恢复原来的人数", () => {
		render(<AdminDrawPage />);
		const count = screen.getByRole("spinbutton", { name: "参与人数" });
		const before = (count as HTMLInputElement).value;
		fireEvent.change(count, { target: { value: "" } });
		fireEvent.blur(count);
		expect(
			(screen.getByRole("spinbutton", { name: "参与人数" }) as HTMLInputElement).value,
		).toBe(before);
		expect(String(loadDrawSettings().participants.length)).toBe(before);
	});
});
