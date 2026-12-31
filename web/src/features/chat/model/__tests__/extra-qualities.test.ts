import { afterEach, expect, it, vi } from "vitest";
import { attachVideoQuality, dropVideoQuality } from "../../api/client";
import { compressExtra } from "../../lib/compress-video";
import { sendExtraQualities, stopExtraQualities } from "../extra-qualities";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@entities/media/lib/chunked-upload", () => ({ createChunkedUpload: () => upload }));
vi.mock("../../api/client", () => ({
	attachVideoQuality: vi.fn(async () => null),
	dropVideoQuality: vi.fn(async () => null),
}));
vi.mock("../../lib/compress-video", () => ({ compressExtra: vi.fn() }));

const message = { id: "m1", conversation_id: "c1" };
const file = new File(["video"], "a.mp4", { type: "video/mp4" });
const settled = vi.fn(async () => {});
afterEach(() => vi.clearAllMocks());

it("一档一档压好传完就挂到消息上", async () => {
	vi.mocked(compressExtra).mockImplementation(async (_, quality) => new File([quality], "s.mp4"));
	upload.mockResolvedValueOnce({ file_id: "f7" }).mockResolvedValueOnce({ file_id: "f4" });
	await sendExtraQualities(message, file, ["720p", "480p"], settled);
	expect(vi.mocked(attachVideoQuality).mock.calls).toEqual([
		["c1", "m1", "720p", "f7"],
		["c1", "m1", "480p", "f4"],
	]);
	expect(dropVideoQuality).not.toHaveBeenCalled();
	expect(settled).toHaveBeenCalledTimes(4);
});

it("压不了时放弃剩下的，不让人一直等", async () => {
	vi.mocked(compressExtra).mockRejectedValue(new Error("no"));
	await sendExtraQualities(message, file, ["720p", "480p"], settled);
	expect(vi.mocked(dropVideoQuality).mock.calls.map((call) => call[2])).toEqual(["720p", "480p"]);
	expect(upload).not.toHaveBeenCalled();
});

it("退出登录后停下，不再用新账号的身份请求", async () => {
	vi.mocked(compressExtra).mockImplementation(async (_file, _quality, signal) => {
		stopExtraQualities();
		signal.throwIfAborted();
		return file;
	});
	await sendExtraQualities(message, file, ["480p"], settled);
	expect(attachVideoQuality).not.toHaveBeenCalled();
	expect(dropVideoQuality).not.toHaveBeenCalled();
});
