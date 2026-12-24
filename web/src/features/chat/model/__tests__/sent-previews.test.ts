import { createImageUploadTask } from "@shared/lib/image-upload-task";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	clearSentPreviews,
	holdSentPreviews,
	keepSentPreview,
	withSentPreviews,
} from "../sent-previews";
import type { ChatMessage } from "../types";

let revoked: string[] = [];
beforeEach(() => {
	let count = 0;
	revoked = [];
	vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++count}`);
	vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});
afterEach(() => {
	clearSentPreviews();
	vi.restoreAllMocks();
});

const send = (from: number, to: number) => {
	for (let i = from; i <= to; i++) {
		const file = new File(["x"], `${i}.png`, { type: "image/png" });
		const task = createImageUploadTask(file, () => new Promise(() => {}));
		const release = task.retain();
		keepSentPreview(`m${i}`, task);
		release();
	}
};
const message = (id: string) =>
	({ media: [{ id, url: `/${id}.png`, mime_type: "image/png", size: 1 }] }) as ChatMessage;

it("超出数量后先清掉没有人在看的，屏幕上的一直保留", () => {
	send(1, 40);
	const release = holdSentPreviews(message("m1"));
	send(41, 42);
	expect(revoked).toEqual(["blob:2", "blob:3"]);
	expect(withSentPreviews(message("m1")).media?.[0].thumbnail).toBe("blob:1");
	expect(withSentPreviews(message("m2")).media?.[0].thumbnail).toBeUndefined();

	release();
	send(43, 43);
	expect(revoked).toEqual(["blob:2", "blob:3", "blob:1"]);
});
