import type { RoomMemory } from "./api.ts";

/** 记忆里的一个人或一样东西。坐标是中心点，单位是像素 */
export interface Node {
	id: string;
	label: string;
	person: boolean;
	/** 相关的记忆编号 */
	memories: string[];
	x: number;
	y: number;
}
export interface Graph {
	nodes: Node[];
	links: [Node, Node][];
	height: number;
}

/** 太多会挤成一团，只画联系最多的 */
const MAX = 22;
const GAP = 8;
/** 布局按这个宽度计算，实际更宽时只会更疏 */
export const WIDTH = 320;

const measure = (text: string) => [...text].reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 14 : 8), 0);
export const size = (node: Pick<Node, "label" | "person">) => {
	const width = Math.min(measure(node.label), 98);
	return node.person ? { w: Math.max(48, width + 4), h: 66 } : { w: width + 24, h: 34 };
};

/** 把一个聊天室的记忆画成关系图：人连着和他有关的东西，提到同一样东西的记忆由此相连。同样的记忆总是画成同样的图 */
export function draw(memories: RoomMemory[]): Graph {
	const nodes = new Map<string, Node>();
	const people = new Map(memories.filter((m) => m.person).map((m) => [m.person_name, m.person]));
	const pairs = new Map<string, [string, string]>();
	const touch = (id: string, label: string, person: boolean, memory: string) => {
		const node = nodes.get(id) ?? { id, label, person, memories: [], x: 0, y: 0 };
		if (!node.memories.includes(memory)) node.memories.push(memory);
		nodes.set(id, node);
		return id;
	};
	for (const m of memories) {
		const things = m.things.map((name) => {
			const person = people.get(name);
			return touch(person ? `p:${person}` : `t:${name}`, name, Boolean(person), m.id);
		});
		const all = [...new Set(m.person ? [touch(`p:${m.person}`, m.person_name, true, m.id), ...things] : things)];
		// 有主人公时都连到他身上，否则依次相连
		for (let i = 1; i < all.length; i++) {
			const pair = [all[m.person ? 0 : i - 1], all[i]] as [string, string];
			pairs.set([...pair].sort().join("\n"), pair);
		}
	}
	const degree = (id: string) => [...pairs.values()].filter((pair) => pair.includes(id)).length;
	const kept = [...nodes.values()]
		.sort((a, b) => degree(b.id) - degree(a.id) || b.memories.length - a.memories.length)
		.slice(0, MAX);
	const index = new Map(kept.map((node) => [node.id, node]));
	const links = [...pairs.values()].flatMap(([a, b]) => {
		const from = index.get(a);
		const to = index.get(b);
		return from && to ? [[from, to] as [Node, Node]] : [];
	});
	const area = kept.reduce((sum, node) => sum + (size(node).w + GAP) * (size(node).h + GAP), 0);
	const height = Math.round(Math.max(160, (area * 2.3) / WIDTH));
	settle(kept, links, height);
	return { nodes: kept, links, height: spread(kept) };
}

function settle(nodes: Node[], links: [Node, Node][], height: number) {
	nodes.forEach((node, i) => {
		// 黄金角螺旋，起点均匀又不重合
		const angle = i * 2.399963;
		const radius = 16 * Math.sqrt(i);
		node.x = WIDTH / 2 + Math.cos(angle) * radius;
		node.y = height / 2 + Math.sin(angle) * radius;
	});
	const pairs = nodes.flatMap((a, i) => nodes.slice(i + 1).map((b) => [a, b] as const));
	const boxes = new Map(nodes.map((node) => [node, size(node)]));
	for (let step = 0; step < 400; step++) {
		const heat = Math.max(0, 1 - step / 280);
		for (const [a, b] of pairs) {
			const dx = b.x - a.x || 0.1;
			const dy = b.y - a.y || 0.1;
			const distance = Math.hypot(dx, dy);
			const push = (heat * 3200) / (distance * distance);
			move(a, b, (dx / distance) * push, (dy / distance) * push);
		}
		for (const [a, b] of links) {
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const distance = Math.hypot(dx, dy) || 1;
			const pull = (-heat * (distance - 80) * 0.06) / distance;
			move(a, b, dx * pull, dy * pull);
		}
		for (const [a, b] of pairs) apart(a, b, boxes);
		for (const node of nodes) {
			const { w, h } = boxes.get(node) as { w: number; h: number };
			node.x += (WIDTH / 2 - node.x) * 0.01 * heat;
			node.y += (height / 2 - node.y) * 0.01 * heat;
			node.x = Math.min(WIDTH - w / 2, Math.max(w / 2, node.x));
			node.y = Math.min(height - h / 2, Math.max(h / 2, node.y));
		}
	}
}

/** 从上到下逐个检查，仍然重叠的往下挪。返回占用的高度 */
function spread(nodes: Node[]) {
	const placed: Node[] = [];
	for (const node of [...nodes].sort((a, b) => a.y - b.y)) {
		const { w, h } = size(node);
		node.y = Math.max(node.y, h / 2);
		for (const other of placed.toSorted((a, b) => a.y - b.y)) {
			const box = size(other);
			if (Math.abs(other.x - node.x) < (box.w + w) / 2 && Math.abs(other.y - node.y) < (box.h + h) / 2)
				node.y = other.y + (box.h + h) / 2 + GAP / 2;
		}
		placed.push(node);
	}
	return Math.max(0, ...nodes.map((node) => node.y + size(node).h / 2));
}

const move = (a: Node, b: Node, x: number, y: number) => {
	a.x -= x;
	a.y -= y;
	b.x += x;
	b.y += y;
};

/** 重叠时沿重叠较少的方向推开 */
function apart(a: Node, b: Node, boxes: Map<Node, { w: number; h: number }>) {
	const p = boxes.get(a) as { w: number; h: number };
	const q = boxes.get(b) as { w: number; h: number };
	const x = (p.w + q.w) / 2 + GAP - Math.abs(b.x - a.x);
	const y = (p.h + q.h) / 2 + GAP - Math.abs(b.y - a.y);
	if (x <= 0 || y <= 0) return;
	if (x < y) move(a, b, (Math.sign(b.x - a.x) || 1) * (x / 2), 0);
	else move(a, b, 0, (Math.sign(b.y - a.y) || 1) * (y / 2));
}
