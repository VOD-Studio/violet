import { type FormEvent, useMemo, useState } from "react";
import { date } from "../shared/format.ts";
import { api, type ChatSettings, type Learned, type Revision, type RoomMemory, type Settings } from "./api.ts";
import { draw, type Graph, type Node, size, WIDTH } from "./graph.ts";
import { Die, Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns, Scroll } from "./scroll.tsx";
import {
	Area,
	Button,
	Card,
	Check,
	Choice,
	Dialog,
	Empty,
	Field,
	Hint,
	Percent,
	report,
	SaveBar,
	Seg,
	Strip,
	Text,
	toneAt,
	useAction,
} from "./ui.tsx";

export function MemoryView({ base }: { base: string }) {
	const settings = useData<Settings>(`${base}/settings`);
	const [draft, setDraft] = useState<Partial<ChatSettings>>({});
	const value = { ...settings.chat, ...draft };
	const patch = (v: Partial<ChatSettings>) => setDraft((current) => ({ ...current, ...v }));
	return (
		<Columns at="xl" className="lg:max-xl:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_19rem]">
			<Column>
				<Memories base={base} />
			</Column>
			<Column>
				<Expressions base={base} />
			</Column>
			<Column className="gap-7 lg:max-xl:col-span-2 lg:max-xl:grid lg:max-xl:grid-cols-2">
				<div className="flex flex-col gap-7">
					<Words
						title="不说也不接的词"
						hint="带有这些词的消息不处理，回复里有就不发。"
						placeholder="加一个词，回车"
						words={value.blocked_words ?? []}
						onChange={(blocked_words) => patch({ blocked_words })}
					/>
					<Words
						title="不向这些人学"
						placeholder="用户名称或 ID，回车"
						words={value.learn_exclude ?? []}
						onChange={(learn_exclude) => patch({ learn_exclude })}
					/>
				</div>
				<Card title="说话的习惯">
					<div>
						<Check label="长话分成几条说" value={value.split} onChange={(split) => patch({ split })} />
						<Check label="像打字一样停顿" value={value.typing} onChange={(typing) => patch({ typing })} />
						<Check label="各个群共用说法" value={value.share_learned} onChange={(share_learned) => patch({ share_learned })} />
					</div>
					<Percent label="主动聊天" value={value.frequency} onChange={(frequency) => patch({ frequency })} />
					<Percent label="打错字" step={0.01} value={value.typo_chance} onChange={(typo_chance) => patch({ typo_chance })} />
					<Field label="用学到的说法">
						<Choice
							value={value.learned}
							onChange={(learned) => patch({ learned: learned as ChatSettings["learned"] })}
							options={[
								{ value: "approved", label: "只用看过的" },
								{ value: "all", label: "没看过的也先用" },
								{ value: "off", label: "不用" },
							]}
						/>
					</Field>
					<Hint>主动聊天是群里有新消息时看一眼的概率，看过之后由它自己决定说不说。单个群里可以另外调。</Hint>
				</Card>
				<SaveBar
					dirty={Object.keys(draft).length > 0}
					onSave={async () => {
						// 其他标签页可能改过别的设置，保存前重新读取
						const now = await api<Settings>("GET", `${base}/settings`);
						await change("PUT", `${base}/settings`, { ...now, chat: { ...now.chat, ...draft } });
						setDraft({});
					}}
				/>
			</Column>
		</Columns>
	);
}

/** 一组词，回车添加，点一下去掉 */
function Words({
	title,
	hint,
	placeholder,
	words,
	onChange,
}: {
	title: string;
	hint?: string;
	placeholder: string;
	words: string[];
	onChange: (words: string[]) => void;
}) {
	const [text, setText] = useState("");
	const add = (e: FormEvent) => {
		e.preventDefault();
		const word = text.trim();
		if (word && !words.includes(word)) onChange([...words, word]);
		setText("");
	};
	return (
		<Card tone="pink" tape title={title} hint={hint}>
			{words.length > 0 && (
				<Scroll className="max-h-56">
					<ul className="flex flex-wrap gap-2">
						{words.map((word) => (
							<li key={word} className="min-w-0">
								<button
									type="button"
									aria-label={`去掉 ${word}`}
									onClick={() => onChange(words.filter((v) => v !== word))}
									className="flex h-11 max-w-full items-center gap-1.5 rounded-2xl bg-paper pr-2.5 pl-4 transition-colors hover:bg-pink-deep"
								>
									<span className="truncate">{word}</span>
									<Icon name="close" size={18} />
								</button>
							</li>
						))}
					</ul>
				</Scroll>
			)}
			<form onSubmit={add}>
				<Text aria-label={placeholder} placeholder={placeholder} value={text} onChange={setText} />
			</form>
		</Card>
	);
}

