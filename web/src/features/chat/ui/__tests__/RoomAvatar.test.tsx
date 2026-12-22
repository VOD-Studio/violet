import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatMember } from "../../model/types";
import { RoomAvatar } from "../RoomAvatar";

function makeMember(index: number, avatar = ""): ChatMember {
	return {
		user: {
			id: `u_${index}`,
			username: `user${index}`,
			display_name: `成员${index}`,
			avatar_url: avatar,
		},
		role: index === 1 ? "owner" : "member",
		joined_at: "2026-08-20T08:00:00Z",
		is_muted: false,
		online: true,
		can_speak: true,
	};
}

afterEach(cleanup);

describe("RoomAvatar", () => {
	it("无成员时回退为默认群组图标", () => {
		const { container } = render(<RoomAvatar members={[]} />);
		expect(container.querySelector("[data-room-avatar]")).toBeNull();
		expect(container.querySelector("svg")).toBeTruthy();
	});

	it("最多展示 4 位成员的圆角方形拼接头像，图片失败时回退彩色首字", () => {
		const members = Array.from({ length: 11 }, (_, i) =>
			makeMember(i + 1, i === 0 ? "https://example.com/a.png" : ""),
		);
		const { container } = render(<RoomAvatar members={members} size={48} />);
		const host = container.querySelector("[data-room-avatar]");
		expect(host).toBeTruthy();
		expect(host?.className).toContain("rounded-xl");
		expect(host?.children).toHaveLength(4);
		const img = container.querySelector("img");
		expect(img).toBeTruthy();
		expect(container.querySelectorAll("img").length).toBe(1);
		fireEvent.error(img as HTMLImageElement);
		expect(container.querySelectorAll("img").length).toBe(0);
	});

	it("3 位成员使用左大右二铺满布局，无空角", () => {
		const members = [makeMember(1), makeMember(2), makeMember(3)];
		const { container } = render(<RoomAvatar members={members} size={48} />);
		const host = container.querySelector("[data-room-avatar]");
		expect(host?.children).toHaveLength(3);
		expect(host?.children[0]?.className).toContain("row-span-2");
	});
});
