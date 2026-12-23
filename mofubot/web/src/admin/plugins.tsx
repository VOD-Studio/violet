import { useEffect, useRef, useState } from "preact/hooks";
import { api, type Plugin, type PluginField, type PluginSettings, type Site } from "./api.ts";
import { Button, Check, Dialog, Field, NumberInput, Text, toast, useLoad } from "./ui.tsx";

const STATE: Record<Plugin["state"], string> = { stopped: "已停用", starting: "启动中", running: "运行中", failed: "启动失败" };
const ACCESS: [string, string][] = [
	["all", "所有人"],
	["users", "登录用户"],
	["admins", "网站管理员"],
];

function ConfigInput({
	field,
	value,
	saved,
	onChange,
}: {
	field: PluginField;
	value: string | number | boolean | undefined;
	saved: boolean;
	onChange: (value: string | number | boolean) => void;
}) {
	const current = value ?? field.default;
	if (field.type === "boolean") return <Check label={field.label} value={Boolean(current)} onChange={onChange} />;
	return (
		<Field label={field.required ? `${field.label}（必填）` : field.label} help={field.help}>
			{field.type === "number" ? (
				<NumberInput step={0.01} value={Number(current ?? 0)} onChange={onChange} />
			) : field.type === "select" ? (
				<select value={String(current ?? "")} onChange={(e) => onChange(e.currentTarget.value)}>
					{!field.required && <option value="">未选择</option>}
					{(field.options ?? []).map((o) => (
						<option key={o} value={o}>
							{o}
						</option>
					))}
				</select>
			) : (
				<Text
					type={field.type === "secret" ? "password" : "text"}
					value={String(current ?? "")}
					placeholder={saved ? "已保存，留空表示不修改，填 - 清除" : ""}
					onChange={onChange}
				/>
			)}
		</Field>
	);
}

function Logs({ id }: { id: string }) {
	const [data, reload] = useLoad(() => api<{ lines: string[] }>("GET", `plugins/${id}/logs`), id);
	return (
		<>
			<Button onClick={reload}>刷新日志</Button>
			<pre class="logs">{data?.lines.join("\n") || "还没有日志。"}</pre>
		</>
	);
}

function capabilities({ capabilities: c }: Plugin) {
	return [
		...(c.tools ?? []).map((t) => `${t.title || t.name}${t.read_only ? "" : "（需确认）"}`),
		...(c.commands ?? []).map((v) => `/${v.name}`),
		...(c.models ?? []).map((m) => `模型：${m.label}`),
	].join("，");
}

