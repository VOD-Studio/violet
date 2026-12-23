import { useState } from "preact/hooks";
import { Avatar } from "../shared/Avatar.tsx";
import { api, type Persona, type PersonaLibrary } from "./api.ts";
import { Area, Button, Dialog, Field, lines, NumberInput, Text, toast, useLoad } from "./ui.tsx";

export function readImage(file: File, limit: number): Promise<string> {
	return new Promise((resolve, reject) => {
		if (file.size > limit) return reject(new Error(`图片不能超过 ${Math.round(limit / 1024)} KB`));
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

export function PersonasPage() {
	const [data, reload] = useLoad(() => api<PersonaLibrary>("GET", "personas"));
	const [editing, setEditing] = useState<Persona | null>(null);
	if (!data) return null;
	const patch = (value: Partial<Persona>) => editing && setEditing({ ...editing, ...value });
	return (
		<>
			<header>
				<h1>人设</h1>
				<Button kind="primary" onClick={() => setEditing({ ...data.default, id: "" })}>
					新建人设
				</Button>
			</header>
			<p class="hint">在“网站”中为每个网站选择人设，内置的可以直接选用。想改动时先复制一份。</p>
			{data.personas.map((p) => (
				<section key={p.id} class="row">
					<span class="face">
						<Avatar src={p.avatar} name={p.name} />
					</span>
					<div class="grow">
						<h2>{p.name}</h2>
						<p class="hint clamp">{p.identity}</p>
					</div>
					<Button onClick={() => setEditing(p)}>编辑</Button>
					<Button onClick={() => setEditing({ ...p, id: "", name: `${p.name} 副本` })}>复制</Button>
					<Button
						kind="danger"
						confirm={`删除人设“${p.name}”？使用它的网站会改用内置人设。`}
						onClick={async () => {
							await api("DELETE", `personas/${p.id}`);
							await reload();
						}}
					>
						删除
					</Button>
				</section>
			))}
			<h2>内置人设</h2>
			{[data.default, ...data.presets].map((p) => (
				<section key={p.id} class="row">
					<span class="face">
						<Avatar src={p.avatar} name={p.name} />
					</span>
					<div class="grow">
						<h2>{p.name}</h2>
						<p class="hint clamp">{p.identity}</p>
					</div>
					<Button onClick={() => setEditing({ ...p, id: "" })}>复制后编辑</Button>
				</section>
			))}
			{editing && (
				<Dialog
					title={editing.id ? "编辑人设" : "新建人设"}
					onClose={() => setEditing(null)}
					onSave={async () => {
						await api("PUT", "personas", editing);
						await reload();
					}}
				>
					<div class="row">
						<span class="face large">
							<Avatar src={editing.avatar} name={editing.name} />
						</span>
						<Field label="头像" help="PNG、JPEG、WebP 或 GIF，不超过 500 KB。">
							<input
								type="file"
								accept="image/png,image/jpeg,image/webp,image/gif"
								onChange={async (e) => {
									const file = e.currentTarget.files?.[0];
									if (!file) return;
									try {
										patch({ avatar: await readImage(file, 500 << 10) });
									} catch (error) {
										toast((error as Error).message, true);
									}
								}}
							/>
						</Field>
						{editing.avatar && <Button onClick={() => patch({ avatar: "" })}>使用默认头像</Button>}
					</div>
					<Field label="名字">
						<Text required value={editing.name} onChange={(name) => patch({ name })} />
					</Field>
					<Field label="别名" help="每行一个。群聊里被这样称呼时也会回应。">
						<Area rows={2} value={lines.from(editing.aliases)} onChange={(v) => patch({ aliases: v.split("\n") })} />
					</Field>
					<Field label="身份与性格">
						<Area rows={6} value={editing.identity} onChange={(identity) => patch({ identity })} />
					</Field>
					<Field label="说话方式">
						<Area rows={4} value={editing.style} onChange={(style) => patch({ style })} />
					</Field>
					<Field label="边界" help="不谈论或不做的事。">
						<Area rows={2} value={editing.boundaries ?? ""} onChange={(boundaries) => patch({ boundaries })} />
					</Field>
					<Field label="随机状态" help="每行一个，按概率出现，让表达不总是一个样。">
						<Area rows={3} value={lines.from(editing.states)} onChange={(v) => patch({ states: v.split("\n") })} />
					</Field>
					<Field label="状态出现概率" help="0 到 1。">
						<NumberInput step={0.05} value={editing.state_chance ?? 0} onChange={(state_chance) => patch({ state_chance })} />
					</Field>
					<Field label="发表情的概率" help="0 到 1。表情在“表情包”里管理。">
						<NumberInput
							step={0.05}
							value={editing.sticker_chance ?? 0}
							onChange={(sticker_chance) => patch({ sticker_chance })}
						/>
					</Field>
					<Field label="开场白">
						<Area rows={2} value={editing.greeting} onChange={(greeting) => patch({ greeting })} />
					</Field>
					<Field label="推荐问题" help="每行一个，最多 6 个。">
						<Area rows={3} value={lines.from(editing.suggestions)} onChange={(v) => patch({ suggestions: v.split("\n") })} />
					</Field>
				</Dialog>
			)}
		</>
	);
}
