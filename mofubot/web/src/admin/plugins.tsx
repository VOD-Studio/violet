import { Suspense, useState } from "react";
import type { Plugin, PluginField, PluginSettings, Site } from "./api.ts";
import { AudienceFields } from "./audience.tsx";
import { Die, Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { MarketDialog, origin, TRUST } from "./market.tsx";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import {
	ask,
	Button,
	Card,
	Check,
	Choice,
	Code,
	Decimal,
	Detail,
	Field,
	FileButton,
	Hint,
	Mini,
	Page,
	Problem,
	pickTone,
	Skeleton,
	Tag,
	Text,
	Toggle,
	toast,
	toneAt,
} from "./ui.tsx";

const STATE = {
	stopped: { label: "停用中", tone: "paper" },
	starting: { label: "启动中", tone: "lemon" },
	running: { label: "运行中", tone: "mint" },
	failed: { label: "没启动", tone: "pink" },
} as const;

const HOOKS: Record<string, string> = {
	before: "先处理对方的话",
	context: "给它补充资料",
	after: "回答后再处理",
};

/** 必填的设置还没有填完 */
const incomplete = (p: Plugin) =>
	p.manifest.config?.some((f) => f.required && !p.secrets.includes(f.key) && !p.settings.config[f.key]);

function capabilities({ capabilities: c }: Plugin) {
	const parts = [
		[
			"工具",
			c.tools?.map(
				(t) => `${t.title || t.name}${t.read_only || t.own_data ? "" : "（先问本人）"}${t.admin ? "（仅管理员）" : ""}`,
			),
		],
		["命令", c.commands?.map((v) => `/${v.name}${v.admin ? "（仅管理员）" : ""}`)],
		["每次对话", c.hooks?.map((v) => HOOKS[v] ?? v)],
		["模型", c.models?.map((m) => m.label)],
	] as const;
	return parts.flatMap(([label, list]) => (list?.length ? [`${label}：${list.join("，")}`] : [])).join("。");
}

export function PluginsPage() {
	const { plugins } = useData<{ plugins: Plugin[] }>("plugins", (v) => v.plugins.some((p) => p.state === "starting") && 1000);
	const { sites } = useData<{ sites: Site[] }>("sites");
	const [chosen, setChosen] = useState("");
	const [market, setMarket] = useState(false);
	const plugin = plugins.find((p) => p.manifest.id === chosen) ?? plugins[0];
	const install = async ([archive]: File[]) => {
		if (!archive || !(await ask(TRUST))) return;
		const p = await change<Plugin>("POST", "plugins", archive);
		toast(`已安装 ${p.manifest.name} ${p.manifest.version}`);
		setChosen(p.manifest.id);
	};
	const toggle = (p: Plugin, enabled: boolean) => {
		if (enabled && incomplete(p)) {
			setChosen(p.manifest.id);
			toast("先把必填的设置填好");
			return;
		}
		return change("PUT", `plugins/${p.manifest.id}`, { ...p.settings, enabled });
	};
	return (
		<Page
			title="插件"
			actions={
				<>
					<FileButton icon="upload" accept=".zip" onFiles={install}>
						上传
					</FileButton>
					<Button kind="primary" icon="plugin" onClick={() => setMarket(true)}>
						插件市场
					</Button>
				</>
			}
		>
			{market && (
				<MarketDialog
					onClose={() => setMarket(false)}
					onInstalled={(id) => {
						setChosen(id);
						setMarket(false);
					}}
				/>
			)}
			<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
				<Column>
					<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3.5 pt-2">
						{plugins.map((p, i) => {
							const on = p === plugin;
							const { label, tone } = STATE[p.state];
							return (
								<li
									key={p.manifest.id}
									data-on={on}
									className={cn(
										"relative flex h-47 flex-col rounded-[28px]",
										pickTone(p.settings.enabled ? toneAt(i) : "off", on),
									)}
								>
									<button
										type="button"
										aria-pressed={on}
										onClick={() => setChosen(p.manifest.id)}
										className="flex min-h-0 flex-1 items-start gap-4 rounded-[28px] p-5 text-left"
									>
										<Die name={p.manifest.name} size={56} className="wiggle" />
										<span className="min-w-0 flex-1">
											<span className="block truncate font-cute text-[21px]/7">{p.manifest.name}</span>
											<span className="line-clamp-2 text-mut text-sm">{p.manifest.description}</span>
										</span>
									</button>
									<div className="flex items-center justify-between px-5 pb-4.5">
										<Tag tone={tone}>{label}</Tag>
										<Toggle
											value={p.settings.enabled}
											onChange={(enabled) => toggle(p, enabled)}
											aria-label={`启用 ${p.manifest.name}`}
										/>
									</div>
								</li>
							);
						})}
						<li className="sheet-dots flex h-47 flex-col items-center justify-center gap-2 rounded-[28px] px-6 text-center text-mut">
							<Icon name="add" size={40} />
							{plugins.length === 0 ? "插件可以增加工具、命令和模型来源" : "下一个放这里"}
						</li>
					</ul>
				</Column>
				{plugin && (
					<Detail title={plugin.manifest.name} open={plugin.manifest.id === chosen} onClose={() => setChosen("")}>
						<div className="flex flex-col gap-4">
							<Config key={plugin.manifest.id} plugin={plugin} sites={sites} />
							<Suspense fallback={<Skeleton className="h-60 w-full rounded-4xl" />}>
								<Logs id={plugin.manifest.id} />
							</Suspense>
						</div>
					</Detail>
				)}
			</Columns>
		</Page>
	);
}

function Config({ plugin, sites }: { plugin: Plugin; sites: Site[] }) {
	const { manifest, settings, secrets, error } = plugin;
	const [draft, setDraft] = useState<Partial<PluginSettings>>({});
	const value = { ...settings, ...draft };
	const patch = (v: Partial<PluginSettings>) => setDraft((now) => ({ ...now, ...v }));
	const can = capabilities(plugin);
	return (
		<Card
			dotted
			tape
			title={manifest.name}
			hint={
				<>
					{manifest.version}
					{manifest.author && `，${manifest.author}`}
					{origin(plugin.source) && `，${origin(plugin.source)}`}
					{manifest.homepage && (
						<>
							，
							<a href={manifest.homepage} target="_blank" rel="noreferrer" className="rounded-md underline underline-offset-4">
								主页
							</a>
						</>
					)}
				</>
			}
			actions={
				<>
					<Mini
						icon="refresh"
						label={`重新启动 ${manifest.name}`}
						disabled={!settings.enabled}
						onClick={() => change("POST", `plugins/${manifest.id}/restart`)}
					/>
					<Mini
						icon="trash"
						label={`卸载 ${manifest.name}`}
						confirm={`卸载“${manifest.name}”？它的设置和保存的数据会一起删除。`}
						onClick={() => change("DELETE", `plugins/${manifest.id}`)}
					/>
				</>
			}
		>
			{error && <Problem>{error}</Problem>}
			{(manifest.config ?? []).map((f) => (
				<ConfigInput
					key={f.key}
					field={f}
					saved={secrets.includes(f.key)}
					value={value.config[f.key]}
					onChange={(v) => patch({ config: { ...value.config, [f.key]: v } })}
				/>
			))}
			<AudienceFields value={value} sites={sites} onChange={patch} />
			{can && <Hint>{can}</Hint>}
			<Button
				kind="primary"
				onClick={async () => {
					await change("PUT", `plugins/${manifest.id}`, value);
					setDraft({});
				}}
			>
				保存
			</Button>
		</Card>
	);
}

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
	if (field.type === "boolean")
		return <Check label={field.label} help={field.help} value={Boolean(current)} onChange={onChange} />;
	return (
		<Field label={field.required ? `${field.label}（必填）` : field.label} help={field.help}>
			{field.type === "number" ? (
				<Decimal label={field.label} value={Number(current ?? 0)} onChange={onChange} />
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
					placeholder={saved ? "已保存，留空不改，填 - 清除" : ""}
					onChange={onChange}
				/>
			)}
		</Field>
	);
}

function Logs({ id }: { id: string }) {
	const { lines } = useData<{ lines: string[] }>(`plugins/${id}/logs`);
	return (
		<Card tone="off" title="日志" actions={<Mini icon="refresh" label="刷新日志" onClick={refresh} />}>
			<Code>{lines.toReversed().join("\n") || "还没有日志。"}</Code>
		</Card>
	);
}
