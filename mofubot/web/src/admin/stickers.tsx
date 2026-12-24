import { type ReactNode, useState } from "react";
import { api, type LocalStickerPack, type Sticker, type StickerKit, type StickerLibrary } from "./api.ts";
import { Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { amend, change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import {
	Area,
	Button,
	Card,
	Check,
	Count,
	Detail,
	Dialog,
	Empty,
	Field,
	FileButton,
	Hint,
	Mini,
	Page,
	Problem,
	pickTone,
	report,
	Seg,
	Text,
	Toggle,
	toast,
	toneAt,
	useSettled,
} from "./ui.tsx";

const TABS: [Sticker["status"], string][] = [
	["pending", "待审核"],
	["approved", "使用中"],
	["rejected", "不用的"],
];

interface KitPreset {
	label: string;
	note: string;
	url: string;
}

/** 社区常见套组，均为非商业二创，不默认启用 */
const PRESET_GROUPS: { title: string; items: KitPreset[] }[] = [
	{
		title: "大肥鱼（DeepSeek）",
		items: [
			{
				label: "大肥鱼原版",
				note: "动态表情 · 含 GPT 娘",
				url: "https://kiriyuki.com/meme/kit/nekowhale.json",
			},
			{
				label: "蓝色大肥鱼档案馆",
				note: "395 张 · 含多模型角色",
				url: "https://fisharchive.cc/stickers/index.json",
			},
			{
				label: "DeepSeek 酱语录",
				note: "128 张 · 带台词梗图",
				url: "https://raw.githubusercontent.com/yyh-001/dsh-meme-packs/main/manifests/deepseek-chan.json",
			},
			{
				label: "蓝色大肥鱼动图",
				note: "157 张 · 动态 GIF",
				url: "https://github.com/anka-afk/blue-fat-fish-meme-pack",
			},
		],
	},
	{
		title: "克劳德（Claude）",
		items: [
			{
				label: "克劳德大小姐 Q 版",
				note: "115 张 · 透明底 PNG",
				url: "https://github.com/opsCar/claude-daxiaojie-assets/tree/main/chibi-reply-480",
			},
			{
				label: "Claude 像素风",
				note: "18 张 · Q 版像素",
				url: "https://github.com/xeabie/claude-pixel-fanart",
			},
			{
				label: "Clawd 小螃蟹",
				note: "像素动态 GIF",
				url: "https://github.com/afspies/ClawdMoji/tree/main/emoji",
			},
		],
	},
	{
		title: "其他模型",
		items: [
			{
				label: "Gemini 猫猫娘",
				note: "166 张 · 动态 GIF",
				url: "https://github.com/YuAiXi0914/gemini-catgirl-stickers",
			},
			{
				label: "小 Gemini",
				note: "100 张 · 透明底 PNG",
				url: "https://github.com/2112323w/little-gemini-stickers/tree/main/stickers",
			},
			{
				label: "双子星娘 Q 版",
				note: "25 张 · 压缩包",
				url: "https://github.com/yyh-001/dsh-meme-packs/releases/download/gemini-chibi-v1.0.0/gemini-chibi-v1.0.0.zip",
			},
			{
				label: "AI 娘化合集",
				note: "27 张 · GPT / Claude / DeepSeek",
				url: "https://github.com/yyh-001/dsh-meme-packs/releases/download/pack-mwlrubqa-v1.0.1/pack-mwlrubqa-v1.0.1.zip",
			},
			{
				label: "四 AI 日常 · ChatGPT",
				note: "高清透明 PNG 分包",
				url: "https://github.com/aa0398627ms-boop/ai-chibi-stickers/releases/download/v1.0.0/chatgpt-01.zip",
			},
			{
				label: "四 AI 日常 · Claude",
				note: "高清透明 PNG 分包",
				url: "https://github.com/aa0398627ms-boop/ai-chibi-stickers/releases/download/v1.0.0/claude-01.zip",
			},
			{
				label: "四 AI 日常 · DeepSeek",
				note: "高清透明 PNG 分包",
				url: "https://github.com/aa0398627ms-boop/ai-chibi-stickers/releases/download/v1.0.0/deepseek-01.zip",
			},
			{
				label: "四 AI 日常 · Gemini",
				note: "高清透明 PNG 分包",
				url: "https://github.com/aa0398627ms-boop/ai-chibi-stickers/releases/download/v1.0.0/gemini-01.zip",
			},
		],
	},
];

/** 每次多显示的张数，避免一次加载几百张动图 */
const PAGE = 60;

const nameOf = (s: Sticker) => s.emotions.join("，") || s.description || "没写什么时候发";

export function StickersPage() {
	const data = useData<StickerLibrary>("stickers", ({ kits }) => kits.some((k) => k.syncing) && 3000);
	const [limit, setLimit] = useState(PAGE);
	const [picked, setPicked] = useState<Sticker["status"] | null>(null);
	const [group, setGroup] = useState("");
	const [chosen, setChosen] = useState("");
	const [progress, setProgress] = useState("");
	const { off } = data.settings;
	// 组被移除或清空后回到全部
	const only = data.stickers.some((s) => s.groups.includes(group)) ? group : "";
	const listed = only ? data.stickers.filter((s) => s.groups.includes(only)) : data.stickers;
	const count = (status: Sticker["status"]) => listed.filter((s) => s.status === status).length;
	const tab = picked ?? (count("pending") > 0 ? "pending" : "approved");
	const shown = listed.filter((s) => s.status === tab);
	const sticker = shown.find((s) => s.id === chosen) ?? shown[0];
	/** 所在的组都停用了 */
	const unused = (s: Sticker) => s.groups.length > 0 && s.groups.every((id) => off.includes(id));
	const upload = async (list: File[]) => {
		let added = 0;
		for (const [i, file] of list.entries()) {
			setProgress(`${i + 1}/${list.length}`);
			try {
				if ((await api<{ created: boolean }>("POST", "stickers", file)).created) added++;
			} catch (error) {
				report(error);
			}
		}
		setProgress("");
		toast(added === list.length ? `已添加 ${added} 张` : `已添加 ${added} 张，其余重复或无法使用`);
		setPicked("pending");
		await refresh();
	};
	const importZip = async (list: File[]) => {
		let added = 0;
		let lastPack = "";
		for (const [i, file] of list.entries()) {
			setProgress(`${i + 1}/${list.length}`);
			try {
				const res = await api<{ pack: LocalStickerPack; added: number }>(
					"POST",
					`sticker-packs?name=${encodeURIComponent(file.name)}`,
					file,
				);
				added += res.added;
				lastPack = res.pack.id;
			} catch (error) {
				report(error);
			}
		}
		setProgress("");
		if (added > 0) {
			toast(`已导入 ${added} 张表情`);
			if (lastPack) setGroup(lastPack);
			setPicked(null);
		}
		await refresh();
	};
	return (
		<Page
			title="表情包"
			badge={progress && <Hint>正在处理 {progress}</Hint>}
			actions={
				<div className="flex flex-wrap gap-2">
					<FileButton icon="upload" multiple accept=".zip,application/zip" onFiles={importZip}>
						导入压缩包
					</FileButton>
					<FileButton kind="primary" icon="upload" multiple accept="image/png,image/jpeg,image/webp,image/gif" onFiles={upload}>
						上传表情
					</FileButton>
				</div>
			}
		>
			<Columns className="lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
				<Column className="gap-5">
					<Groups
						data={data}
						only={only}
						onOnly={(id) => {
							setGroup(id);
							setPicked(null);
							setLimit(PAGE);
						}}
					/>
					<Seg
						label="状态"
						className="self-start"
						value={tab}
						items={TABS.map(([id, label]) => [id, `${label} ${count(id)}`])}
						onChange={(next) => {
							setPicked(next);
							setLimit(PAGE);
						}}
					/>
					{shown.length === 0 && (
						<Empty>{data.stickers.length === 0 ? "上传几张，或者添加在线套组的链接。" : "这里没有表情。"}</Empty>
					)}
					<ul className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3.5 pt-2">
						{shown.slice(0, limit).map((s, i) => (
							<li key={s.id}>
								<button
									type="button"
									aria-pressed={s === sticker}
									onClick={() => setChosen(s.id)}
									className={cn(
										"flex h-37 w-full flex-col items-center justify-between rounded-[28px] px-3 pt-4 pb-3",
										pickTone(toneAt(i), s === sticker),
									)}
								>
									<img
										src={`../v1/stickers/${s.id}`}
										alt=""
										loading="lazy"
										className={cn("wiggle size-22 object-contain", unused(s) && "opacity-40")}
									/>
									<span className="max-w-full truncate text-sm">{nameOf(s)}</span>
								</button>
							</li>
						))}
					</ul>
					{shown.length > limit && (
						<Button className="self-center" onClick={() => setLimit(limit + PAGE)}>
							再显示 {Math.min(PAGE, shown.length - limit)} 张
						</Button>
					)}
					<div className="mt-auto">
						<Collect settings={data.settings} />
					</div>
				</Column>
				{sticker && (
					<Detail title={nameOf(sticker)} open={sticker.id === chosen} onClose={() => setChosen("")}>
						<Editor key={sticker.id} value={sticker} canAnalyze={data.can_analyze} onDone={() => setChosen("")} />
					</Detail>
				)}
			</Columns>
		</Page>
	);
}

function Editor({ value, canAnalyze, onDone }: { value: Sticker; canAnalyze: boolean; onDone: () => void }) {
	const [emotions, setEmotions] = useState(value.emotions.join("，"));
	const [description, setDescription] = useState(value.description);
	const list = emotions
		.split(/[，,、]/)
		.map((v) => v.trim())
		.filter(Boolean);
	const changed = description !== value.description || list.join() !== value.emotions.join();
	const save = async (status: Sticker["status"]) => {
		if (status === "approved" && list.length === 0) throw new Error("先写上什么时候发，它才知道怎么挑");
		await change("PUT", `stickers/${value.id}`, { ...value, description, emotions: list, status });
		if (status !== value.status) onDone();
	};
	return (
		<Card dotted tape>
			<img
				src={`../v1/stickers/${value.id}`}
				alt={value.description || "表情"}
				className="mx-auto h-56 max-w-full rounded-3xl object-contain py-2"
			/>
			{value.note && <Problem>{value.note}</Problem>}
			<Field label="什么时候发" help="用逗号分开，挑表情时按它找。">
				<Text value={emotions} onChange={setEmotions} />
			</Field>
			<Field label="画的是什么">
				<Area rows={2} value={description} onChange={setDescription} />
			</Field>
			{canAnalyze ? (
				<Button
					onClick={async () => {
						const next = await api<Sticker>("POST", `stickers/${value.id}/analyze`);
						setEmotions(next.emotions.join("，"));
						setDescription(next.description);
					}}
				>
					重新识别
				</Button>
			) : (
				<Hint>没有能看图的模型，要自己写。</Hint>
			)}
			<div className="flex gap-2.5 [&>button:not(:first-child)]:flex-1">
				<Mini
					icon="trash"
					label="删除"
					confirm="删除这张表情？"
					className="bg-paper"
					onClick={async () => {
						await change("DELETE", `stickers/${value.id}`);
						onDone();
					}}
				/>
				{value.status !== "rejected" && <Button onClick={() => save("rejected")}>不用</Button>}
				{value.status === "approved" ? (
					<Button kind="primary" disabled={!changed} onClick={() => save("approved")}>
						保存
					</Button>
				) : (
					<Button kind="primary" onClick={() => save("approved")}>
						通过
					</Button>
				)}
			</div>
		</Card>
	);
}

/** 改表情库的设置，只改动 edit 给出的部分 */
const configure = (edit: (now: StickerLibrary) => Partial<StickerLibrary["settings"]>) =>
	amend<StickerLibrary>("stickers", (now) => ({ ...now.settings, ...edit(now) }), "sticker-settings");

/** 不在套组里的分组，没有表情的不列出 */
const OWN: [string, string][] = [
	["builtin", "自带的"],
	["upload", "自己上传的"],
	["chat", "群里收集的"],
];

const progressOf = (kit: StickerKit) =>
	kit.syncing ? (kit.total ? `正在下载 ${kit.done}/${kit.total}` : "正在读取") : kit.error ? "同步失败，稍后自动重试" : "";

/** 表情包组：逐组启用或停用，点名称只看那一组 */
function Groups({ data, only, onOnly }: { data: StickerLibrary; only: string; onOnly: (id: string) => void }) {
	const [adding, setAdding] = useState<string | null>(null);
	const { kits, packs = [], settings, stickers } = data;
	const inGroup = (id: string) => stickers.filter((s) => s.groups.includes(id));
	const own = OWN.filter(([id]) => stickers.some((s) => s.groups.includes(id)));
	const all = [...own.map(([id]) => id), ...packs.map((p) => p.id), ...kits.flatMap((k) => k.packs.map((p) => p.id))];
	const on = all.filter((id) => !settings.off.includes(id)).length;
	const add = async (text: string) => {
		const urls = text.split(/\s+/).filter(Boolean);
		await configure((now) => ({ kits: [...now.settings.kits, ...urls] }));
	};
	const togglePreset = (url: string) => {
		setAdding((prev) => {
			const lines = (prev ?? "").split(/\s+/).filter(Boolean);
			const next = lines.includes(url) ? lines.filter((v) => v !== url) : [...lines, url];
			return next.join("\n");
		});
	};
	const row = (id: string, title: string, extra?: ReactNode) => {
		const list = inGroup(id);
		const cover = list.find((s) => s.status === "approved") ?? list[0];
		return (
			<li key={id} className="flex min-w-0 items-center gap-2">
				<button
					type="button"
					aria-pressed={only === id}
					onClick={() => onOnly(only === id ? "" : id)}
					className={cn(
						"flex min-w-0 flex-1 items-center gap-3 rounded-3xl p-2 text-left",
						only === id ? "bg-sky-deep" : "hover:bg-paper",
					)}
				>
					{cover ? (
						<img src={`../v1/stickers/${cover.id}`} alt="" loading="lazy" className="size-11 shrink-0 object-contain" />
					) : (
						<Icon name="sticker" size={44} />
					)}
					<span className="min-w-0">
						<span className="block truncate">{title}</span>
						<span className="block text-mut text-sm">{list.length} 张</span>
					</span>
				</button>
				{extra}
				<Toggle
					value={!settings.off.includes(id)}
					onChange={(use) =>
						configure((now) => ({ off: use ? now.settings.off.filter((v) => v !== id) : [...now.settings.off, id] }))
					}
					aria-label={`启用 ${title}`}
				/>
			</li>
		);
	};
	const grid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-2";
	const pendingLines = (adding ?? "").split(/\s+/).filter(Boolean);
	return (
		<Card
			tone="sky"
			icon="sticker"
			title="表情包组"
			hint={on ? `启用 ${on} 组，点名称筛选` : "都停用了，它不会发表情"}
			actions={<Mini icon="add" label="添加链接" onClick={() => setAdding("")} />}
		>
			{all.length > 1 && (
				<Check label="全部启用" value={on === all.length} onChange={(use) => configure(() => ({ off: use ? [] : all }))} />
			)}
			{own.length > 0 && <ul className={grid}>{own.map(([id, title]) => row(id, title))}</ul>}
			{packs.length > 0 && (
				<ul className={grid}>
					{packs.map((p) =>
						row(
							p.id,
							p.title,
							<Mini
								icon="trash"
								label="移除分组"
								confirm="移除这个表情包组？里面的表情会一起删掉。"
								onClick={() => change("DELETE", `sticker-packs/${p.id}`)}
							/>,
						),
					)}
				</ul>
			)}
			{kits.map((kit) => (
				<section key={kit.url} className="flex min-w-0 flex-col gap-2">
					<div className="flex min-h-11 items-center gap-3">
						<p className="min-w-0 flex-1 truncate text-mut text-sm">
							<a
								href={kit.credit?.url ?? kit.url}
								target="_blank"
								rel="noopener noreferrer"
								className="rounded-md underline underline-offset-4"
							>
								{kit.credit?.title ?? new URL(kit.url).host}
							</a>
							<span role="status" className="ml-2.5">
								{progressOf(kit)}
							</span>
						</p>
						<Mini
							icon="trash"
							label="移除套组"
							confirm="移除这个套组？它的表情会一起删掉。"
							onClick={() => configure((now) => ({ kits: now.settings.kits.filter((v) => v !== kit.url) }))}
						/>
					</div>
					{kit.error && <Problem>{kit.error}</Problem>}
					{kit.packs.length > 0 && <ul className={grid}>{kit.packs.map((p) => row(p.id, p.title))}</ul>}
				</section>
			))}
			{adding !== null && (
				<Dialog title="添加在线套组" saveLabel="添加" onClose={() => setAdding(null)} onSave={() => add(adding)}>
					<Hint>表情由作者托管，自动下载并保持最新，聊天窗口会带上署名。用之前请确认作者的授权。</Hint>
					<Field label="套组地址" help="支持 sticker-kit/1、表情清单 JSON、GitHub 仓库或子目录，以及 .zip 压缩包链接，一行一个。">
						<Area rows={3} value={adding} onChange={setAdding} />
					</Field>
					<section className="flex flex-col gap-3">
						<Hint>以下均为社区非商业二创，点一下填入或取消：</Hint>
						{PRESET_GROUPS.map((cat) => (
							<div key={cat.title} className="flex flex-col gap-1.5">
								<p className="text-mut text-sm">{cat.title}</p>
								<ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
									{cat.items.map((item) => {
										const installed = settings.kits.includes(item.url);
										const picked = pendingLines.includes(item.url);
										return (
											<li key={item.url}>
												<button
													type="button"
													disabled={installed}
													aria-pressed={picked}
													onClick={() => togglePreset(item.url)}
													className={cn(
														"flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left transition-colors",
														installed ? "bg-paper/60 opacity-50" : picked ? "bg-sky-deep" : "bg-paper hover:bg-sky/60",
													)}
												>
													<Icon name="sticker" size={24} />
													<span className="min-w-0 flex-1">
														<span className="block truncate text-sm">{item.label}</span>
														<span className="block truncate text-mut text-xs">{installed ? "已添加" : item.note}</span>
													</span>
												</button>
											</li>
										);
									})}
								</ul>
							</div>
						))}
					</section>
				</Dialog>
			)}
		</Card>
	);
}

function Collect({ settings }: { settings: StickerLibrary["settings"] }) {
	const save = (patch: Partial<StickerLibrary["settings"]>) => configure(() => patch);
	const [limit, setLimit] = useSettled((max_collected: number) => save({ max_collected }));
	return (
		<Card tone="pink" className="gap-1!">
			<Check label="收集群里的表情" value={settings.collect} onChange={(collect) => save({ collect })} />
			<Count label="最多收集" step={10} value={limit ?? settings.max_collected} onChange={setLimit} />
			<Hint>放满后先丢掉最少用的，自己上传的不受影响。</Hint>
		</Card>
	);
}
