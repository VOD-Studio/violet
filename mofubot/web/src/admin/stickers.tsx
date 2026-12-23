import { Check as CheckIcon, Pencil, Trash2, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Sticker, type StickerKit, type StickerLibrary } from "./api.ts";
import {
	Button,
	Check,
	Dialog,
	Empty,
	Field,
	FileButton,
	Hint,
	Loading,
	NumberInput,
	PageHeader,
	Panel,
	Problem,
	report,
	TabBar,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

const TABS: [Sticker["status"], string][] = [
	["pending", "待审核"],
	["approved", "使用中"],
	["rejected", "已拒绝"],
];

/** 大肥鱼原版表情，作者允许署名后非商业使用 */
const NEKOWHALE = "https://kiriyuki.com/meme/kit/nekowhale.json";

function KitPanel({ url, kit, onSave }: { url: string; kit: StickerKit; onSave: (url: string) => Promise<void> }) {
	const [value, setValue] = useState(url);
	useEffect(() => setValue(url), [url]);
	const state = kit.syncing
		? `正在同步 ${kit.done}/${kit.total || "…"}`
		: kit.error
			? "同步失败，稍后自动重试"
			: `已同步 ${kit.done} 张`;
	return (
		<Panel
			title="在线套组"
			hint="表情由作者托管，自动下载并保持最新。使用前请确认作者的授权，聊天窗口会显示署名。换掉或清空地址时，原套组的表情一起移除。"
		>
			{url && (
				<p role="status">
					{state}
					{kit.credit && (
						<>
							，作者：
							<a
								href={kit.credit.url}
								target="_blank"
								rel="noopener noreferrer"
								className="text-link underline underline-offset-4"
							>
								{kit.credit.title}
							</a>
						</>
					)}
				</p>
			)}
			{url && kit.error && <Problem>{kit.error}</Problem>}
			<Field label="套组地址" help="sticker-kit/1 格式的说明文件。">
				<Text value={value} onChange={setValue} />
			</Field>
			<div className="flex flex-wrap gap-2">
				<Button kind="primary" onClick={() => onSave(value)}>
					保存
				</Button>
				{url !== NEKOWHALE && <Button onClick={() => onSave(NEKOWHALE)}>使用大肥鱼原版（仅限非商业网站）</Button>}
			</div>
		</Panel>
	);
}

function CollectPanel({
	settings,
	onSave,
}: {
	settings: StickerLibrary["settings"];
	onSave: (v: StickerLibrary["settings"]) => Promise<void>;
}) {
	const [limit, setLimit] = useState(settings.max_collected);
	return (
		<Panel title="自动收集">
			<Check
				label="收集群聊中出现的表情"
				value={settings.collect}
				onChange={(collect) => {
					onSave({ ...settings, collect }).catch(report);
				}}
			/>
			<Field label="收集数量上限" help="超出后淘汰最少使用的，其他来源的不受影响。">
				<NumberInput value={limit} onChange={setLimit} />
			</Field>
			{limit !== settings.max_collected && (
				<Button kind="primary" className="self-start" onClick={() => onSave({ ...settings, max_collected: limit })}>
					保存
				</Button>
			)}
		</Panel>
	);
}

/** 每次多显示的张数，避免一次加载几百张动图 */
const PAGE = 60;

export function StickersPage() {
	const [limit, setLimit] = useState(PAGE);
	const [data, reload] = useLoad(() => api<StickerLibrary>("GET", "stickers"));
	const [chosen, setTab] = useState<Sticker["status"] | null>(null);
	const [editing, setEditing] = useState<Sticker | null>(null);
	const [progress, setProgress] = useState("");
	const syncing = data?.kit.syncing;
	useEffect(() => {
		if (!syncing) return;
		const timer = setInterval(reload, 3000);
		return () => clearInterval(timer);
	}, [syncing, reload]);
	if (!data) return <Loading />;
	const { settings } = data;
	const count = (status: Sticker["status"]) => data.stickers.filter((s) => s.status === status).length;
	const tab = chosen ?? (count("pending") > 0 ? "pending" : "approved");
	const shown = data.stickers.filter((s) => s.status === tab);
	const save = async (s: Sticker, patch: Partial<Sticker> = {}) => {
		await api("PUT", `stickers/${s.id}`, { ...s, ...patch });
		await reload();
	};
	const saveSettings = async (value: StickerLibrary["settings"]) => {
		await api("PUT", "sticker-settings", value);
		await reload();
	};
	const upload = async (list: File[]) => {
		let added = 0;
		for (const [i, file] of list.entries()) {
			setProgress(`正在处理 ${i + 1}/${list.length}`);
			try {
				if ((await api<{ created: boolean }>("POST", "stickers", file)).created) added++;
			} catch (error) {
				report(error);
			}
		}
		setProgress("");
		toast(added === list.length ? `已添加 ${added} 张` : `已添加 ${added} 张，其余重复或无法使用`);
		setTab("pending");
		await reload();
	};
	return (
		<>
			<PageHeader title="表情包">
				<FileButton
					kind="primary"
					icon={Upload}
					multiple
					accept="image/png,image/jpeg,image/webp,image/gif"
					disabled={progress !== ""}
					onFiles={upload}
				>
					{progress || "上传表情"}
				</FileButton>
			</PageHeader>
			<Hint>
				通过审核的表情才会发送，出现频率在“人设”里调整。
				{data.can_analyze ? "上传后自动识别画面与情绪。" : "没有配置能看图的模型，需要手动填写情绪。"}
			</Hint>
			<TabBar
				label="审核状态"
				value={tab}
				items={TABS.map(([id, label]) => [id, `${label} ${count(id)}`])}
				onChange={(next) => {
					setTab(next);
					setLimit(PAGE);
				}}
			/>
			{shown.length === 0 && <Empty>这里还没有表情。</Empty>}
			<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
				{shown.slice(0, limit).map((s) => {
					const name = s.description || "未命名表情";
					return (
						<li key={s.id} className="sticker flex min-w-0 flex-col gap-2 rounded-3xl bg-card p-3">
							<img
								src={`../v1/stickers/${s.id}`}
								alt={name}
								loading="lazy"
								className="aspect-square w-full rounded-2xl bg-white object-contain"
							/>
							<p className="line-clamp-1 font-medium">{s.emotions.join("、") || "还没有填写情绪"}</p>
							<p className="line-clamp-2 text-muted-foreground text-xs">{s.description}</p>
							{s.note && <Problem>{s.note}</Problem>}
							<div className="mt-auto flex flex-wrap gap-1.5">
								{s.status !== "approved" && (
									<Button
										kind="primary"
										icon={CheckIcon}
										label={`通过：${name}`}
										onClick={() =>
											s.emotions.length > 0 ? save(s, { status: "approved" }) : setEditing({ ...s, status: "approved" })
										}
									/>
								)}
								{s.status !== "rejected" && (
									<Button icon={X} label={`拒绝：${name}`} onClick={() => save(s, { status: "rejected" })} />
								)}
								<Button icon={Pencil} label={`编辑：${name}`} onClick={() => setEditing(s)} />
							</div>
						</li>
					);
				})}
			</ul>
			{shown.length > limit && (
				<Button className="self-center" onClick={() => setLimit(limit + PAGE)}>
					再显示 {Math.min(PAGE, shown.length - limit)} 张
				</Button>
			)}
			<KitPanel
				url={settings.kit}
				kit={data.kit}
				onSave={async (kit) => {
					await api("PUT", "sticker-settings", { ...settings, kit });
					toast(kit ? "已保存，正在后台下载" : "已停用在线套组");
					// 同步在后台开始，稍等再读取进度。
					await new Promise((done) => setTimeout(done, 800));
					await reload();
				}}
			/>
			<CollectPanel settings={settings} onSave={saveSettings} />
			{editing && (
				<StickerDialog
					value={editing}
					canAnalyze={data.can_analyze}
					onClose={() => setEditing(null)}
					onSave={save}
					onDeleted={reload}
				/>
			)}
		</>
	);
}

function StickerDialog({
	value,
	canAnalyze,
	onClose,
	onSave,
	onDeleted,
}: {
	value: Sticker;
	canAnalyze: boolean;
	onClose: () => void;
	onSave: (value: Sticker) => Promise<void>;
	onDeleted: () => Promise<void>;
}) {
	const [draft, setDraft] = useState(value);
	const [emotions, setEmotions] = useState(value.emotions.join("，"));
	return (
		<Dialog
			title="编辑表情"
			onClose={onClose}
			onSave={() =>
				onSave({
					...draft,
					emotions: emotions
						.split(/[，,、]/)
						.map((v) => v.trim())
						.filter(Boolean),
				})
			}
		>
			<img src={`../v1/stickers/${value.id}`} alt="" className="mx-auto max-h-56 rounded-2xl bg-white" />
			<Field label="情绪或场合" help="用逗号分隔，挑选表情时按它匹配。">
				<Text required value={emotions} onChange={setEmotions} />
			</Field>
			<Field label="画面说明">
				<Text value={draft.description} onChange={(description) => setDraft({ ...draft, description })} />
			</Field>
			<div className="flex flex-wrap gap-2">
				{canAnalyze && (
					<Button
						onClick={async () => {
							const next = await api<Sticker>("POST", `stickers/${value.id}/analyze`);
							setDraft({ ...next, status: draft.status });
							setEmotions(next.emotions.join("，"));
						}}
					>
						重新识别
					</Button>
				)}
				<Button
					kind="danger"
					icon={Trash2}
					confirm="删除这张表情？"
					onClick={async () => {
						await api("DELETE", `stickers/${value.id}`);
						onClose();
						await onDeleted();
					}}
				>
					删除
				</Button>
			</div>
		</Dialog>
	);
}
