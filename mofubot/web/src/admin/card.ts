import type { Persona } from "./api.ts";

/** 读取 PNG 里以 tEXt 块保存的角色卡，新版放在 ccv3，旧版放在 chara */
export function cardFromPng(bytes: Uint8Array): string | undefined {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const latin = new TextDecoder("latin1");
	const found: Record<string, string> = {};
	for (let at = 8; at + 12 <= bytes.length; ) {
		const size = view.getUint32(at);
		const type = latin.decode(bytes.subarray(at + 4, at + 8));
		const data = bytes.subarray(at + 8, at + 8 + size);
		const split = data.indexOf(0);
		if (type === "tEXt" && split > 0) found[latin.decode(data.subarray(0, split))] = latin.decode(data.subarray(split + 1));
		if (type === "IEND") break;
		at += size + 12;
	}
	const encoded = found.ccv3 ?? found.chara;
	if (!encoded) return undefined;
	return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
}

const clip = (text: string, limit: number) => [...text].slice(0, limit).join("");

/** 把角色卡换成人设，没有对应内容的字段使用 base 的值。支持 SillyTavern 的格式和这里导出的人设 */
export function personaFromCard(json: string, base: Persona): Persona {
	let card: Record<string, unknown>;
	try {
		const parsed = JSON.parse(json);
		card = parsed?.data ?? parsed ?? {};
	} catch {
		throw new Error("文件里没有可以识别的角色卡");
	}
	if (typeof card.identity === "string") return { ...base, ...card, id: "", voice_ids: undefined };
	const name = typeof card.name === "string" ? card.name.trim() : "";
	const text = (key: string) =>
		(typeof card[key] === "string" ? (card[key] as string) : "")
			.replace(/\{\{char\}\}|<BOT>/gi, name)
			.replace(/\{\{user\}\}|<USER>/gi, "对方")
			.trim();
	const identity = [text("description"), text("personality"), text("scenario")].filter(Boolean).join("\n\n");
	if (!name || !identity) throw new Error("文件里没有可以识别的角色卡");
	const examples = text("mes_example")
		.replace(/<START>/gi, "")
		.trim();
	return {
		...base,
		id: "",
		name: clip(name, 40),
		aliases: [],
		avatar: "",
		identity: clip(identity, 8000),
		style: examples ? clip(`参考这些对话里的语气：\n${examples}`, 4000) : "",
		states: [],
		group: "",
		private: "",
		boundaries: "",
		greeting: text("first_mes"),
	};
}
