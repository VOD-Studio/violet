import { type FormEvent, useState } from "react";
import { date } from "../shared/format.ts";
import { api, type ChatSettings, type Learned, type RoomMemory, type Settings } from "./api.ts";
import { Die, Icon } from "./icon.tsx";
import { change, useData } from "./query.ts";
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
	const [editing, setEditing] = useState<RoomMemory | null>(null);
	const rooms = [...new Map(memories.map((v) => [v.room_id, v.room_name || v.room_id]))];
	// 选中的聊天室里最后一条删除后，回到第一个
	const room = rooms.some(([id]) => id === chosen) ? chosen : (rooms[0]?.[0] ?? "");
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
			<ul aria-label="记住的事" className="flex flex-col gap-3">
				{memories
					.filter((v) => v.room_id === room)
					.map((v, i) => (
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
			{memories.length > 0 && <Hint>成员在群里 @ 它并发送 /忘了我，关于自己的记忆会删除，以后也不再记。</Hint>}
			{editing && (
				<Dialog title="改一下记忆" onClose={() => setEditing(null)} onSave={() => change("PUT", `${base}/memories`, editing)}>
					<Field label={`关于${editing.person_name || "大家"}`}>
						<Area rows={3} value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
		</Card>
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
