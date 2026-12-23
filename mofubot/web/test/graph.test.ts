import assert from "node:assert/strict";
import { test } from "node:test";
import type { RoomMemory } from "../src/admin/api.ts";
import { draw, size, WIDTH } from "../src/admin/graph.ts";

const memory = (id: string, person: string, things: string[]): RoomMemory => ({
	id,
	room_id: "r",
	room_name: "",
	person: person && `id-${person}`,
	person_name: person,
	content: "",
	things,
	importance: 3,
	updated_at: "",
});

test("人和东西按记忆相连，名字相同的人只画一个", () => {
	const { nodes, links } = draw([
		memory("1", "小明", ["团子"]),
		memory("2", "小红", ["团子", "小明"]),
		memory("3", "", ["露营", "周末"]),
	]);
	assert.deepEqual(nodes.map((n) => n.label).sort(), ["周末", "团子", "小明", "小红", "露营"].sort());
	assert.deepEqual(nodes.find((n) => n.label === "小明")?.memories, ["1", "2"]);
	assert.equal(links.length, 4);
});

test("再多的记忆也不会重叠或画到外面", () => {
	const many = Array.from({ length: 60 }, (_, i) => memory(String(i), `成员${i % 9}`, [`很长的活动名称${i % 7}`, `事${i % 13}`]));
	const { nodes, height } = draw(many);
	assert.ok(nodes.length <= 22);
	for (const [i, a] of nodes.entries()) {
		const p = size(a);
		assert.ok(a.x - p.w / 2 >= -1 && a.x + p.w / 2 <= WIDTH + 1 && a.y - p.h / 2 >= -1 && a.y + p.h / 2 <= height + 1);
		for (const b of nodes.slice(i + 1)) {
			const q = size(b);
			const overlap = Math.min((p.w + q.w) / 2 - Math.abs(a.x - b.x), (p.h + q.h) / 2 - Math.abs(a.y - b.y));
			assert.ok(overlap < 4, `${a.label} 和 ${b.label} 重叠 ${overlap}`);
		}
	}
	assert.deepEqual(draw(many), draw(many));
});
