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

	it("人再多也只叠前两位的圆头像，图片失败时回退彩色首字", () => {
		const members = Array.from({ length: 11 }, (_, i) =>
			makeMember(i + 1, i === 0 ? "https://example.com/a.png" : ""),
		);
		const { container } = render(<RoomAvatar members={members} size={48} />);
		expect(container.querySelector("[data-room-avatar]")?.children).toHaveLength(2);
		const img = container.querySelector("img");
		expect(img).toBeTruthy();
		fireEvent.error(img as HTMLImageElement);
		expect(container.querySelector("img")).toBeNull();
		expect(container.textContent).toBe("成成");
	});

	it("只有一位成员时占满整个头像", () => {
		const { container } = render(<RoomAvatar members={[makeMember(1)]} size={48} />);
		const [only] = container.querySelectorAll<HTMLElement>("[data-room-avatar] > span");
		expect(only.style.width).toBe("48px");
	});
});
