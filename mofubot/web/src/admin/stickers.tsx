import { useState } from "react";
import { api, type Sticker, type StickerLibrary } from "./api.ts";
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
	toast,
	toneAt,
	useSettled,
} from "./ui.tsx";

const TABS: [Sticker["status"], string][] = [
	["pending", "待审核"],
	["approved", "使用中"],
	["rejected", "不用的"],
];

/** 大肥鱼原版表情，作者允许署名后非商业使用 */
const NEKOWHALE = "https://kiriyuki.com/meme/kit/nekowhale.json";

/** 每次多显示的张数，避免一次加载几百张动图 */
const PAGE = 60;

const nameOf = (s: Sticker) => s.emotions.join("，") || s.description || "没写什么时候发";

export function StickersPage() {
	const data = useData<StickerLibrary>("stickers", ({ kit }) => kit.syncing && 3000);
	const [limit, setLimit] = useState(PAGE);
	const [picked, setPicked] = useState<Sticker["status"] | null>(null);
	const [chosen, setChosen] = useState("");
	const [progress, setProgress] = useState("");
	const count = (status: Sticker["status"]) => data.stickers.filter((s) => s.status === status).length;
	const tab = picked ?? (count("pending") > 0 ? "pending" : "approved");
	const shown = data.stickers.filter((s) => s.status === tab);
	const sticker = shown.find((s) => s.id === chosen) ?? shown[0];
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
	return (
		<Page
			title="表情包"
			badge={progress && <Hint>正在处理 {progress}</Hint>}
			actions={
				<FileButton kind="primary" icon="upload" multiple accept="image/png,image/jpeg,image/webp,image/gif" onFiles={upload}>
					上传表情
				</FileButton>
			}
		>
			<Columns className="lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
				<Column className="gap-5">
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
						<Empty>{data.stickers.length === 0 ? "上传几张，或者用下面的在线套组。" : "这里没有表情。"}</Empty>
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
									<img src={`../v1/stickers/${s.id}`} alt="" loading="lazy" className="wiggle size-22 object-contain" />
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
					<div className="mt-auto grid grid-cols-1 gap-4 xl:grid-cols-2">
						<Kit data={data} />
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

function Kit({ data: { settings, kit } }: { data: StickerLibrary }) {
	const [editing, setEditing] = useState<string | null>(null);
	const save = async (url: string) => {
		await change("PUT", "sticker-settings", { ...settings, kit: url });
		// 同步在后台开始，稍等再读取进度
		await new Promise((done) => setTimeout(done, 800));
		await refresh();
	};
	const state = kit.syncing
		? `正在同步 ${kit.done}/${kit.total || "…"}`
		: kit.error
			? "同步失败，稍后自动重试"
			: `${kit.done} 张，已经同步`;
	return (
		<Card
			tone="sky"
			icon="sticker"
			title={settings.kit === NEKOWHALE ? "大肥鱼原版套组" : (kit.credit?.title ?? "在线套组")}
			hint={<span role="status">{settings.kit ? state : "还没有用"}</span>}
			actions={<Mini icon="edit" label="换套组" onClick={() => setEditing(settings.kit)} />}
		>
			{settings.kit ? (
				<p className="text-mut text-sm">
					作者授权非商用，聊天窗口会带上署名
					{kit.credit && (
						<>
							：
							<a
								href={kit.credit.url}
								target="_blank"
								rel="noopener noreferrer"
								className="rounded-md underline underline-offset-4"
							>
								{kit.credit.title}
							</a>
						</>
					)}
					。
				</p>
			) : (
				<Button className="h-auto min-h-11 whitespace-normal py-2 leading-tight" onClick={() => save(NEKOWHALE)}>
					用大肥鱼原版（仅限非商业网站）
				</Button>
			)}
			{settings.kit && kit.error && <Problem>{kit.error}</Problem>}
			{editing !== null && (
				<Dialog title="在线套组" onClose={() => setEditing(null)} onSave={() => save(editing.trim())}>
					<Hint>表情由作者托管，自动下载并保持最新。用之前请确认作者的授权。换掉或清空地址时，原套组的表情一起移除。</Hint>
					<Field label="套组地址" help="sticker-kit/1 格式的说明文件，留空表示不用。">
						<Text type="url" value={editing} onChange={setEditing} />
					</Field>
					{editing !== NEKOWHALE && (
						<Button onClick={() => setEditing(NEKOWHALE)}>
							<Icon name="sticker" size={22} />
							填大肥鱼原版的地址（仅限非商业网站）
						</Button>
					)}
				</Dialog>
			)}
		</Card>
	);
}

function Collect({ settings }: { settings: StickerLibrary["settings"] }) {
	const save = (patch: Partial<StickerLibrary["settings"]>) =>
		amend<StickerLibrary>("stickers", (now) => ({ ...now.settings, ...patch }), "sticker-settings");
	const [limit, setLimit] = useSettled((max_collected: number) => save({ max_collected }));
	return (
		<Card tone="pink" className="gap-1!">
			<Check label="收集群里的表情" value={settings.collect} onChange={(collect) => save({ collect })} />
			<Count label="最多收集" step={10} value={limit ?? settings.max_collected} onChange={setLimit} />
			<Hint>放满后先丢掉最少用的，自己上传的不受影响。</Hint>
		</Card>
	);
}
