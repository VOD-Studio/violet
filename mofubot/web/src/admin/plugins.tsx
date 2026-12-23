import { Puzzle, RefreshCw, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Plugin, type PluginField, type PluginSettings, type Site } from "./api.ts";
import { AudienceFields } from "./audience.tsx";
import {
	ask,
	Button,
	Check,
	Choice,
	Code,
	Dialog,
	Empty,
	Field,
	FileButton,
	Hint,
	IconSticker,
	Loading,
	NumberInput,
	PageHeader,
	Panel,
	Problem,
	Tag,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

const STATE: Record<Plugin["state"], string> = { stopped: "已停用", starting: "启动中", running: "运行中", failed: "启动失败" };
const TONE = { stopped: undefined, starting: "lemon", running: "mint", failed: "danger" } as const;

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
				<Choice
					value={String(current ?? "")}
					onChange={onChange}
					options={[
						...(field.required ? [] : [{ value: "", label: "未选择" }]),
						...(field.options ?? []).map((o) => ({ value: o, label: o })),
					]}
				/>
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
			<Button icon={RefreshCw} className="self-start" onClick={reload}>
				刷新日志
			</Button>
			<Code>{data?.lines.join("\n") || "还没有日志。"}</Code>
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
	const [editing, setEditing] = useState<{ plugin: Plugin; settings: PluginSettings } | null>(null);
	const [logs, setLogs] = useState("");
	const starting = data?.plugins.some((p) => p.state === "starting");
	useEffect(() => {
		if (!starting) return;
		const timer = setInterval(reload, 1000);
		return () => clearInterval(timer);
	}, [starting, reload]);
	if (!data) return <Loading />;
	const patch = (value: Partial<PluginSettings>) =>
		editing && setEditing({ ...editing, settings: { ...editing.settings, ...value } });
	const save = (p: Plugin, settings: PluginSettings) => api<Plugin>("PUT", `plugins/${p.manifest.id}`, settings);
	const install = async ([archive]: File[]) => {
		if (!archive || !(await ask("插件会作为程序在服务器上运行，能读取 MofuBot 的数据。只安装你信任的插件。继续？"))) return;
		const p = await api<Plugin>("POST", "plugins", archive);
		toast(`已安装 ${p.manifest.name} ${p.manifest.version}`);
		await reload();
		if (!p.settings.enabled) setEditing({ plugin: p, settings: { ...p.settings, enabled: true } });
	};
	const toggle = async (p: Plugin) => {
		const incomplete = p.manifest.config?.some((f) => f.required && !p.secrets.includes(f.key) && !p.settings.config[f.key]);
		if (!p.settings.enabled && incomplete) {
			setEditing({ plugin: p, settings: { ...p.settings, enabled: true } });
			return;
		}
		await save(p, { ...p.settings, enabled: !p.settings.enabled });
		await reload();
	};
	return (
		<>
			<PageHeader title="插件">
				<FileButton kind="primary" icon={Upload} accept=".zip" onFiles={install}>
					安装或升级
				</FileButton>
			</PageHeader>
			<Hint>插件可以增加工具、命令和模型来源。</Hint>
			{data.plugins.length === 0 && <Empty>还没有安装插件。</Empty>}
			{data.plugins.map((p) => (
				<Panel
					key={p.manifest.id}
					media={<IconSticker icon={Puzzle} tone="peach" />}
					title={
						<>
							{p.manifest.name} <span className="font-normal text-muted-foreground text-xs">{p.manifest.version}</span>{" "}
							<Tag tone={TONE[p.state]}>{STATE[p.state]}</Tag>
						</>
					}
					hint={p.manifest.description}
					actions={
						<>
							<Button onClick={() => toggle(p)}>{p.settings.enabled ? "停用" : "启用"}</Button>
							<Button onClick={() => setEditing({ plugin: p, settings: p.settings })}>设置</Button>
							<Button onClick={() => setLogs(logs === p.manifest.id ? "" : p.manifest.id)}>日志</Button>
							<Button
								kind="danger"
								icon={Trash2}
								label={`卸载 ${p.manifest.name}`}
								confirm={`卸载“${p.manifest.name}”？它的设置和保存的数据会一起删除。`}
								onClick={async () => {
									await api("DELETE", `plugins/${p.manifest.id}`);
									await reload();
								}}
							/>
						</>
					}
				>
					{p.state === "running" && <Hint>{capabilities(p)}</Hint>}
					{p.error && <Problem>{p.error}</Problem>}
					{logs === p.manifest.id && <Logs id={p.manifest.id} />}
				</Panel>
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
					<AudienceFields value={editing.settings} sites={data.sites} onChange={patch} />
				</Dialog>
			)}
		</>
	);
}
