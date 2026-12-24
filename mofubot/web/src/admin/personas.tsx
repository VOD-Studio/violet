import { useState } from "react";
import { api, type Persona, type PersonaLibrary, type Site, type StickerLibrary } from "./api.ts";
import { cardFromPng, personaFromCard } from "./card.ts";
import { Face } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, useData } from "./query.ts";
import { PersonaTalk } from "./rehearsal.tsx";
import { Column, Columns, useWide } from "./scroll.tsx";
import { Timbre } from "./timbre.tsx";
import {
	Advanced,
	Area,
	ask,
	Button,
	Card,
	Detail,
	Field,
	FileButton,
	Hint,
	Item,
	List,
	lines,
	Page,
	Percent,
	report,
	SaveBar,
	Text,
	toast,
} from "./ui.tsx";

/** 与服务端的默认值一致 */
const VOICE_CHANCE = 0.3;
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

/** 选好的音色只对这台服务有意义，不导出 */
function exportPersona({ id: _, voice_ids: __, ...persona }: Persona) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([JSON.stringify(persona, null, 2)], { type: "application/json" }));
	link.download = `${persona.name}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** 除了音色都一样 */
const sameCard = (a: Persona, b: Persona) =>
	JSON.stringify({ ...a, voice_ids: undefined }) === JSON.stringify({ ...b, voice_ids: undefined });

/** 正在编辑的人设。saved 为空表示还没有保存过，builtin 表示保存时另存一份 */
interface Opened {
	key: number;
	saved: Persona | null;
	builtin: boolean;
	draft: Persona;
	dirty: boolean;
}

export function PersonasPage() {
	const data = useData<PersonaLibrary>("personas");
	const { sites } = useData<{ sites: Site[] }>("sites");
	const wide = useWide();
	const [open, setOpen] = useState(false);
	const [now, setNow] = useState<Opened>(() => {
		const first = data.personas[0];
		return first
			? { key: 0, saved: first, builtin: false, draft: first, dirty: false }
			: { key: 0, saved: data.default, builtin: true, draft: data.default, dirty: false };
	});
	const show = async (draft: Persona, from: { saved?: Persona; builtin?: boolean } = {}) => {
		setOpen(true);
		if (from.saved && from.saved.id === now.saved?.id) return;
		if (now.dirty && !(await ask("还没保存的改动会丢掉，继续？"))) return;
		setNow({ key: now.key + 1, saved: from.saved ?? null, builtin: Boolean(from.builtin), draft, dirty: !from.saved });
	};
	const blank: Persona = {
		id: "",
		name: "",
		identity: "",
		style: "",
		greeting: "",
		state_chance: data.default.state_chance,
		sticker_chance: data.default.sticker_chance,
	};
	const patch = (v: Partial<Persona>) => setNow((o) => ({ ...o, draft: { ...o.draft, ...v }, dirty: true }));
	const { draft, saved, builtin } = now;
	const save = async () => {
		if (!draft.name.trim()) throw new Error("先给它起个名字");
		if (builtin && saved && sameCard(draft, saved)) {
			await change("PUT", `personas/${encodeURIComponent(saved.id)}/voices`, { voices: draft.voice_ids ?? {} });
			setNow({ ...now, saved: draft, dirty: false });
			return;
		}
		// 改的是正在当值的内置人设时，由另存的这份接着当值，否则改了也看不到变化
		const replaces = builtin && saved && sites.some((v) => data.on_duty[v.id]?.persona === saved.id) ? saved.id : "";
		const stored = await change<Persona>("PUT", "personas", builtin ? { ...draft, id: "", replaces } : draft);
		if (replaces) toast("另存了一份，已经换成它当值");
		setNow({ key: now.key, saved: stored, builtin: false, draft: stored, dirty: false });
	};
	const mine = saved !== null && !builtin;
	const onDuty = new Set(sites.map((v) => data.on_duty[v.id]?.persona));
	const editor = (
		<section aria-label="编辑人设" className="flex min-w-0 flex-col gap-4.5">
			<Idea
				current={draft}
				onWritten={async (next, fresh) => {
					if (!fresh) return patch(next);
					await show({ ...blank, ...next, id: "" });
				}}
			/>
			<div className="flex items-center gap-4">
				<div className="relative">
					<Face src={draft.avatar} name={draft.name} className="size-20 -rotate-6" />
				</div>
				<div className="min-w-0 flex-1">
					<input
						aria-label="名字"
						placeholder="名字"
						autoComplete="off"
						value={draft.name}
						onChange={(e) => patch({ name: e.currentTarget.value })}
						className="h-12 w-full rounded-2xl bg-transparent px-2 font-cute text-[32px] transition-colors hover:bg-off focus:bg-off"
					/>
					<div className="flex flex-wrap gap-x-1">
						<FileButton
							kind="plain"
							accept="image/png,image/jpeg,image/webp,image/gif"
							onFiles={async ([file]) => file && patch({ avatar: await readImage(file) })}
						>
							换头像
						</FileButton>
						{draft.avatar && (
							<Button kind="plain" onClick={() => patch({ avatar: "" })}>
								用默认的
							</Button>
						)}
						{mine && (
							<>
								<Button kind="plain" onClick={() => show({ ...draft, id: "", name: `${draft.name} 副本` })}>
									复制
								</Button>
								<Button kind="plain" onClick={() => exportPersona(draft)}>
									导出
								</Button>
								<Button
									kind="plain"
									confirm={`删除人设“${saved.name}”？使用它的网站会改用内置人设。`}
									onClick={async () => {
										await change("DELETE", `personas/${saved.id}`);
										setOpen(false);
										setNow({ key: now.key + 1, saved: data.default, builtin: true, draft: data.default, dirty: false });
									}}
								>
									删除
								</Button>
							</>
						)}
					</div>
				</div>
			</div>
			{saved && (
				<ul aria-label="在哪里当值" className="flex flex-col gap-1.5 rounded-3xl bg-off p-2 pl-4.5">
					{sites.map((site) => {
						const duty = data.on_duty[site.id];
						return (
							<li key={site.id} className="flex min-h-11 items-center gap-3">
								<p className="min-w-0 flex-1">
									{duty?.persona === saved.id ? (
										<>
											正在“{site.name}”当值
											<span className="block text-mut text-sm">
												{duty.mood.text ? `现在的心情：${duty.mood.text}` : "现在心情平静"}
											</span>
										</>
									) : (
										<span className="text-mut">没在“{site.name}”当值</span>
									)}
								</p>
								{duty?.persona !== saved.id && (
									<Button
										kind="primary"
										disabled={now.dirty}
										onClick={async () => {
											await change("PUT", `sites/${site.id}/persona`, { persona_id: saved.id });
											toast(`换好了，下一句话就由${saved.name}来说`);
										}}
									>
										让它当值
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
			<PersonaFields key={now.key} value={draft} onChange={patch} />
			{builtin && <Hint>这是内置人设，改过之后会另存一份，正在用它的网站一起换过去。只换音色不用另存。</Hint>}
			<SaveBar dirty={now.dirty} onSave={save} />
		</section>
	);
	const talk = <PersonaTalk key={now.key} sites={sites} persona={draft} />;
	return (
		<Page
			title="人设"
			actions={
				<>
					<FileButton
						accept=".json,.png,application/json,image/png"
						onFiles={async ([file]) => file && show(await readCard(file, blank))}
					>
						导入
					</FileButton>
					<Button icon="add" onClick={() => void show(blank)}>
						新建
					</Button>
				</>
			}
		>
			<Columns
				at="xl"
				className="lg:grid-cols-[14.5rem_minmax(0,1fr)] xl:grid-cols-[14.5rem_minmax(0,1fr)_21rem] 2xl:grid-cols-[16rem_minmax(0,1fr)_30rem]"
			>
				<Column>
					<List label="全部人设">
						{[
							...data.personas.map((p) => ({ p, builtin: false })),
							...[data.default, ...data.presets].map((p) => ({ p, builtin: true })),
						].map(({ p, builtin }) => (
							<Item
								key={p.id}
								media={<Face src={p.avatar} name={p.name} />}
								title={p.name}
								hint={onDuty.has(p.id) ? "当值中" : builtin ? "内置" : "我的"}
								selected={wide ? p.id === saved?.id : open && p.id === saved?.id}
								onClick={() => {
									show(p, { saved: p, builtin }).catch(report);
								}}
							/>
						))}
					</List>
				</Column>
				{wide ? (
					<>
						<Column>{editor}</Column>
						<Column className="lg:max-xl:col-start-2">{talk}</Column>
					</>
				) : (
					<Detail title={draft.name || "新的人设"} open={open} onClose={() => setOpen(false)}>
						<div className="flex flex-col gap-6">
							<div className="px-1.5">{editor}</div>
							{talk}
						</div>
					</Detail>
				)}
			</Columns>
		</Page>
	);
}

/** 用一句话写一个新人设，或者改写现在这个 */
function Idea({ current, onWritten }: { current: Persona; onWritten: (next: Partial<Persona>, fresh: boolean) => unknown }) {
	const [idea, setIdea] = useState("");
	const write = async (base?: Persona) => {
		// 编号和头像不归它写
		const { id: _, avatar: __, ...next } = await api<Persona>("POST", "persona-drafts", { idea, base });
		await onWritten(next, !base);
		setIdea("");
		toast("写好了，看看满不满意，满意就保存");
	};
	return (
		<Card tone="lemon" tape className="gap-3! p-4!">
			<Area
				rows={1}
				aria-label="一句话说说想要什么样的"
				placeholder="一句话说说想要什么样的，比如：爱吐槽的图书管理员。也可以粘贴现成的提示词"
				value={idea}
				onChange={setIdea}
			/>
			<div className="flex flex-wrap justify-end gap-2.5">
				{current.identity.trim() && (
					<Button disabled={!idea.trim()} onClick={() => write(current)}>
						改现在这个
					</Button>
				)}
				<Button kind="primary" disabled={!idea.trim()} onClick={() => write()}>
					写个新的
				</Button>
			</div>
		</Card>
	);
}

const LISTS = {
	states: { label: "平时的心情", help: "每行一个，没什么事发生时每隔几小时换一种。聊天里发生的事会让心情跟着变。", rows: 3 },
	aliases: { label: "别名", help: "每行一个，群里这样叫它也会应。", rows: 2 },
	suggestions: { label: "推荐问题", help: "每行一个，最多 6 个，显示在聊天窗口里。", rows: 3 },
} as const;

/** 每行一项的输入框，输入时保留空行 */
function LinesArea({ value, onChange, rows }: { value?: string[]; onChange: (value: string[]) => void; rows: number }) {
	const [text, setText] = useState(() => lines.from(value));
	// 帮我改之类的操作从外面换了内容时跟着换
	const shown = lines.from(lines.to(text)) === lines.from(value) ? text : lines.from(value);
	return (
		<Area
			rows={rows}
			value={shown}
			onChange={(next) => {
				setText(next);
				onChange(lines.to(next));
			}}
		/>
	);
}

/** 分界和服务端给模型的说明一致 */
const swing = (value: number) =>
	value === 0
		? "一直很平静，不受聊天影响。"
		: value < 0.34
			? "偶尔有点情绪，不太看得出来。"
			: value < 0.67
				? "心情随聊天变化，说话时看得出来。"
				: "一点小事就有情绪，说话的样子明显不同。";

function PersonaFields({ value, onChange }: { value: Persona; onChange: (patch: Partial<Persona>) => void }) {
	return (
		<>
			<Field label="它是谁">
				<Area rows={3} value={value.identity} onChange={(identity) => onChange({ identity })} />
			</Field>
			<Field label="怎么说话">
				<Area rows={2} value={value.style} onChange={(style) => onChange({ style })} />
			</Field>
			<Field label="见面第一句">
				<Text value={value.greeting} onChange={(greeting) => onChange({ greeting })} />
			</Field>
			<Timbre value={value} onChange={onChange} />
			<div className="grid grid-cols-1 gap-x-7 gap-y-3 sm:grid-cols-2">
				<Percent label="发表情" value={value.sticker_chance ?? 0} onChange={(sticker_chance) => onChange({ sticker_chance })} />
				<div>
					<Percent
						label="主动发语音"
						value={value.voice_chance ?? VOICE_CHANCE}
						onChange={(voice_chance) => onChange({ voice_chance })}
					/>
					<Hint>打招呼、道晚安、安慰人这类时候总会优先发语音。0% 时只在别人要求时发。</Hint>
				</div>
				<div>
					<Percent label="情绪起伏" value={value.state_chance ?? 0} onChange={(state_chance) => onChange({ state_chance })} />
					<Hint>{swing(value.state_chance ?? 0)}</Hint>
				</div>
			</div>
			<PersonaStickerGroups value={value.sticker_groups ?? []} onChange={(sticker_groups) => onChange({ sticker_groups })} />
			<Advanced title="更多细节">
				<Field label="在群里" help="只在群聊里生效的补充要求。">
					<Area rows={2} value={value.group ?? ""} onChange={(group) => onChange({ group })} />
				</Field>
				<Field label="一对一时" help="只在私聊和聊天窗口里生效的补充要求。">
					<Area rows={2} value={value.private ?? ""} onChange={(v) => onChange({ private: v })} />
				</Field>
				<Field label="不聊也不做的事">
					<Area rows={2} value={value.boundaries ?? ""} onChange={(boundaries) => onChange({ boundaries })} />
				</Field>
				{(["states", "aliases", "suggestions"] as const).map((key) => (
					<Field key={key} label={LISTS[key].label} help={LISTS[key].help}>
						<LinesArea rows={LISTS[key].rows} value={value[key]} onChange={(list) => onChange({ [key]: list })} />
					</Field>
				))}
			</Advanced>
		</>
	);
}

const OWN_GROUPS: [string, string][] = [
	["builtin", "自带的"],
	["upload", "自己上传的"],
	["chat", "群里收集的"],
];

/** 人设优先使用的表情包组：不选时使用全部已启用的分组；选了之后本地有图时只从这些组里挑 */
function PersonaStickerGroups({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
	const library = useData<StickerLibrary>("stickers");
	const options: { id: string; title: string }[] = [
		...OWN_GROUPS.filter(([id]) => library.stickers.some((s) => s.groups.includes(id)) || value.includes(id)).map(
			([id, title]) => ({
				id,
				title,
			}),
		),
		...(library.packs ?? []).map((p) => ({ id: p.id, title: p.title })),
		...library.kits.flatMap((k) => k.packs.map((p) => ({ id: p.id, title: p.title }))),
	];
	const matchesRule = (optId: string, rule: string) => rule === optId || (!rule.includes("#") && optId.startsWith(`${rule}#`));
	const known = (rule: string) => options.some((o) => matchesRule(o.id, rule));
	const pendingKits = value.filter((v) => v.startsWith("https://") && !known(v));
	const toggle = (id: string) => {
		const matched = value.some((r) => matchesRule(id, r));
		if (!matched) {
			onChange([...value, id]);
			return;
		}
		const next = value.flatMap((r) =>
			!r.includes("#") && id.startsWith(`${r}#`)
				? options.filter((o) => o.id.startsWith(`${r}#`) && o.id !== id).map((o) => o.id)
				: r === id
					? []
					: [r],
		);
		onChange([...new Set(next)]);
	};
	return (
		<Field
			label="专属表情包组"
			help={
				value.length > 0
					? "已选组有可用表情时只从中挑选；切它当值时会自动启用默认在线套组。"
					: "不选时使用表情库里全部已启用的分组。"
			}
		>
			{options.length > 0 && (
				<div className="flex flex-wrap gap-2">
					{options.map((opt) => {
						const picked = value.some((r) => matchesRule(opt.id, r));
						return (
							<button
								key={opt.id}
								type="button"
								aria-pressed={picked}
								onClick={() => toggle(opt.id)}
								className={cn(
									"min-h-9 rounded-2xl px-3.5 py-1.5 text-sm transition-colors",
									picked ? "bg-sky-deep text-plum" : "bg-off text-mut hover:bg-sky/50",
								)}
							>
								{opt.title}
							</button>
						);
					})}
				</div>
			)}
			{pendingKits.length > 0 && <Hint>切它当值时会自动同步默认套组，之后就能在这里单独勾选。</Hint>}
		</Field>
	);
}
