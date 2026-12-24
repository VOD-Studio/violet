import { useState } from "react";
import { api, fileURL, type PersonaLibrary, type Song } from "./api.ts";
import { CoverQueue, MakeCover } from "./covers.tsx";
import { Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import {
	Button,
	Card,
	Check,
	Choice,
	Combo,
	Detail,
	Empty,
	Field,
	FileButton,
	Hint,
	Item,
	List,
	Mini,
	Page,
	report,
	Tag,
	Text,
	toast,
} from "./ui.tsx";
import { Voice } from "./voice.tsx";

/** 与服务端的上限一致，先在这里拦下，不白传一遍 */
const MAX_SIZE = 10 << 20;
const VERSIONS = ["原版", "抖音版", "副歌", "DJ 版", "伴奏版"];
/** 可以选的版本，用过的也列出来 */
const versionsOf = (songs: Song[]) => [...new Set([...VERSIONS, ...songs.map((s) => s.version).filter(Boolean)])];

/** 可以选的人设，键是编号 */
function usePersonas() {
	const { personas, default: own, presets } = useData<PersonaLibrary>("personas");
	return new Map([own, ...personas, ...presets].map((p) => [p.id, p.name]));
}

/** 管理员上传的歌曲成品，点到时直接发 */
export function SongsPage() {
	const { songs } = useData<{ songs: Song[] }>("songs");
	const personas = usePersonas();
	const [chosen, setChosen] = useState("");
	const [progress, setProgress] = useState("");
	const song = songs.find((s) => s.id === chosen) ?? songs[0];
	const upload = async (list: File[]) => {
		let added = 0;
		let last = "";
		for (const [i, file] of list.entries()) {
			setProgress(`${i + 1}/${list.length}`);
			try {
				if (file.size > MAX_SIZE) throw new Error(`${file.name} 超过 10 MB，WAV 可以先转成 MP3`);
				const result = await api<{ song: Song; created: boolean }>("POST", `songs?name=${encodeURIComponent(file.name)}`, file);
				if (result.created) added++;
				last = result.song.id;
			} catch (error) {
				report(error);
			}
		}
		setProgress("");
		if (last) toast(added === list.length ? `已添加 ${added} 首` : `已添加 ${added} 首，其余重复或无法使用`);
		await refresh();
		// 只传一首时接着填说明
		if (list.length === 1 && last) setChosen(last);
	};
	return (
		<Page
			title="歌单"
			badge={progress && <Hint>正在处理 {progress}</Hint>}
			actions={
				<>
					<MakeCover versions={versionsOf(songs)} />
					<FileButton kind="primary" icon="upload" multiple accept=".mp3,.wav,audio/mpeg,audio/wav" onFiles={upload}>
						上传成品
					</FileButton>
				</>
			}
		>
			<Columns className={cn(song && "lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]")}>
				<Column className="gap-5">
					<Hint>
						有人点到这里的歌时，直接把文件作为语音发出去，伴奏和唱法都是原来的，不花钱。点了这里没有的歌时，网站有原曲就去录一段放进来，没有就现编一首。
					</Hint>
					<CoverQueue personas={personas} />
					{songs.length === 0 ? (
						<Empty title="还没有歌">
							接上翻唱服务后，点“做翻唱”选一首原曲，就会用人设的声音唱出来。也可以上传做好的成品，MP3 或 WAV，每首最大 10
							MB。文件名写成“晴天（抖音版）.mp3”，歌名和版本会自动填好。
						</Empty>
					) : (
						<List label="歌曲">
							{songs.map((s) => (
								<Item
									key={s.id}
									media={<Icon name="song" size={38} className={cn(!s.enabled && "opacity-40")} />}
									title={s.title}
									hint={`${s.persona ? (personas.get(s.persona) ?? "已经删除的人设") : "谁都能唱"}，${s.uses > 0 ? `唱过 ${s.uses} 次` : "还没唱过"}`}
									end={
										<span className="flex shrink-0 gap-1.5">
											{!s.enabled && <Tag>已停用</Tag>}
											{s.version && (
												<Tag tone="lemon" className="max-w-28">
													<span className="truncate">{s.version}</span>
												</Tag>
											)}
										</span>
									}
									selected={s === song}
									onClick={() => setChosen(s.id)}
								/>
							))}
						</List>
					)}
				</Column>
				{song && (
					<Detail title={song.title} open={song.id === chosen} onClose={() => setChosen("")}>
						<Editor key={song.id} value={song} songs={songs} personas={personas} onDone={() => setChosen("")} />
					</Detail>
				)}
			</Columns>
		</Page>
	);
}

const split = (text: string) =>
	text
		.split(/[，,、]/)
		.map((v) => v.trim())
		.filter(Boolean);

function Editor({
	value,
	songs,
	personas,
	onDone,
}: {
	value: Song;
	songs: Song[];
	personas: Map<string, string>;
	onDone: () => void;
}) {
	const [draft, setDraft] = useState({ ...value, names: value.names.join("，") });
	const names = split(draft.names);
	const changed =
		draft.title !== value.title ||
		draft.version !== value.version ||
		draft.persona !== value.persona ||
		names.join() !== value.names.join();
	const save = (patch: Partial<Song>) => change("PUT", `songs/${value.id}`, { ...value, ...patch });
	return (
		<Card dotted tape>
			<Listen key={value.id} path={`songs/${value.id}/audio`} />
			<Field label="歌名">
				<Text required value={draft.title} onChange={(title) => setDraft({ ...draft, title })} />
			</Field>
			<Field label="版本" help="同一首歌有几个版本时，按对方要的那个发；没说就发最早加的。">
				<Combo
					value={draft.version}
					placeholder="比如：抖音版"
					options={versionsOf(songs).map((v) => ({ value: v, label: v }))}
					onChange={(version) => setDraft({ ...draft, version })}
				/>
			</Field>
			<Field label="别的叫法" help="用逗号分开，这样点也找得到。">
				<Text value={draft.names} onChange={(names) => setDraft({ ...draft, names })} />
			</Field>
			<Field label="用谁的声音唱的" help="选了以后，只有这个人设当值时才会唱。">
				<Choice
					value={draft.persona}
					options={[
						{ value: "", label: "谁都能唱" },
						...[...personas].map(([value, label]) => ({ value, label })),
						...(draft.persona && !personas.has(draft.persona) ? [{ value: draft.persona, label: "已经删除的人设" }] : []),
					]}
					onChange={(persona) => setDraft({ ...draft, persona })}
				/>
			</Field>
			<Check label="可以点这首" value={value.enabled} onChange={(enabled) => save({ enabled })} />
			<div className="flex gap-2.5 [&>button:not(:first-child)]:flex-1">
				<Mini
					icon="trash"
					label="删除"
					confirm={`删除“${value.title}”？`}
					className="bg-paper"
					onClick={async () => {
						await change("DELETE", `songs/${value.id}`);
						onDone();
					}}
				/>
				<Button
					kind="primary"
					disabled={!changed}
					onClick={() => save({ title: draft.title, version: draft.version, persona: draft.persona, names })}
				>
					保存
				</Button>
			</div>
		</Card>
	);
}

/** 试听。一份声音可能有几 MB，点了才下载 */
export function Listen({ path }: { path: string }) {
	const [src, setSrc] = useState("");
	return (
		// 换成播放器时高度不变
		<div className="grid min-h-19 items-center">
			{src ? (
				<Voice src={src} autoPlay />
			) : (
				<Button icon="song" onClick={async () => setSrc(await fileURL(path))}>
					听一听
				</Button>
			)}
		</div>
	);
}
