import { useState } from "preact/hooks";
import { tidyAddress } from "./address.ts";
import { api, type CatalogModel, type Detected, type Model, type ModelConfig, type Provider, type Vendor } from "./api.ts";
import { Advanced, Button, Check, Dialog, Field, JsonArea, NumberInput, Text, toast, useLoad } from "./ui.tsx";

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
	const [catalog, setCatalog] = useState<CatalogModel[]>([]);
	if (!data) return null;
	const detect = async (id: string) => {
		setDetecting(id);
		try {
			const result = await api<Detected>("POST", `providers/${id}/detect`);
			const chosen = data.tasks.filter((t) => result.chosen[t.id]).map((t) => `${t.label}用 ${result.chosen[t.id]}`);
			const missing = result.missing.length > 0 ? `还缺少：${result.missing.join("、")}，可以再添加一个提供这些模型的来源。` : "";
			const count = result.models > 0 ? `找到 ${result.models} 个模型。` : "";
			setFound({ id, text: `${count}${chosen.length > 0 ? `已选用：${chosen.join("，")}。` : "分配没有变化。"}${missing}` });
		} catch (error) {
			toast((error as Error).message, true);
		} finally {
			setDetecting("");
			await reload();
		}
	};
	const addModel = (id: string) => {
		setCatalog([]);
		setModel({ provider_id: id });
		// 不能列出模型的来源仍可手动填写。
		api<{ models: CatalogModel[] | null }>("GET", `providers/${id}/catalog`).then(
			({ models }) => setCatalog(models ?? []),
			() => {},
		);
	};
	const kind = data.kinds.find((k) => k.id === provider?.kind);
	const vendor = data.vendors.find((v) => v.kind === provider?.kind && v.base_url === provider.base_url);
	const named = (id: string) => {
		const m = data.models.find((m) => m.id === id);
		const p = data.providers.find((p) => p.id === m?.provider_id);
		return m && p ? `${p.name} / ${m.name}` : id;
	};
	return (
		<>
			<header>
				<h1>模型</h1>
				<Button kind="primary" onClick={() => setProvider({ ...fromVendor(data.vendors[0]), enabled: true })}>
					添加来源
				</Button>
			</header>
			<section>
				<h2>任务分配</h2>
				<p class="hint">
					添加来源后会自动检测并分配模型，一般不用手动调整。每项按顺序使用，前一个失败时换下一个；自己改过的分配不会再被自动修改。
				</p>
				<table>
					<tbody>
						{data.tasks.map((task) => {
							const chosen = data.routes[task.id] ?? [];
							const set = async (models: string[]) => {
								await api("PUT", `routes/${task.id}`, { models });
								await reload();
							};
							const fallback = data.tasks.find((t) => t.id === task.fallback);
							return (
								<tr key={task.id}>
									<th scope="row">
										{task.label}
										<small>{task.help}</small>
									</th>
									<td>
										<div class="chips">
											{chosen.map((id, i) => (
												<span key={id} class="chip">
													{i + 1}. {named(id)}
													{i > 0 && (
														<Button
															kind="plain"
															onClick={() =>
																set([...chosen.slice(0, i - 1), id, chosen[i - 1] as string, ...chosen.slice(i + 1)])
															}
														>
															上移
														</Button>
													)}
													<Button kind="plain" onClick={() => set(chosen.filter((c) => c !== id))}>
														移除
													</Button>
												</span>
											))}
											{chosen.length === 0 && <span class="hint">{fallback ? `使用“${fallback.label}”的模型` : "未配置"}</span>}
											<select
												aria-label={`为${task.label}添加模型`}
												value=""
												onChange={(e) => {
													const id = e.currentTarget.value;
													e.currentTarget.value = "";
													if (id) void set([...chosen, id]);
												}}
											>
												<option value="">添加模型…</option>
												{data.models
													.filter((m) => !chosen.includes(m.id))
													.map((m) => (
														<option key={m.id} value={m.id}>
															{named(m.id)}
														</option>
													))}
											</select>
										</div>
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</section>
			{data.providers.length === 0 && <p class="empty">还没有模型来源。添加来源时选择服务商并粘贴密钥，模型会自动选好。</p>}
			{data.providers.map((p) => (
				<section key={p.id}>
					<div class="row">
						<h2>
							{p.name} {!p.enabled && <span class="tag">已停用</span>}
						</h2>
						<Button disabled={detecting !== "" || !p.enabled} onClick={() => detect(p.id)}>
							{detecting === p.id ? "正在检测…" : "自动配置"}
						</Button>
						<Button onClick={() => addModel(p.id)}>添加模型</Button>
						<Button onClick={() => setProvider(p)}>编辑</Button>
						<Button
							kind="danger"
							confirm={`删除“${p.name}”及其全部模型？`}
							onClick={async () => {
								await api("DELETE", `providers/${p.id}`);
								await reload();
							}}
						>
							删除
						</Button>
					</div>
					<p class="hint">
						{data.kinds.find((k) => k.id === p.kind)?.label ?? `${p.kind}（不可用）`}，{p.base_url || "默认地址"}，
						{p.has_key ? "已设置密钥" : "未设置密钥"}
					</p>
					{detecting === p.id && <p role="status">正在逐个试用模型，可能需要一两分钟，离开本页也会继续。</p>}
					{detecting !== p.id && found?.id === p.id && <p role="status">{found.text}</p>}
					<table>
						<tbody>
							{data.models
								.filter((m) => m.provider_id === p.id)
								.map((m) => (
									<tr key={m.id}>
										<th scope="row">
											{m.name}
											<small>
												<code>{m.model}</code> {m.vision && "可看图"}
											</small>
										</th>
										<td class="actions">
											<Button
												onClick={async () => {
													const { reply } = await api<{ reply: string }>("POST", `models/${m.id}/test`);
													toast(`正常：${reply}`);
												}}
											>
												测试
											</Button>
											<Button onClick={() => setModel(m)}>编辑</Button>
											<Button
												kind="danger"
												confirm={`删除模型“${m.name}”？`}
												onClick={async () => {
													await api("DELETE", `models/${m.id}`);
													await reload();
												}}
											>
												删除
											</Button>
										</td>
									</tr>
								))}
						</tbody>
					</table>
				</section>
			))}
			{provider && (
				<Dialog
					title={provider.id ? "编辑来源" : "添加来源"}
					onClose={() => setProvider(null)}
					onSave={async () => {
						const base_url = provider.id ? provider.base_url : tidyAddress(provider.base_url ?? "", provider.kind ?? "");
						const saved = await api<Provider>("PUT", "providers", { ...provider, base_url });
						await reload();
						if (!provider.id && saved.enabled) void detect(saved.id);
					}}
				>
					{!provider.id && (
						<Field label="服务商">
							<select
								value={vendor?.id ?? `kind:${provider.kind}`}
								onChange={(e) => {
									const id = e.currentTarget.value;
									const next = data.vendors.find((v) => v.id === id);
									setProvider({ ...provider, ...(next ? fromVendor(next) : { kind: id.slice("kind:".length), base_url: "" }) });
								}}
							>
								{data.vendors.map((v) => (
									<option key={v.id} value={v.id}>
										{v.label}
									</option>
								))}
								<optgroup label="其他服务，自己填写地址">
									{data.kinds.map((k) => (
										<option key={k.id} value={`kind:${k.id}`}>
											{k.label}
										</option>
									))}
								</optgroup>
							</select>
						</Field>
					)}
					{(provider.id || !vendor) && (
						<Field label="接口地址" help={kind?.default_base_url ? `留空使用 ${kind.default_base_url}` : kind?.help}>
							<Text value={provider.base_url ?? ""} onChange={(base_url) => setProvider({ ...provider, base_url })} />
						</Field>
					)}
					<Field label="密钥" help={provider.has_key ? "已保存。留空保持不变，填 - 清除。" : "加密保存，之后不会再显示。"}>
						<Text type="password" value={provider.api_key ?? ""} onChange={(api_key) => setProvider({ ...provider, api_key })} />
					</Field>
					{vendor?.key_url && !provider.has_key && (
						<p class="hint">
							还没有密钥？
							<a href={vendor.key_url} target="_blank" rel="noreferrer">
								到 {vendor.label} 申请
							</a>
						</p>
					)}
					<Advanced>
						<Field label="名称" help="留空时使用服务商名称。">
							<Text value={provider.name ?? ""} onChange={(name) => setProvider({ ...provider, name })} />
						</Field>
						{provider.id && (
							<Field label="种类" help={kind?.help}>
								<select value={provider.kind} onChange={(e) => setProvider({ ...provider, kind: e.currentTarget.value })}>
									{data.kinds.map((k) => (
										<option key={k.id} value={k.id}>
											{k.label}
										</option>
									))}
								</select>
							</Field>
						)}
						<Field label="附加请求头（JSON）">
							<JsonArea
								value={provider.headers}
								onChange={(headers) => setProvider({ ...provider, headers: headers as Record<string, string> })}
							/>
						</Field>
						<Field label="来源选项（JSON）" help="例如 OpenAI 兼容接口可用 max_tokens_field 指定输出上限的字段名。">
							<JsonArea value={provider.options} onChange={(options) => setProvider({ ...provider, options })} />
						</Field>
						<Check label="启用" value={provider.enabled ?? true} onChange={(enabled) => setProvider({ ...provider, enabled })} />
					</Advanced>
				</Dialog>
			)}
			{model && (
				<Dialog
					title={model.id ? "编辑模型" : "添加模型"}
					onClose={() => setModel(null)}
					onSave={async () => {
						const saved = await api<Model>("PUT", "models", model);
						const use = catalog.find((m) => m.id === saved.model)?.use ?? "chat";
						if (!model.id && use === "chat" && !data.routes.chat?.length) {
							await api("PUT", "routes/chat", { models: [saved.id] });
						}
						await reload();
					}}
				>
					<Field
						label="模型标识"
						help={catalog.length > 0 ? `可以从来源提供的 ${catalog.length} 个模型中选择。` : "填写服务商文档中的模型名称。"}
					>
						<Text
							required
							list="catalog"
							value={model.model ?? ""}
							onChange={(value) =>
								setModel({ ...model, model: value, vision: catalog.find((m) => m.id === value)?.vision || model.vision })
							}
						/>
						<datalist id="catalog">
							{catalog.map((m) => (
								<option key={m.id} value={m.id}>
									{USES[m.use]}
								</option>
							))}
						</datalist>
					</Field>
					<Advanced>
						<Field label="显示名称">
							<Text value={model.name ?? ""} onChange={(name) => setModel({ ...model, name })} />
						</Field>
						<Field label="输出上限" help="单次回答的最大 token 数，0 表示使用默认值。">
							<NumberInput value={model.max_tokens ?? 0} onChange={(max_tokens) => setModel({ ...model, max_tokens })} />
						</Field>
						<Field label="附加参数（JSON）" help='合并进请求体，例如 {"temperature": 0.8}。'>
							<JsonArea value={model.extra} onChange={(extra) => setModel({ ...model, extra })} />
						</Field>
						<div class="pair">
							<Field label="输入价格" help="每百万 token，仅用于统计。">
								<NumberInput
									step={0.0001}
									value={model.price_input ?? 0}
									onChange={(price_input) => setModel({ ...model, price_input })}
								/>
							</Field>
							<Field label="输出价格">
								<NumberInput
									step={0.0001}
									value={model.price_output ?? 0}
									onChange={(price_output) => setModel({ ...model, price_output })}
								/>
							</Field>
						</div>
						<Check label="支持图片输入" value={model.vision ?? false} onChange={(vision) => setModel({ ...model, vision })} />
					</Advanced>
				</Dialog>
			)}
		</>
	);
}
