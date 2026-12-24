import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ModelConfig, type OwnVoice, type Persona, type ProviderKey, type StrayVoice } from "./api.ts";
import { served } from "./i18n.ts";
import { Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import { Listen } from "./songs.tsx";
import {
	Area,
	Button,
	Card,
	Check,
	Choice,
	Detail,
	Dialog,
	Empty,
	Field,
	FileButton,
	Hint,
	Item,
	List,
	Mini,
	Page,
	Problem,
	Seg,
	Strip,
	Tag,
	Text,
	toast,
} from "./ui.tsx";
import { Voice } from "./voice.tsx";

/** 与服务端的上限一致，先在这里拦下 */
const MAX_SIZE = 5 << 20;
const GENDERS = [
	{ value: "", label: "不标" },
	{ value: "female", label: "女声" },
	{ value: "male", label: "男声" },
	{ value: "neutral", label: "中性" },
];
const LANGUAGES = [
	{ value: "zh", label: "中文" },
	{ value: "en", label: "英语" },
	{ value: "ja", label: "日语" },
	{ value: "ko", label: "韩语" },
	{ value: "fr", label: "法语" },
	{ value: "de", label: "德语" },
	{ value: "es", label: "西班牙语" },
	{ value: "pt", label: "葡萄牙语" },
	{ value: "it", label: "意大利语" },
	{ value: "ru", label: "俄语" },
];

const account = (source: string, key: ProviderKey) => (key.tail ? `${source} …${key.tail}` : source);

/** 在还没有这个音色的账号里各做一份。一个账号失败不影响其余的，原因显示在它那一行 */
async function spread(voice: OwnVoice) {
	let failed = 0;
	for (const copy of voice.copies.filter((c) => !c.ready)) {
		await api("POST", `voices/${voice.id}/copies/${copy.account}`).catch(() => failed++);
	}
	await refresh();
	return failed;
}

/** 自己做的音色，每个账号里都有一份 */
export function VoicesPage() {
	const { voices } = useData<{ voices: OwnVoice[] }>("voices");
	const { kinds, providers } = useData<ModelConfig>("models");
	const able = providers.some((p) => p.enabled && kinds.find((k) => k.id === p.kind)?.makes_voices);
	const [chosen, setChosen] = useState("");
	const [making, setMaking] = useState(false);
	const voice = voices.find((v) => v.id === chosen) ?? voices[0];
	return (
		<Page
			title="音色"
			actions={
				able && (
					<Button kind="primary" icon="add" onClick={() => setMaking(true)}>
						做一个音色
					</Button>
				)
			}
		>
			<Columns className={cn(voice && "lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]")}>
				<Column className="gap-5">
					<Hint>
						用一段录音复刻，或者用文字描述出来。录音保存在这里，有几个账号就在每个账号里各做一份，换账号时声音不变。做好以后到人设的“声线”里选。
					</Hint>
					{voices.length === 0 ? (
						<Empty title="还没有自己的音色">
							{able ? "点“做一个音色”开始。" : "先到“模型”页添加 Breeze Blue，它能复刻和创建音色。"}
						</Empty>
					) : (
						<List label="音色">
							{voices.map((v) => {
								const missing = v.copies.filter((c) => !c.ready).length;
								return (
									<Item
										key={v.id}
										media={<Icon name="mic" size={38} />}
										title={v.name}
										hint={v.note || LANGUAGES.find((l) => l.value === v.language)?.label}
										end={
											<span className="flex shrink-0 gap-1.5">
												{missing > 0 && <Tag tone="lemon">{missing} 个账号没有</Tag>}
												<Gender value={v.gender} />
											</span>
										}
										selected={v === voice}
										onClick={() => setChosen(v.id)}
									/>
								);
							})}
						</List>
					)}
					{able && <Strays onDone={setChosen} />}
				</Column>
				{voice && (
					<Detail title={voice.name} open={voice.id === chosen} onClose={() => setChosen("")}>
						<Editor key={voice.id} value={voice} onDone={() => setChosen("")} />
					</Detail>
				)}
			</Columns>
			{making && <MakeVoice onClose={() => setMaking(false)} onMade={(v) => setChosen(v.id)} />}
		</Page>
	);
}

function Gender({ value }: { value?: string }) {
	if (!value) return null;
	return (
		<Tag tone={value === "female" ? "pink" : value === "male" ? "sky" : "off"}>
			{GENDERS.find((g) => g.value === value)?.label}
		</Tag>
	);
}

/** 账号里已有的音色。收进来以后，别的账号也能用 */
function Strays({ onDone }: { onDone: (id: string) => void }) {
	const { data, error } = useQuery({
		queryKey: ["voices/strays"],
		queryFn: () => api<{ voices: StrayVoice[] }>("GET", "voices/strays"),
		staleTime: 60_000,
		meta: { quiet: true },
	});
	if (error) return <Problem>没有读到账号里的音色：{served(error.message)}</Problem>;
	if (!data?.voices.length) return null;
	return (
		<Card tone="lilac" title="只在一个账号里的音色" hint="以前在服务商网站上做的。收进来以后会保存它的录音，并同步到其他账号。">
			<ul className="flex flex-col gap-2.5">
				{data.voices.map((v) => (
					<Strip
						key={v.id}
						tone="paper"
						title={
							<span className="flex flex-wrap items-center gap-2">
								{v.name || v.id}
								<Gender value={v.gender} />
							</span>
						}
						hint={account(v.source, v.key)}
						actions={
							<Button
								onClick={async () => {
									const voice = await api<OwnVoice>("POST", `voices/strays/${encodeURIComponent(v.id)}`);
									const failed = await spread(voice);
									if (failed) toast(`已收进来，还有 ${failed} 个账号没有同步成功`);
									onDone(voice.id);
								}}
							>
								收进来
							</Button>
						}
					/>
				))}
			</ul>
		</Card>
	);
}

function Editor({ value, onDone }: { value: OwnVoice; onDone: () => void }) {
	const [draft, setDraft] = useState({ name: value.name, note: value.note, gender: value.gender as string });
	const changed = draft.name !== value.name || draft.note !== value.note || draft.gender !== value.gender;
	const missing = value.copies.some((c) => !c.ready);
	return (
		<Card dotted tape>
			<Listen path={`voices/${value.id}/audio`} />
			<Field label="名字" help="和人设同名时，没有选音色的人设会优先用它。">
				<Text required value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
			</Field>
			<Field label="说明">
				<Text value={draft.note} placeholder="比如：温柔，语速偏慢" onChange={(note) => setDraft({ ...draft, note })} />
			</Field>
			<Field label="性别">
				<Choice value={draft.gender} options={GENDERS} onChange={(gender) => setDraft({ ...draft, gender })} />
			</Field>
			<div className="flex flex-col gap-2">
				<h3 className="font-cute text-lg/6.5">账号</h3>
				<ul className="flex flex-col gap-2">
					{value.copies.map((c) => (
						<Strip
							key={c.account}
							tone="paper"
							title={account(c.source, c.key)}
							hint={!c.ready && c.error && served(c.error)}
							actions={c.ready ? <Tag tone="mint">可以用</Tag> : <Tag tone="lemon">{c.error ? "没有做成" : "还没有"}</Tag>}
						/>
					))}
				</ul>
				{value.copies.length === 0 && <Hint>现在没有能用它的账号。</Hint>}
				{missing && (
					<Button
						onClick={async () => {
							const failed = await spread(value);
							if (failed) throw new Error(`还有 ${failed} 个账号没有同步成功`);
						}}
					>
						同步到全部账号
					</Button>
				)}
				{missing && <Hint>不同步也行，第一次在那个账号里说话时会自动做一份。</Hint>}
			</div>
			<div className="flex gap-2.5 [&>button:not(:first-child)]:flex-1">
				<Mini
					icon="trash"
					label="删除"
					confirm={`删除“${value.name}”？在各个账号里做出来的也会一起删掉。`}
					className="bg-paper"
					onClick={async () => {
						await change("DELETE", `voices/${value.id}`);
						onDone();
					}}
				/>
				<Button kind="primary" disabled={!changed} onClick={() => change("PUT", `voices/${value.id}`, draft)}>
					保存
				</Button>
			</div>
		</Card>
	);
}

type Sketch = { id: string; voice: string };

/** 做一个音色：先生成候选，听过再选。persona 用来预先填好描述和试听的话 */
export function MakeVoice({
	persona,
	onClose,
	onMade,
}: {
	persona?: Pick<Persona, "name" | "voice" | "greeting">;
	onClose: () => void;
	onMade: (voice: OwnVoice) => void;
}) {
	const [way, setWay] = useState<"clone" | "design">("clone");
	const [file, setFile] = useState<File | null>(null);
	const [denoise, setDenoise] = useState(false);
	const [language, setLanguage] = useState("zh");
	const [look, setLook] = useState(persona?.voice ?? "");
	const [line, setLine] = useState(persona?.greeting ?? "");
	const [sketches, setSketches] = useState<Sketch[]>([]);
	const [picked, setPicked] = useState("");
	const [about, setAbout] = useState({ name: persona?.name ?? "", gender: "", note: "" });
	const show = ({ drafts }: { drafts: Sketch[] }) => {
		setSketches(drafts);
		setPicked(drafts[0]?.id ?? "");
	};
	// 改了要求，之前的候选就不作数了
	const redo = () => show({ drafts: [] });
	const clone = async () => {
		const query = new URLSearchParams({ language, denoise: denoise ? "1" : "" });
		show(await api("POST", `voices/clones?${query}`, file));
	};
	const save = async () => {
		if (!picked) throw new Error("先生成候选，听过再保存");
		const voice = await api<OwnVoice>("POST", "voices", { ...about, draft: picked });
		const failed = await spread(voice);
		if (failed) toast(`已保存，还有 ${failed} 个账号没有同步成功`);
		onMade(voice);
	};
	return (
		<Dialog title="做一个音色" onClose={onClose} onSave={save}>
			<Seg
				label="做法"
				value={way}
				items={[
					["clone", "用录音复刻"],
					["design", "用文字描述"],
				]}
				onChange={(next) => {
					setWay(next);
					redo();
				}}
			/>
			{way === "clone" ? (
				<>
					<div className="flex flex-col gap-2">
						<div className="flex flex-wrap items-center gap-2.5">
							<FileButton
								icon="upload"
								accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
								onFiles={async ([next]) => {
									if (!next) return;
									if (next.size > MAX_SIZE) throw new Error("录音最大 5 MB，可以剪短或转成 MP3");
									setFile(next);
									redo();
								}}
							>
								{file ? "换一段录音" : "选一段录音"}
							</FileButton>
							{file && <span className="wrap-anywhere min-w-0 text-sm">{file.name}</span>}
						</div>
						<Hint>一个人清楚地说话，至少 3 秒，没有音乐，最大 5 MB；只听前一分钟。请用本人的声音，或者得到对方同意。</Hint>
					</div>
					<Check
						label="去掉杂音"
						help="录音环境比较吵时打开。"
						value={denoise}
						onChange={(next) => {
							setDenoise(next);
							redo();
						}}
					/>
				</>
			) : (
				<>
					<Field label="想要的声音" help="写年纪、性别、音色和说话习惯，不用写一时的情绪。">
						<Area value={look} placeholder="比如：十七八岁的少女，声音清亮，语速偏快，尾音微微上扬" onChange={setLook} />
					</Field>
					<Field label="试听时说的话" help="写一句它平时会说的，留空时由对方决定。">
						<Area rows={2} value={line} onChange={setLine} />
					</Field>
				</>
			)}
			<Field label="说哪种语言">
				<Choice
					value={language}
					options={LANGUAGES}
					onChange={(next) => {
						setLanguage(next);
						redo();
					}}
				/>
			</Field>
			<div className="flex flex-col gap-2">
				{way === "clone" ? (
					<Button disabled={!file} onClick={clone}>
						{sketches.length > 0 ? "再复刻一次" : "复刻出来听听"}
					</Button>
				) : (
					<Button
						disabled={look.trim().length < 3}
						onClick={async () => show(await api("POST", "voices/designs", { look, line, language }))}
					>
						{sketches.length > 0 ? "再来三个" : "做三个听听"}
					</Button>
				)}
				<Hint>每次生成按试听那句话的字数收费，保存不另外收费；同步到其他账号时，每个账号各收一次。</Hint>
			</div>
			{sketches.length > 0 && (
				<>
					<ul className="flex flex-col gap-2.5" aria-label="候选">
						{sketches.map((s, i) => (
							<li key={s.id} className="flex flex-wrap items-center gap-2.5">
								<div className="min-w-0 flex-1">
									<Voice src={s.voice} />
								</div>
								{sketches.length > 1 && (
									<button
										type="button"
										aria-pressed={s.id === picked}
										aria-label={`选第 ${i + 1} 个`}
										onClick={() => setPicked(s.id)}
										className="min-h-11 rounded-2xl bg-field px-4 font-cute transition-colors aria-pressed:bg-lemon"
									>
										{s.id === picked ? "选中了" : "选它"}
									</button>
								)}
							</li>
						))}
					</ul>
					<Field label="名字">
						<Text required value={about.name} onChange={(name) => setAbout({ ...about, name })} />
					</Field>
					<Field label="性别">
						<Choice value={about.gender} options={GENDERS} onChange={(gender) => setAbout({ ...about, gender })} />
					</Field>
					<Field label="说明">
						<Text value={about.note} placeholder="比如：温柔，语速偏慢" onChange={(note) => setAbout({ ...about, note })} />
					</Field>
				</>
			)}
		</Dialog>
	);
}