export function PluginsPage() {
	const [data, reload] = useLoad(async () => {
		const [{ plugins }, { sites }] = await Promise.all([
			api<{ plugins: Plugin[] }>("GET", "plugins"),
			api<{ sites: Site[] }>("GET", "sites"),
		]);
		return { plugins, sites };
	});
	const file = useRef<HTMLInputElement>(null);
	const [editing, setEditing] = useState<{ plugin: Plugin; settings: PluginSettings } | null>(null);
	const [logs, setLogs] = useState("");
	const starting = data?.plugins.some((p) => p.state === "starting");
	useEffect(() => {
		if (!starting) return;
		const timer = setInterval(reload, 1000);
		return () => clearInterval(timer);
	}, [starting, reload]);
	if (!data) return null;
	const patch = (value: Partial<PluginSettings>) =>
		editing && setEditing({ ...editing, settings: { ...editing.settings, ...value } });
	const save = (p: Plugin, settings: PluginSettings) => api<Plugin>("PUT", `plugins/${p.manifest.id}`, settings);
	return (
		<>
			<header>
				<h1>插件</h1>
				<Button kind="primary" onClick={() => file.current?.click()}>
					安装或升级
				</Button>
				<input
					ref={file}
					type="file"
					accept=".zip"
					hidden
					onChange={async (e) => {
						const input = e.currentTarget;
						const archive = input.files?.[0];
						input.value = "";
						if (!archive || !window.confirm("插件会作为程序在服务器上运行，能读取 MofuBot 的数据。只安装你信任的插件。继续？"))
							return;
						try {
							const p = await api<Plugin>("POST", "plugins", archive);
							toast(`已安装 ${p.manifest.name} ${p.manifest.version}`);
							await reload();
							if (!p.settings.enabled) setEditing({ plugin: p, settings: { ...p.settings, enabled: true } });
						} catch (error) {
							toast((error as Error).message, true);
						}
					}}
				/>
			</header>
			<p class="hint">插件可以增加工具、命令和模型来源。</p>
			{data.plugins.length === 0 && <p class="empty">还没有安装插件。</p>}
			{data.plugins.map((p) => (
				<section key={p.manifest.id}>
					<div class="row">
						<div class="grow">
							<h2>
								{p.manifest.name} <small>{p.manifest.version}</small> <span class={`badge ${p.state}`}>{STATE[p.state]}</span>
							</h2>
							<p class="hint">{p.manifest.description}</p>
							{p.state === "running" && <p class="hint">{capabilities(p)}</p>}
							{p.error && <p class="error">{p.error}</p>}
						</div>
						<Button
							onClick={async () => {
								if (
									!p.settings.enabled &&
									p.manifest.config?.some((f) => f.required && !p.secrets.includes(f.key) && !p.settings.config[f.key])
								) {
									setEditing({ plugin: p, settings: { ...p.settings, enabled: true } });
									return;
								}
								await save(p, { ...p.settings, enabled: !p.settings.enabled });
								await reload();
							}}
						>
							{p.settings.enabled ? "停用" : "启用"}
						</Button>
						<Button onClick={() => setEditing({ plugin: p, settings: p.settings })}>设置</Button>
						<Button onClick={() => setLogs(logs === p.manifest.id ? "" : p.manifest.id)}>日志</Button>
						<Button
							kind="danger"
							confirm={`卸载“${p.manifest.name}”？它的设置和保存的数据会一起删除。`}
							onClick={async () => {
								await api("DELETE", `plugins/${p.manifest.id}`);
								await reload();
							}}
						>
							卸载
						</Button>
					</div>
					{logs === p.manifest.id && <Logs id={p.manifest.id} />}
				</section>
			))}
			{editing && (
				<Dialog
					title={`设置 ${editing.plugin.manifest.name}`}
					onClose={() => setEditing(null)}
					onSave={async () => {
						await save(editing.plugin, editing.settings);
						await reload();
					}}
				>
					<Check label="启用" value={editing.settings.enabled} onChange={(enabled) => patch({ enabled })} />
					{(editing.plugin.manifest.config ?? []).map((f) => (
						<ConfigInput
							key={f.key}
							field={f}
							saved={editing.plugin.secrets.includes(f.key)}
							value={editing.settings.config[f.key]}
							onChange={(value) => patch({ config: { ...editing.settings.config, [f.key]: value } })}
						/>
					))}
					<Field label="谁可以使用">
						<select value={editing.settings.access} onChange={(e) => patch({ access: e.currentTarget.value })}>
							{ACCESS.map(([id, label]) => (
								<option key={id} value={id}>
									{label}
								</option>
							))}
						</select>
					</Field>
					{data.sites.length > 1 && (
						<fieldset class="field">
							<legend>用于哪些网站</legend>
							<small>都不选表示全部。</small>
							{data.sites.map((s) => (
								<Check
									key={s.id}
									label={s.name}
									value={editing.settings.sites.includes(s.id)}
									onChange={(on) =>
										patch({ sites: on ? [...editing.settings.sites, s.id] : editing.settings.sites.filter((id) => id !== s.id) })
									}
								/>
							))}
						</fieldset>
					)}
				</Dialog>
			)}
		</>
	);
}
