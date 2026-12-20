import { apiGetPaged } from "@shared/api/request";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchMediaCatalog } from "../queries";

vi.mock("@shared/api/request", () => ({
	apiGetPaged: vi.fn(),
}));

describe("fetchMediaCatalog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(apiGetPaged).mockResolvedValue({ data: [], pagination: { limit: 50, total: 0 } });
	});

	it("全站目录把只看未引用带到请求参数", async () => {
		await fetchMediaCatalog({ page: 1, type: "image", unreferenced: true });

		expect(apiGetPaged).toHaveBeenCalledWith("/admin/media", {
			params: expect.objectContaining({ page: 1, type: "image", unreferenced: true }),
		});
	});

	it("未开启筛选或只查自己的素材时不带该参数", async () => {
		await fetchMediaCatalog({ page: 1, unreferenced: false });
		await fetchMediaCatalog({ page: 1, unreferenced: true }, "owned");

		for (const [, options] of vi.mocked(apiGetPaged).mock.calls) {
			expect(
				(options as { params: Record<string, unknown> }).params.unreferenced,
			).toBeUndefined();
		}
	});
});
