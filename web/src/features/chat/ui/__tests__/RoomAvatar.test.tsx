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

	it("按成员头像拼接最多 9 格，图片失败时回退首字", () => {
		const members = Array.from({ length: 11 }, (_, i) =>
			makeMember(i + 1, i === 0 ? "https://example.com/a.png" : ""),
		);
		const { container } = render(<RoomAvatar members={members} size={48} />);
		const host = container.querySelector("[data-room-avatar]");
		expect(host).toBeTruthy();
		const img = container.querySelector("img");
		expect(img).toBeTruthy();
		// 最多显示 9 位成员（1 张图片 + 8 个首字占位）
		expect(container.querySelectorAll("img").length).toBe(1);
		fireEvent.error(img as HTMLImageElement);
		expect(container.querySelectorAll("img").length).toBe(0);
	});
});
