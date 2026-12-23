import assert from "node:assert/strict";
import { test } from "node:test";
import type { Persona } from "../src/admin/api.ts";
import { cardFromPng, personaFromCard } from "../src/admin/card.ts";

const base: Persona = { id: "default", name: "Mofu", identity: "i", style: "s", greeting: "g", sticker_chance: 0.3 };
const card = { spec: "chara_card_v2", data: { name: "小鲸", description: "{{char}}喜欢{{user}}", first_mes: "你好，{{user}}" } };

function chunk(type: string, data: Buffer) {
	const size = Buffer.alloc(4);
	size.writeUInt32BE(data.length);
	return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]);
}

test("从 PNG 里读出角色卡", () => {
	const text = Buffer.from(`chara\0${Buffer.from(JSON.stringify(card)).toString("base64")}`);
	const png = Buffer.concat([
		Buffer.alloc(8),
		chunk("IHDR", Buffer.alloc(13)),
		chunk("tEXt", text),
		chunk("IEND", Buffer.alloc(0)),
	]);
	const persona = personaFromCard(cardFromPng(png) ?? "", base);
	assert.equal(persona.id, "");
	assert.equal(persona.name, "小鲸");
	assert.equal(persona.identity, "小鲸喜欢对方");
	assert.equal(persona.greeting, "你好，对方");
	assert.equal(persona.sticker_chance, 0.3);
});

test("导出的人设可以原样导入", () => {
	const saved = {
		...base,
		id: "abc",
		name: "小鲸",
		states: ["困"],
		voice: "软软的",
		voice_hints: [{ kind: "breeze", voice: "voc_a" }],
	};
	// 音色编号对应的是另一台服务上的模型
	const card = JSON.stringify({ ...saved, voice_ids: { m1: "voc_b" } });
	assert.deepEqual(personaFromCard(card, base), { ...saved, id: "", voice_ids: undefined });
});

test("普通图片和不完整的卡会被拒绝", () => {
	assert.equal(cardFromPng(Buffer.concat([Buffer.alloc(8), chunk("IEND", Buffer.alloc(0))])), undefined);
	for (const json of ["", "[]", "null", '{"name":"只有名字"}']) assert.throws(() => personaFromCard(json, base), /角色卡/);
});
