import { useEffect, useRef, useState } from "preact/hooks";
import { api, type Sticker, type StickerKit, type StickerLibrary } from "./api.ts";
import { Button, Check, Dialog, Field, NumberInput, report, Text, toast, useLoad } from "./ui.tsx";

const TABS: [Sticker["status"], string][] = [
	["pending", "待审核"],
	["approved", "使用中"],
	["rejected", "已拒绝"],
];

/** 大肥鱼原版表情，作者允许署名后非商业使用 */
const NEKOWHALE = "https://kiriyuki.com/meme/kit/nekowhale.json";

function KitSection({ url, kit, onSave }: { url: string; kit: StickerKit; onSave: (url: string) => Promise<void> }) {
	const [value, setValue] = useState(url);
	useEffect(() => setValue(url), [url]);
	return (
		<section class="fields">
			<h2>在线套组</h2>
			<p class="hint">
				表情由作者托管，自动下载并保持最新。使用前请确认作者的授权，聊天窗口会显示署名。换掉或清空地址时，原套组的表情一起移除。
			</p>
			{url && (
				<p role="status">
					{kit.syncing
						? `正在同步 ${kit.done}/${kit.total || "…"}`
						: kit.error
							? "同步失败，稍后自动重试"
							: `已同步 ${kit.done} 张`}
					{kit.credit && (
						<>
							，作者：
							<a href={kit.credit.url} target="_blank" rel="noopener noreferrer">
								{kit.credit.title}
							</a>
						</>
					)}
				</p>
			)}
			{url && kit.error && <p class="error">{kit.error}</p>}
			<Field label="套组地址" help="sticker-kit/1 格式的说明文件。">
				<Text value={value} onChange={setValue} />
			</Field>
			<div class="row">
				<Button kind="primary" onClick={() => onSave(value)}>
					保存
				</Button>
				{url !== NEKOWHALE && <Button onClick={() => onSave(NEKOWHALE)}>使用大肥鱼原版（仅限非商业网站）</Button>}
			</div>
		</section>
	);
}

/** 每次多显示的张数，避免一次加载几百张动图 */
const PAGE = 60;

export function StickersPage() {
	const [limit, setLimit] = useState(PAGE);
	const [data, reload] = useLoad(() => api<StickerLibrary>("GET", "stickers"));
	const [tab, setTab] = useState<Sticker["status"]>("pending");
	const [editing, setEditing] = useState<Sticker | null>(null);
	const [progress, setProgress] = useState("");
	const files = useRef<HTMLInputElement>(null);
	const syncing = data?.kit.syncing;
	useEffect(() => {
		if (!syncing) return;
		const timer = setInterval(reload, 3000);
		return () => clearInterval(timer);
	}, [syncing, reload]);
	if (!data) return null;
	const { settings } = data;
	const shown = data.stickers.filter((s) => s.status === tab);
	const save = async (s: Sticker, patch: Partial<Sticker> = {}) => {
		await api("PUT", `stickers/${s.id}`, { ...s, ...patch });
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
			<header>
				<h1>表情包</h1>
				<Button kind="primary" onClick={() => files.current?.click()}>
					{progress || "上传表情"}
				</Button>
				<input
					ref={files}
					type="file"
					multiple
					hidden
					accept="image/png,image/jpeg,image/webp,image/gif"
					onChange={(e) => {
						const list = [...(e.currentTarget.files ?? [])];
						e.currentTarget.value = "";
						if (list.length > 0) void upload(list);
					}}
				/>
			</header>
			<p class="hint">
				通过审核的表情才会发送，出现频率在“人设”里调整。
				{data.can_analyze ? "上传后自动识别画面与情绪。" : "没有配置能看图的模型，需要手动填写情绪。"}
			</p>
			<nav class="tabs">
				{TABS.map(([id, label]) => (
					<button
						key={id}
						type="button"
						aria-current={tab === id}
						onClick={() => {
							setTab(id);
							setLimit(PAGE);
						}}
					>
						{label} {data.stickers.filter((s) => s.status === id).length}
					</button>
				))}
			</nav>
			{shown.length === 0 && <p class="empty">这里还没有表情。</p>}
			<div class="stickers">
				{shown.slice(0, limit).map((s) => (
					<section key={s.id}>
						<img src={`../v1/stickers/${s.id}`} alt={s.description || "未命名表情"} loading="lazy" />
						<p>{s.emotions.join("、") || "还没有填写情绪"}</p>
						<p class="hint clamp">{s.description}</p>
						{s.note && <p class="error">{s.note}</p>}
						<div class="row">
							{s.status !== "approved" && (
								<Button
									kind="primary"
									onClick={() =>
										s.emotions.length > 0 ? save(s, { status: "approved" }) : setEditing({ ...s, status: "approved" })
									}
								>
									通过
								</Button>
							)}
							{s.status !== "rejected" && <Button onClick={() => save(s, { status: "rejected" })}>拒绝</Button>}
							<Button onClick={() => setEditing(s)}>编辑</Button>
						</div>
					</section>
				))}
			</div>
			{shown.length > limit && (
				<Button onClick={() => setLimit(limit + PAGE)}>再显示 {Math.min(PAGE, shown.length - limit)} 张</Button>
			)}
			<KitSection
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
			<section class="fields">
				<h2>自动收集</h2>
				<Check
					label="收集群聊中出现的表情"
					value={settings.collect}
					onChange={(collect) => api("PUT", "sticker-settings", { ...settings, collect }).then(reload, report)}
				/>
				<Field label="收集数量上限" help="超出后淘汰最少使用的，其他来源的不受影响。">
					<NumberInput
						value={settings.max_collected}
						onChange={(max_collected) => api("PUT", "sticker-settings", { ...settings, max_collected }).then(reload, report)}
					/>
				</Field>
			</section>
			{editing && (
				<Dialog title="编辑表情" onClose={() => setEditing(null)} onSave={() => save(editing)}>
					<img class="preview" src={`../v1/stickers/${editing.id}`} alt="" />
					<Field label="情绪或场合" help="用逗号分隔，挑选表情时按它匹配。">
						<Text
							required
							value={editing.emotions.join("，")}
							onChange={(v) => setEditing({ ...editing, emotions: v.split(/[，,]/) })}
						/>
					</Field>
					<Field label="画面说明">
						<Text value={editing.description} onChange={(description) => setEditing({ ...editing, description })} />
					</Field>
					<div class="row">
						{data.can_analyze && (
							<Button
								onClick={async () =>
									setEditing({ ...(await api<Sticker>("POST", `stickers/${editing.id}/analyze`)), status: editing.status })
								}
							>
								重新识别
							</Button>
						)}
						<Button
							kind="danger"
							confirm="删除这张表情？"
							onClick={async () => {
								await api("DELETE", `stickers/${editing.id}`);
								setEditing(null);
								await reload();
							}}
						>
							删除
						</Button>
					</div>
				</Dialog>
			)}
		</>
	);
}
