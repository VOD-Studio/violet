import { describe, expect, it } from "vitest";
import { buildGrantRows, columnOf, countGrantChanges } from "../grant-columns";

describe("授权表的列", () => {
	it("按动作归列，未列出的动作归到其他", () => {
		expect(columnOf("post:view")).toBe("view");
		expect(columnOf("media:upload")).toBe("create");
		expect(columnOf("post:update")).toBe("update");
		expect(columnOf("comment:delete")).toBe("delete");
		expect(columnOf("comment:approve")).toBe("publish");
		expect(columnOf("gallery:moderate")).toBe("publish");
		expect(columnOf("user:ban")).toBe("other");
		expect(columnOf("note:manage")).toBe("other");
	});

	it("一行一个对象，跳过没有动作的菜单", () => {
		const rows = buildGrantRows([
			{
				id: 1,
				code: "post",
				name: "文章",
				children: [
					{ id: 2, code: "post:view", name: "查看" },
					{ id: 3, code: "post:publish", name: "发布" },
				],
			},
			{ id: 4, code: "empty", name: "空", children: [] },
		]);
		expect(rows).toHaveLength(1);
		expect(rows[0].cells.view.map((a) => a.code)).toEqual(["post:view"]);
		expect(rows[0].cells.publish.map((a) => a.code)).toEqual(["post:publish"]);
		expect(rows[0].codes).toEqual(["post:view", "post:publish"]);
	});

	it("改动数同时数加上和去掉的", () => {
		expect(countGrantChanges(["a", "b"], ["b", "c"])).toBe(2);
		expect(countGrantChanges(["a"], ["a"])).toBe(0);
	});
});
