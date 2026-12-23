import { Copy, Download, FileUp, ImageUp, MessageCircle, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, type Persona, type PersonaLibrary } from "./api.ts";
import { cardFromPng, personaFromCard } from "./card.ts";
import { RehearsalDialog } from "./rehearsal.tsx";
import {
	Advanced,
	Area,
	Button,
	Dialog,
	Empty,
	Face,
	Field,
	Fields,
	FileButton,
	Hint,
	Loading,
	lines,
	PageHeader,
	Panel,
	Percent,
	Tag,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

const AVATAR_LIMIT = 500 << 10;

function readImage(file: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		if (file.size > AVATAR_LIMIT) return reject(new Error(`图片不能超过 ${AVATAR_LIMIT >> 10} KB`));
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

/** 从角色卡文件读出人设。PNG 角色卡的图片同时用作头像，太大时留空 */
async function readCard(file: File, base: Persona): Promise<Persona> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const png = bytes[0] === 0x89;
	const persona = personaFromCard((png ? cardFromPng(bytes) : new TextDecoder().decode(bytes)) ?? "", base);
	return png ? { ...persona, avatar: await readImage(new Blob([bytes], { type: "image/png" })).catch(() => "") } : persona;
}

function exportPersona({ id: _, ...persona }: Persona) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([JSON.stringify(persona, null, 2)], { type: "application/json" }));
	link.download = `${persona.name}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function PersonasPage() {
	const [data, reload] = useLoad(() => api<PersonaLibrary>("GET", "personas"));
	const [editing, setEditing] = useState<Persona | null>(null);
	const [talking, setTalking] = useState<Persona | null>(null);
	if (!data) return <Loading />;
	const blank: Persona = {
		id: "",
		name: "",
		identity: "",
		style: "",
		greeting: "",
		state_chance: data.default.state_chance,
		sticker_chance: data.default.sticker_chance,
	};
	return (
		<>
			<PageHeader title="人设">
				<FileButton
					icon={FileUp}
					accept=".json,.png,application/json,image/png"
					onFiles={async ([file]) => file && setEditing(await readCard(file, blank))}
				>
					导入
				</FileButton>
				<Button kind="primary" icon={Plus} onClick={() => setEditing(blank)}>
					新建
				</Button>
			</PageHeader>
			<Hint>在“网站”里为每个网站选择人设，内置的可以直接选用。导入支持常见的角色卡文件（JSON 或 PNG）。</Hint>
			{data.personas.length === 0 && <Empty>还没有自己的人设。点“新建”写一句想法，它会帮你写完整张卡。</Empty>}
			<div className="grid gap-4 lg:grid-cols-2">
				{data.personas.map((p) => (
					<PersonaCard key={p.id} persona={p}>
						<Button icon={Pencil} onClick={() => setEditing(p)}>
							编辑
						</Button>
						<Button icon={MessageCircle} label="试聊" onClick={() => setTalking(p)} />
						<Button icon={Copy} label="复制一份" onClick={() => setEditing({ ...p, id: "", name: `${p.name} 副本` })} />
						<Button icon={Download} label="导出" onClick={() => exportPersona(p)} />
						<Button
							kind="danger"
							icon={Trash2}
							label="删除"
							confirm={`删除人设“${p.name}”？使用它的网站会改用内置人设。`}
							onClick={async () => {
								await api("DELETE", `personas/${p.id}`);
								await reload();
							}}
						/>
					</PersonaCard>
				))}
				{[data.default, ...data.presets].map((p) => (
					<PersonaCard key={p.id} persona={p} builtin>
						<Button icon={MessageCircle} onClick={() => setTalking(p)}>
							试聊
						</Button>
						<Button icon={Copy} onClick={() => setEditing({ ...p, id: "" })}>
							复制后修改
						</Button>
					</PersonaCard>
				))}
			</div>
			{talking && <RehearsalDialog persona={talking} onClose={() => setTalking(null)} />}
			{editing && (
				<PersonaDialog
					value={editing}
					onClose={() => setEditing(null)}
					onSave={async (persona) => {
						await api("PUT", "personas", persona);
						await reload();
					}}
				/>
			)}
		</>
	);
}

function PersonaCard({ persona: p, builtin, children }: { persona: Persona; builtin?: boolean; children: React.ReactNode }) {
	return (
		<Panel
			media={<Face src={p.avatar} name={p.name} className="size-14 -rotate-6" />}
			title={
				<>
					{p.name} {builtin && <Tag>内置</Tag>}
				</>
			}
			hint={p.greeting && `“${p.greeting}”`}
		>
			<p className="wrap-anywhere line-clamp-3 text-muted-foreground">{p.identity}</p>
			<div className="mt-auto flex flex-wrap gap-2">{children}</div>
		</Panel>
	);
}

function PersonaDialog({
	value,
	onClose,
	onSave,
}: {
	value: Persona;
	onClose: () => void;
	onSave: (persona: Persona) => Promise<void>;
}) {
	const [draft, setDraft] = useState(value);
	const [idea, setIdea] = useState("");
	const [talking, setTalking] = useState(false);
	const [states, setStates] = useState(() => lines.from(value.states));
	const [aliases, setAliases] = useState(() => lines.from(value.aliases));
	const [suggestions, setSuggestions] = useState(() => lines.from(value.suggestions));
	const patch = (v: Partial<Persona>) => setDraft((current) => ({ ...current, ...v }));
	const whole = { ...draft, states: lines.to(states), aliases: lines.to(aliases), suggestions: lines.to(suggestions) };
	const written = draft.identity.trim() !== "";
	const generate = async () => {
		const next = await api<Persona>("POST", "persona-drafts", { idea, base: written ? whole : undefined });
		// 只换文字，编号和头像保持不变。
		setDraft({ ...draft, ...next, id: draft.id, avatar: draft.avatar });
		setStates(lines.from(next.states));
		setAliases(lines.from(next.aliases));
		setSuggestions(lines.from(next.suggestions));
		setIdea("");
		toast(written ? "改好了，看看满不满意" : "写好了，确认后保存");
	};
	return (
		<Dialog title={value.id ? "编辑人设" : "新建人设"} onClose={onClose} onSave={() => onSave(whole)}>
			<div className="flex flex-col gap-3 rounded-2xl bg-secondary p-4">
				<Field
					label={written ? "说说想怎么改" : "说一句想法"}
					help={written ? "会改写下面的内容，保存前可以再调整。" : "也可以粘贴现成的提示词，它会填好下面的内容。"}
				>
					<Area
						rows={2}
						value={idea}
						onChange={setIdea}
						placeholder={written ? "例如：再毒舌一点，喜欢猫" : "例如：爱吐槽的图书管理员，熬夜看小说，嘴硬但会认真帮忙"}
					/>
				</Field>
				<Button kind="primary" icon={Sparkles} disabled={!idea.trim()} className="self-start" onClick={generate}>
					{written ? "帮我改" : "帮我写"}
				</Button>
			</div>
			<div className="flex items-center gap-4">
				<Face src={draft.avatar} name={draft.name} className="size-20 -rotate-6" />
				<div className="flex flex-wrap gap-2">
					<FileButton
						icon={ImageUp}
						accept="image/png,image/jpeg,image/webp,image/gif"
						onFiles={async ([file]) => file && patch({ avatar: await readImage(file) })}
					>
						换头像
					</FileButton>
					{written && (
						<Button icon={MessageCircle} disabled={!draft.name.trim()} onClick={() => setTalking(true)}>
							试聊
						</Button>
					)}
					{draft.avatar && (
						<Button kind="plain" onClick={() => patch({ avatar: "" })}>
							用默认头像
						</Button>
					)}
				</div>
			</div>
			<Field label="名字">
				<Text required value={draft.name} onChange={(name) => patch({ name })} />
			</Field>
			<Field label="身份与性格">
				<Area rows={5} value={draft.identity} onChange={(identity) => patch({ identity })} />
			</Field>
			<Field label="说话方式">
				<Area rows={3} value={draft.style} onChange={(style) => patch({ style })} />
			</Field>
			<Fields>
				<Field label="发表情的概率" help="表情在“表情包”里管理。">
					<Percent value={draft.sticker_chance ?? 0} onChange={(sticker_chance) => patch({ sticker_chance })} />
				</Field>
				<Field label="随机状态的概率" help="状态在下面填写，让表达不总是一个样。">
					<Percent value={draft.state_chance ?? 0} onChange={(state_chance) => patch({ state_chance })} />
				</Field>
			</Fields>
			<Advanced title="更多细节">
				<Field label="随机状态" help="每行一个。">
					<Area value={states} onChange={setStates} />
				</Field>
				<Field label="在群聊里" help="只在群聊里生效的补充要求。">
					<Area rows={2} value={draft.group ?? ""} onChange={(group) => patch({ group })} />
				</Field>
				<Field label="一对一时" help="只在私聊和聊天窗口里生效的补充要求。">
					<Area rows={2} value={draft.private ?? ""} onChange={(v) => patch({ private: v })} />
				</Field>
				<Field label="边界" help="不谈论或不做的事。">
					<Area rows={2} value={draft.boundaries ?? ""} onChange={(boundaries) => patch({ boundaries })} />
				</Field>
				<Field label="别名" help="每行一个。群聊里被这样称呼时也会回应。">
					<Area rows={2} value={aliases} onChange={setAliases} />
				</Field>
				<Field label="开场白">
					<Area rows={2} value={draft.greeting} onChange={(greeting) => patch({ greeting })} />
				</Field>
				<Field label="推荐问题" help="每行一个，最多 6 个。">
					<Area value={suggestions} onChange={setSuggestions} />
				</Field>
			</Advanced>
			{talking && <RehearsalDialog persona={whole} onClose={() => setTalking(false)} />}
		</Dialog>
	);
}