function Memories({ base }: { base: string }) {
	const { memories } = useData<{ memories: RoomMemory[] }>(`${base}/memories`);
	const [chosen, setChosen] = useState("");
	const [picked, setPicked] = useState("");
	const [editing, setEditing] = useState<RoomMemory | null>(null);
	const [changes, setChanges] = useState<Revision[] | null>(null);
	const rooms = [...new Map(memories.map((v) => [v.room_id, v.room_name || v.room_id]))];
	// 选中的聊天室里最后一条删除后，回到第一个
	const room = rooms.some(([id]) => id === chosen) ? chosen : (rooms[0]?.[0] ?? "");
	const here = useMemo(() => memories.filter((v) => v.room_id === room), [memories, room]);
	const graph = useMemo(() => draw(here), [here]);
	const node = graph.nodes.find((v) => v.id === picked);
	const shown = node ? here.filter((v) => node.memories.includes(v.id)) : here;
	return (
		<Card
			title="记住的事"
			actions={
				rooms.length > 1 && (
					<div className="w-44">
						<Choice
							label="聊天室"
							value={room}
							onChange={setChosen}
							options={rooms.map(([value, label]) => ({ value, label }))}
						/>
					</div>
				)
			}
		>
			{memories.length === 0 && <Empty>还没有记住什么。聊得多了，它会自己记下来。</Empty>}
			{here.length > 0 && <Revise key={room} base={base} room={room} onDone={setChanges} />}
			{graph.links.length > 1 && <Relations graph={graph} picked={node?.id ?? ""} onPick={setPicked} />}
			<ul aria-label="记住的事" className="flex flex-col gap-3">
				{shown.map((v, i) => (
					<Strip
						key={v.id}
						tone={toneAt(i)}
						media={<Die name={v.person_name || "大家"} round />}
						title={
							<>
								{v.person_name || "大家"} <span className="font-normal font-sans text-mut text-sm">{date(v.updated_at)}</span>
							</>
						}
						actions={
							<>
								<Button kind="plain" icon="edit" label="编辑" onClick={() => setEditing(v)} />
								<Button kind="plain" icon="trash" label="忘掉" onClick={() => change("DELETE", `${base}/memories/${v.id}`)} />
							</>
						}
					>
						<p className="wrap-anywhere">{v.content}</p>
					</Strip>
				))}
			</ul>
			{memories.length > 0 && (
				<Hint>成员在群里 @ 它并发送 /forget，关于自己的记忆会删除，以后也不再记。私聊里记住的事不在这里显示。</Hint>
			)}
			{editing && (
				<Dialog title="改一下记忆" onClose={() => setEditing(null)} onSave={() => change("PUT", `${base}/memories`, editing)}>
					<Field label={`关于${editing.person_name || "大家"}`}>
						<Area rows={3} value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
			{changes && <Changes base={base} changes={changes} onClose={() => setChanges(null)} />}
		</Card>
	);
}

/** 用一句话说明哪里记错了，得到的改动由 Changes 确认 */
function Revise({ base, room, onDone }: { base: string; room: string; onDone: (changes: Revision[]) => void }) {
	const [text, setText] = useState("");
	const [state, run] = useAction();
	return (
		<form
			className="field flex items-center gap-2 p-1.5"
			onSubmit={(e) => {
				e.preventDefault();
				if (!text.trim()) return;
				void run(async () => {
					const { changes } = await api<{ changes: Revision[] }>("POST", `${base}/memories/revisions`, { room_id: room, text });
					if (changes.length === 0) throw new Error("没看出要改什么，说得具体一些试试");
					setText("");
					onDone(changes);
				});
			}}
		>
			<input
				aria-label="哪里记错了"
				placeholder="哪里记错了？说一句就改"
				value={text}
				onChange={(e) => setText(e.currentTarget.value)}
				className="h-11 min-w-0 flex-1 bg-transparent px-3 text-base md:text-[15px]"
			/>
			<Button type="submit" kind="primary" state={state} disabled={!text.trim()}>
				改
			</Button>
		</form>
	);
}

function Changes({ base, changes, onClose }: { base: string; changes: Revision[]; onClose: () => void }) {
	const [skipped, setSkipped] = useState<number[]>([]);
	return (
		<Dialog
			title="要这样改吗"
			saveLabel="就这样改"
			onClose={onClose}
			onSave={async () => {
				try {
					for (const [i, { before, ...v }] of changes.entries()) {
						if (skipped.includes(i)) continue;
						await (v.content ? api("PUT", `${base}/memories`, v) : api("DELETE", `${base}/memories/${v.id}`));
					}
				} finally {
					// 中途失败时，已经改好的也要显示出来
					await refresh();
				}
			}}
		>
			<ul className="flex flex-col gap-3">
				{changes.map((v, i) => (
					<Strip
						key={v.id || i}
						tone={toneAt(i)}
						media={<Die name={v.person_name || "大家"} round />}
						title={v.person_name || "大家"}
					>
						{v.before && <p className="wrap-anywhere text-mut line-through">{v.before}</p>}
						{v.content && <p className="wrap-anywhere">{v.content}</p>}
						<Check
							label={!v.content ? "忘掉" : v.before ? "改成这样" : "记下来"}
							value={!skipped.includes(i)}
							onChange={(on) => setSkipped(on ? skipped.filter((n) => n !== i) : [...skipped, i])}
						/>
					</Strip>
				))}
			</ul>
		</Dialog>
	);
}

/** 谁和什么有关。点一个只看它的记忆，再点一次看全部 */
function Relations({ graph, picked, onPick }: { graph: Graph; picked: string; onPick: (id: string) => void }) {
	const { nodes, links, height } = graph;
	const near = new Set(links.flatMap(([a, b]) => (a.id === picked || b.id === picked ? [a.id, b.id] : [])));
	const place = (n: Node) => ({ left: `${(n.x / WIDTH) * 100}%`, top: n.y });
	return (
		<section aria-label="关系图" className="sheet-dots relative rounded-[26px] p-3">
			<div className="relative" style={{ height }}>
				<svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
					{links.map(([a, b]) => (
						<line
							key={`${a.id}\n${b.id}`}
							x1={place(a).left}
							y1={a.y}
							x2={place(b).left}
							y2={b.y}
							className={cn(
								"stroke-3 stroke-lilac-deep transition-[stroke,opacity] duration-300",
								(a.id === picked || b.id === picked) && "stroke-accent",
								picked && a.id !== picked && b.id !== picked && "opacity-30",
							)}
						/>
					))}
				</svg>
				{nodes.map((n) => (
					<button
						key={n.id}
						type="button"
						aria-pressed={n.id === picked}
						onClick={() => onPick(n.id === picked ? "" : n.id)}
						style={{ ...place(n), maxWidth: size(n).w + 8 }}
						className={cn(
							"-translate-1/2 absolute text-center font-cute text-[15px]/5 transition-[background-color,color,opacity] duration-300",
							n.person
								? "flex flex-col items-center gap-0.5 rounded-2xl px-0.5 aria-pressed:text-accent"
								: "h-8.5 rounded-full bg-paper px-3 hover:bg-lilac aria-pressed:bg-sun aria-pressed:text-plum",
							picked && !near.has(n.id) && n.id !== picked && "opacity-40",
						)}
					>
						{n.person && <Die name={n.label} round />}
						<span className="block max-w-full truncate">{n.label}</span>
					</button>
				))}
			</div>
		</section>
	);
}

const STATUS: [Learned["status"], string][] = [
	["pending", "待看"],
	["approved", "在用"],
	["rejected", "不用"],
];

function Expressions({ base }: { base: string }) {
	const { learned } = useData<{ learned: Learned[] }>(`${base}/learned`);
	const [status, setStatus] = useState<Learned["status"]>("pending");
	const [editing, setEditing] = useState<Learned | null>(null);
	const shown = learned.filter((v) => v.status === status);
	const save = (v: Learned) => change("PUT", `${base}/learned`, v);
	const mark = (v: Learned, next: Learned["status"]) => {
		save({ ...v, status: next }).catch(report);
	};
	return (
		<Card
			title="学到的说法"
			actions={
				<Seg
					label="状态"
					value={status}
					onChange={setStatus}
					items={STATUS.map(([id, label]) => [id, `${label} ${learned.filter((v) => v.status === id).length}`])}
				/>
			}
		>
			{shown.length === 0 && (
				<Empty>{learned.length === 0 ? "还没有学到。它会从群里慢慢学大家的口头禅和梗。" : "这里没有内容。"}</Empty>
			)}
			<ul aria-label="学到的说法" className="flex flex-col gap-3">
				{shown.map((v) => (
					<Strip
						key={v.id}
						tone="lilac"
						title={v.subject}
						hint={`${v.room_name || v.room_id}，听过 ${v.seen} 次`}
						actions={
							<>
								{v.status !== "approved" && (
									<Button kind="plain" icon="check" label={`用：${v.subject}`} onClick={() => mark(v, "approved")} />
								)}
								{v.status !== "rejected" && (
									<Button kind="plain" icon="close" label={`不用：${v.subject}`} onClick={() => mark(v, "rejected")} />
								)}
								<Button kind="plain" icon="edit" label={`编辑：${v.subject}`} onClick={() => setEditing(v)} />
							</>
						}
					>
						<p className="wrap-anywhere">{v.content}</p>
					</Strip>
				))}
			</ul>
			{editing && (
				<Dialog
					title="改一下说法"
					onClose={() => setEditing(null)}
					onSave={() => save(editing)}
					actions={
						<Button
							kind="danger"
							icon="trash"
							label="删除"
							onClick={async () => {
								await change("DELETE", `${base}/learned/${editing.id}`);
								setEditing(null);
							}}
						/>
					}
				>
					<Field label={editing.kind === "term" ? "词语" : "什么时候说"}>
						<Text value={editing.subject} onChange={(subject) => setEditing({ ...editing, subject })} />
					</Field>
					<Field label={editing.kind === "term" ? "意思" : "怎么说"}>
						<Text value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
		</Card>
	);
}
