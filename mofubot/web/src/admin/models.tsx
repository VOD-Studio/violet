import { ArrowUp, FlaskConical, Pencil, Plus, Trash2, WandSparkles, X } from "lucide-react";
import { useState } from "react";
import { tidyAddress } from "./address.ts";
import { api, type CatalogModel, type Detected, type Model, type ModelConfig, type Provider, type Vendor } from "./api.ts";
import {
	Advanced,
	Button,
	Check,
	Choice,
	Dialog,
	Empty,
	Field,
	Fields,
	Hint,
	JsonArea,
	Loading,
	NumberInput,
	PageHeader,
	Panel,
	Row,
	Rows,
	report,
	Tag,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

const USES: Record<CatalogModel["use"], string> = {
	chat: "对话",
	embedding: "文本向量",
	image: "生成图片",
	speech: "说话",
	hearing: "听语音",
	voice: "语音",
	other: "其他",
};

const fromVendor = (v?: Vendor): Partial<Provider> => ({ kind: v?.kind, base_url: v?.base_url });

export function ModelsPage() {
	const [data, reload] = useLoad(() => api<ModelConfig>("GET", "models"));
	const [provider, setProvider] = useState<Partial<Provider> | null>(null);
	const [model, setModel] = useState<Partial<Model> | null>(null);
	const [detecting, setDetecting] = useState("");
	const [found, setFound] = useState<{ id: string; text: string } | null>(null);
	if (!data) return <Loading />;
	const detect = async (id: string) => {
		setDetecting(id);
		try {
			const result = await api<Detected>("POST", `providers/${id}/detect`);
			const chosen = data.tasks.filter((t) => result.chosen[t.id]).map((t) => `${t.label}用 ${result.chosen[t.id]}`);
			const missing = result.missing.length > 0 ? `还缺少：${result.missing.join("、")}，可以再添加一个提供这些模型的来源。` : "";
			const count = result.models > 0 ? `找到 ${result.models} 个模型。` : "";
			setFound({ id, text: `${count}${chosen.length > 0 ? `已选用：${chosen.join("，")}。` : "分配没有变化。"}${missing}` });
		} catch (error) {
			report(error);
		} finally {
			setDetecting("");
			await reload();
		}
	};
	return (
		<>
			<PageHeader title="模型">
				<Button kind="primary" icon={Plus} onClick={() => setProvider({ ...fromVendor(data.vendors[0]), enabled: true })}>
					添加来源
				</Button>
			</PageHeader>
			{data.providers.length === 0 && <Empty>还没有模型来源。选一个服务商，粘贴密钥，模型会自动选好。</Empty>}
			{data.providers.map((p) => (
				<Panel
					key={p.id}
					title={
						<>
							{p.name} {!p.enabled && <Tag>已停用</Tag>} {!p.has_key && <Tag tone="lemon">未设置密钥</Tag>}
						</>
					}
					hint={`${data.kinds.find((k) => k.id === p.kind)?.label ?? `${p.kind}（不可用）`}，${p.base_url || "默认地址"}`}
					actions={
						<>
							<Button icon={WandSparkles} disabled={detecting !== "" || !p.enabled} onClick={() => detect(p.id)}>
								{detecting === p.id ? "正在检测…" : "自动配置"}
							</Button>
							<Button icon={Pencil} label="编辑来源" onClick={() => setProvider(p)} />
							<Button
								kind="danger"
								icon={Trash2}
								label="删除来源"
								confirm={`删除“${p.name}”及其全部模型？`}
								onClick={async () => {
									await api("DELETE", `providers/${p.id}`);
									await reload();
								}}
							/>
						</>
					}
				>
					{detecting === p.id && <p role="status">正在逐个试用模型，可能需要一两分钟，离开本页也会继续。</p>}
					{detecting !== p.id && found?.id === p.id && <p role="status">{found.text}</p>}
					<Rows>
						{data.models
							.filter((m) => m.provider_id === p.id)
							.map((m) => (
								<Row
									key={m.id}
									title={
										<>
											{m.name} {m.vision && <Tag tone="sky">可看图</Tag>}
										</>
									}
									hint={m.name !== m.model && m.model}
									actions={
										<>
											<Button
												icon={FlaskConical}
												label={`测试 ${m.name}`}
												onClick={async () => {
													const { reply } = await api<{ reply: string }>("POST", `models/${m.id}/test`);
													toast(`正常：${reply}`);
												}}
											/>
											<Button icon={Pencil} label={`编辑 ${m.name}`} onClick={() => setModel(m)} />
											<Button
												kind="danger"
												icon={Trash2}
												label={`删除 ${m.name}`}
												confirm={`删除模型“${m.name}”？`}
												onClick={async () => {
													await api("DELETE", `models/${m.id}`);
													await reload();
												}}
											/>
										</>
									}
								/>
							))}
					</Rows>
					<Button kind="plain" icon={Plus} className="self-start" onClick={() => setModel({ provider_id: p.id })}>
						手动添加模型
					</Button>
				</Panel>
			))}
			{data.models.length > 0 && <Routes data={data} reload={reload} />}
			{provider && (
				<ProviderDialog
					value={provider}
					data={data}
					onClose={() => setProvider(null)}
					onSaved={async (saved) => {
						await reload();
						if (!provider.id && saved.enabled) void detect(saved.id);
					}}
				/>
			)}
			{model && <ModelDialog value={model} data={data} onClose={() => setModel(null)} onSaved={reload} />}
		</>
	);
}

function Routes({ data, reload }: { data: ModelConfig; reload: () => Promise<void> }) {
	const named = (id: string) => {
		const m = data.models.find((m) => m.id === id);
		const p = data.providers.find((p) => p.id === m?.provider_id);
		return { model: m?.name ?? id, provider: p?.name ?? "" };
	};
	return (
		<Panel title="任务分配" hint="一般不用调整。每项按顺序使用，前一个失败时换下一个；自己改过的分配不会再被自动修改。">
			<Rows>
				{data.tasks.map((task) => {
					const chosen = data.routes[task.id] ?? [];
					const fallback = data.tasks.find((t) => t.id === task.fallback);
					const set = async (models: string[]) => {
						await api("PUT", `routes/${task.id}`, { models });
						await reload();
					};
					return (
						<li key={task.id} className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[1fr_1.4fr]">
							<div>
								<div className="font-medium">{task.label}</div>
								<div className="text-muted-foreground text-xs">{task.help}</div>
							</div>
							<div className="flex min-w-0 flex-col gap-2">
								{chosen.length === 0 && <Hint>{fallback ? `使用“${fallback.label}”的模型` : "未配置"}</Hint>}
								{chosen.map((id, i) => {
									const { model, provider } = named(id);
									return (
										<div key={id} className="flex items-center gap-1 rounded-xl bg-muted py-1 pr-1 pl-3">
											<span className="wrap-anywhere min-w-0 flex-1">
												{i + 1}. {model} <span className="text-muted-foreground text-xs">{provider}</span>
											</span>
											{i > 0 && (
												<Button
													kind="plain"
													icon={ArrowUp}
													label={`上移 ${model}`}
													onClick={() => set([...chosen.slice(0, i - 1), id, chosen[i - 1] as string, ...chosen.slice(i + 1)])}
												/>
											)}
											<Button kind="plain" icon={X} label={`移除 ${model}`} onClick={() => set(chosen.filter((c) => c !== id))} />
										</div>
									);
								})}
								<Choice
									label={`为${task.label}添加模型`}
									placeholder="添加模型…"
									value=""
									onChange={(id) => {
										set([...chosen, id]).catch(report);
									}}
									options={data.models
										.filter((m) => !chosen.includes(m.id))
										.map((m) => ({ value: m.id, label: m.name, group: named(m.id).provider }))}
								/>
							</div>
						</li>
					);
				})}
			</Rows>
		</Panel>
	);
}

function ProviderDialog({
	value,
	data,
	onClose,
	onSaved,
}: {
	value: Partial<Provider>;
	data: ModelConfig;
	onClose: () => void;
	onSaved: (saved: Provider) => Promise<void>;
}) {
	const [draft, setDraft] = useState(value);
	const patch = (v: Partial<Provider>) => setDraft({ ...draft, ...v });
	const kind = data.kinds.find((k) => k.id === draft.kind);
	const vendor = data.vendors.find((v) => v.kind === draft.kind && v.base_url === draft.base_url);
	return (
		<Dialog
			title={draft.id ? "编辑来源" : "添加来源"}
			saveLabel={draft.id ? "保存" : "添加并自动配置"}
			onClose={onClose}
			onSave={async () => {
				const base_url = draft.id ? draft.base_url : tidyAddress(draft.base_url ?? "", draft.kind ?? "");
				await onSaved(await api<Provider>("PUT", "providers", { ...draft, base_url }));
			}}
		>
			{!draft.id && (
				<Field label="服务商">
					<Choice
						value={vendor?.id ?? `kind:${draft.kind}`}
						onChange={(id) => {
							const next = data.vendors.find((v) => v.id === id);
							patch(next ? fromVendor(next) : { kind: id.slice("kind:".length), base_url: "" });
						}}
						options={[
							...data.vendors.map((v) => ({ value: v.id, label: v.label })),
							...data.kinds.map((k) => ({ value: `kind:${k.id}`, label: k.label, group: "其他服务，自己填写地址" })),
						]}
					/>
				</Field>
			)}
			{(draft.id || !vendor) && (
				<Field label="接口地址" help={kind?.default_base_url ? `留空使用 ${kind.default_base_url}` : kind?.help}>
					<Text value={draft.base_url ?? ""} onChange={(base_url) => patch({ base_url })} />
				</Field>
			)}
			<Field label="密钥" help={draft.has_key ? "已保存。留空保持不变，填 - 清除。" : "加密保存，之后不会再显示。"}>
				<Text type="password" value={draft.api_key ?? ""} onChange={(api_key) => patch({ api_key })} />
			</Field>
			{vendor?.key_url && !draft.has_key && (
				<p>
					还没有密钥？
					<a href={vendor.key_url} target="_blank" rel="noreferrer" className="text-link underline underline-offset-4">
						到 {vendor.label} 申请
					</a>
				</p>
			)}
			<Advanced>
				<Field label="名称" help="留空时使用服务商名称。">
					<Text value={draft.name ?? ""} onChange={(name) => patch({ name })} />
				</Field>
				{draft.id && (
					<Field label="种类" help={kind?.help}>
						<Choice
							value={draft.kind ?? ""}
							onChange={(kind) => patch({ kind })}
							options={data.kinds.map((k) => ({ value: k.id, label: k.label }))}
						/>
					</Field>
				)}
				<Field label="附加请求头（JSON）">
					<JsonArea value={draft.headers} onChange={(headers) => patch({ headers: headers as Record<string, string> })} />
				</Field>
				<Field label="来源选项（JSON）" help="例如 OpenAI 兼容接口可用 max_tokens_field 指定输出上限的字段名。">
					<JsonArea value={draft.options} onChange={(options) => patch({ options })} />
				</Field>
				<Check label="启用" value={draft.enabled ?? true} onChange={(enabled) => patch({ enabled })} />
			</Advanced>
		</Dialog>
	);
}

function ModelDialog({
	value,
	data,
	onClose,
	onSaved,
}: {
	value: Partial<Model>;
	data: ModelConfig;
	onClose: () => void;
	onSaved: () => Promise<void>;
}) {
	const [draft, setDraft] = useState(value);
	// 不能列出模型的来源仍可手动填写。
	const [catalog = []] = useLoad(() =>
		api<{ models: CatalogModel[] | null }>("GET", `providers/${value.provider_id}/catalog`).then(
			({ models }) => models ?? [],
			(): CatalogModel[] => [],
		),
	);
	const patch = (v: Partial<Model>) => setDraft({ ...draft, ...v });
	return (
		<Dialog
			title={draft.id ? "编辑模型" : "添加模型"}
			onClose={onClose}
			onSave={async () => {
				const saved = await api<Model>("PUT", "models", draft);
				const use = catalog.find((m) => m.id === saved.model)?.use ?? "chat";
				if (!draft.id && use === "chat" && !data.routes.chat?.length) {
					await api("PUT", "routes/chat", { models: [saved.id] });
				}
				await onSaved();
			}}
		>
			<Field
				label="模型标识"
				help={catalog.length > 0 ? `可以从来源提供的 ${catalog.length} 个模型中选择。` : "填写服务商文档中的模型名称。"}
			>
				<Text
					required
					list="catalog"
					value={draft.model ?? ""}
					onChange={(model) => patch({ model, vision: catalog.find((m) => m.id === model)?.vision || draft.vision })}
				/>
				<datalist id="catalog">
					{catalog.map((m) => (
						<option key={m.id} value={m.id}>
							{USES[m.use]}
						</option>
					))}
				</datalist>
			</Field>
			<Check label="支持图片输入" value={draft.vision ?? false} onChange={(vision) => patch({ vision })} />
			<Advanced>
				<Fields>
					<Field label="显示名称">
						<Text value={draft.name ?? ""} onChange={(name) => patch({ name })} />
					</Field>
					<Field label="输出上限" help="单次回答的最大 token 数，0 表示使用默认值。">
						<NumberInput value={draft.max_tokens ?? 0} onChange={(max_tokens) => patch({ max_tokens })} />
					</Field>
					<Field label="输入价格" help="每百万 token，仅用于统计。">
						<NumberInput step={0.0001} value={draft.price_input ?? 0} onChange={(price_input) => patch({ price_input })} />
					</Field>
					<Field label="输出价格">
						<NumberInput step={0.0001} value={draft.price_output ?? 0} onChange={(price_output) => patch({ price_output })} />
					</Field>
				</Fields>
				<Field label="附加参数（JSON）" help='合并进请求体，例如 {"temperature": 0.8}。'>
					<JsonArea value={draft.extra} onChange={(extra) => patch({ extra })} />
				</Field>
			</Advanced>
		</Dialog>
	);
}
