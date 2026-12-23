import { useRef, useState } from "preact/hooks";
import { api, type Sticker, type StickerLibrary } from "./api.ts";
import { Button, Check, Dialog, Field, NumberInput, report, Text, toast, useLoad } from "./ui.tsx";

const TABS: [Sticker["status"], string][] = [
	["pending", "待审核"],
	["approved", "使用中"],
	["rejected", "已拒绝"],
];

export function StickersPage() {
	const [data, reload] = useLoad(() => api<StickerLibrary>("GET", "stickers"));
	const [tab, setTab] = useState<Sticker["status"]>("pending");
	const [editing, setEditing] = useState<Sticker | null>(null);
	const [progress, setProgress] = useState("");
	const files = useRef<HTMLInputElement>(null);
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
					<button key={id} type="button" aria-current={tab === id} onClick={() => setTab(id)}>
						{label} {data.stickers.filter((s) => s.status === id).length}
					</button>
				))}
			</nav>
			{shown.length === 0 && <p class="empty">这里还没有表情。</p>}
			<div class="stickers">
				{shown.map((s) => (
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
			<section class="fields">
				<h2>自动收集</h2>
				<Check
					label="收集群聊中出现的表情"
					value={settings.collect}
					onChange={(collect) => api("PUT", "sticker-settings", { ...settings, collect }).then(reload, report)}
				/>
				<Field label="收集数量上限" help="超出后淘汰最少使用的，你上传的和自带的不受影响。">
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
