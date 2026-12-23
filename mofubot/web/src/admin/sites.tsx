import { useState } from "preact/hooks";
import { api, type CallEntry, type PersonaLibrary, type Settings, type Site, type SiteFunction } from "./api.ts";
import { ChatTab } from "./chat.tsx";
import { JournalTab } from "./journal.tsx";
import { TracesTab } from "./traces.tsx";
import { Button, Check, Field, NumberInput, Text, toast, useLoad } from "./ui.tsx";

const RISK = { read: "只读", write: "会修改", confirm: "需确认" };
const STATUS: Record<string, string> = { ok: "成功", error: "失败", rejected: "用户拒绝", unknown: "未知", pending: "进行中" };

export function SitesPage() {
	const [data, reload] = useLoad(() => api<{ sites: Site[] }>("GET", "sites"));
	const [selected, setSelected] = useState("");
	const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
	if (!data) return null;
	const current = data.sites.find((s) => s.id === selected);
	if (current) return <SiteDetail key={current.id} site={current} back={() => setSelected("")} reload={reload} />;
	return (
		<>
			<header>
				<h1>网站</h1>
				<Button
					kind="primary"
					onClick={async () => {
						const name = window.prompt("网站名称")?.trim();
						if (!name) return;
						const { key } = await api<{ key: string }>("POST", "sites", { name });
						setCreated({ name, key });
						await reload();
					}}
				>
					添加网站
				</Button>
			</header>
			{created && (
				<section class="notice">
					<h2>“{created.name}”的站点密钥</h2>
					<p>只显示这一次。放在网站服务端的配置里，不要写进页面。</p>
					<code class="block">{created.key}</code>
					<Button onClick={() => setCreated(null)}>我已保存</Button>
				</section>
			)}
			{data.sites.length === 0 && <p class="empty">还没有网站接入。</p>}
			{data.sites.map((s) => (
				<section key={s.id} class="row">
					<span class={`status ${s.online ? "on" : ""}`} role="img" aria-label={s.online ? "已连接" : "未连接"} />
					<div class="grow">
						<h2>
							{s.hello.name || s.name} {!s.enabled && <span class="tag">已停用</span>}
						</h2>
						<p class="hint">
							{s.hello.url || "等待网站连接"}，{s.documents} 份内容，{s.functions} 项功能
						</p>
					</div>
					<Button onClick={() => setSelected(s.id)}>管理</Button>
				</section>
			))}
		</>
	);
}

function SiteDetail({ site, back, reload }: { site: Site; back: () => void; reload: () => Promise<void> }) {
	const [tab, setTab] = useState("settings");
	const base = `sites/${site.id}`;
	const tabs = {
		settings: "设置",
		chat: "聊天室",
		journal: "日记",
		functions: "功能",
		content: "内容检索",
		calls: "调用记录",
		traces: "回答过程",
	};
	return (
		<>
			<header>
				<h1>{site.hello.name || site.name}</h1>
				<Button onClick={back}>返回</Button>
			</header>
			<nav class="tabs">
				{Object.entries(tabs).map(([id, label]) => (
					<button key={id} type="button" aria-current={tab === id} onClick={() => setTab(id)}>
						{label}
					</button>
				))}
			</nav>
			{tab === "settings" && <SettingsTab base={base} site={site} back={back} reload={reload} />}
			{tab === "chat" && <ChatTab base={base} />}
			{tab === "journal" && <JournalTab base={base} />}
			{tab === "functions" && <FunctionsTab base={base} />}
			{tab === "content" && <ContentTab base={base} />}
			{tab === "calls" && <CallsTab base={base} />}
			{tab === "traces" && <TracesTab base={base} />}
		</>
	);
}

function SettingsTab({ base, site, back, reload }: { base: string; site: Site; back: () => void; reload: () => Promise<void> }) {
	const [saved] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [personas] = useLoad(() => api<PersonaLibrary>("GET", "personas"));
	const [draft, setDraft] = useState<Settings | null>(null);
	const value = draft ?? saved;
	if (!value || !personas) return null;
	const patch = (v: Partial<Settings>) => setDraft({ ...value, ...v });
	const { widget, limits } = value;
	return (
		<>
			<section class="fields">
				<Field label="人设">
					<select value={value.persona_id} onChange={(e) => patch({ persona_id: e.currentTarget.value })}>
						<option value="">{personas.default.name}（内置）</option>
						{personas.presets.map((p) => (
							<option key={p.id} value={p.id}>
								{p.name}（内置）
							</option>
						))}
						{personas.personas.map((p) => (
							<option key={p.id} value={p.id}>
								{p.name}
							</option>
						))}
					</select>
				</Field>
				<Field label="时区">
					<Text value={value.timezone} onChange={(timezone) => patch({ timezone })} />
				</Field>
				<div class="pair">
					<Field label="窗口颜色">
						<input
							type="color"
							value={widget.color}
							onInput={(e) => patch({ widget: { ...widget, color: e.currentTarget.value } })}
						/>
					</Field>
					<Field label="窗口位置">
						<select value={widget.position} onChange={(e) => patch({ widget: { ...widget, position: e.currentTarget.value } })}>
							<option value="right">右下角</option>
							<option value="left">左下角</option>
						</select>
					</Field>
				</div>
				<Check
					label="在网站上显示聊天窗口"
					value={widget.enabled}
					onChange={(enabled) => patch({ widget: { ...widget, enabled } })}
				/>
				<Check
					label="允许未登录的访客对话"
					value={value.guests_allowed}
					onChange={(guests_allowed) => patch({ guests_allowed })}
				/>
				<Check label="为登录用户保留长期记忆" value={value.memory} onChange={(memory) => patch({ memory })} />
				<div class="pair">
					<Field label="访客每天消息数" help="按来源地址计算，0 表示不限制。">
						<NumberInput
							value={limits.guest_messages}
							onChange={(guest_messages) => patch({ limits: { ...limits, guest_messages } })}
						/>
					</Field>
					<Field label="登录用户每天消息数">
						<NumberInput
							value={limits.user_messages}
							onChange={(user_messages) => patch({ limits: { ...limits, user_messages } })}
						/>
					</Field>
				</div>
				<div class="pair">
					<Field label="每天 token 上限" help="整个网站合计，用来控制费用。">
						<NumberInput value={limits.tokens} onChange={(tokens) => patch({ limits: { ...limits, tokens } })} />
					</Field>
					<Field label="每天生成图片数" help="整个网站合计，0 表示不限制。">
						<NumberInput value={limits.pictures} onChange={(pictures) => patch({ limits: { ...limits, pictures } })} />
					</Field>
				</div>
				<div class="pair">
					<Field label="每天语音条数" help="在聊天室里发出的语音，0 表示不限制。">
						<NumberInput value={limits.voices} onChange={(voices) => patch({ limits: { ...limits, voices } })} />
					</Field>
					<Field label="对话保留天数" help="0 表示一直保留。">
						<NumberInput value={value.retention_days} onChange={(retention_days) => patch({ retention_days })} />
					</Field>
				</div>
				<div class="row">
					<Button
						kind="primary"
						onClick={async () => {
							setDraft(await api<Settings>("PUT", `${base}/settings`, value));
							toast("已保存");
						}}
					>
						保存
					</Button>
				</div>
			</section>
			<section>
				<h2>嵌入代码</h2>
				<p class="hint">放在页面末尾。允许嵌入的来源由网站登记：{(site.hello.origins ?? []).join("，") || "还没有登记"}</p>
				<code class="block">{`<script src="${new URL("../widget.js", location.href).href}" data-site="${site.id}" defer></script>`}</code>
			</section>
			<section class="row">
				<Button
					onClick={async () => {
						await api("PATCH", base, { enabled: !site.enabled });
						await reload();
					}}
				>
					{site.enabled ? "停用网站" : "启用网站"}
				</Button>
				<Button
					confirm="重新生成后旧密钥立即失效，网站需要换上新密钥才能连接。继续？"
					onClick={async () => {
						const { key } = await api<{ key: string }>("POST", `${base}/key`);
						window.prompt("新的站点密钥，只显示一次", key);
					}}
				>
					重新生成密钥
				</Button>
				<Button
					kind="danger"
					confirm={`删除“${site.name}”以及它的内容、对话和记录？此操作不能撤销。`}
					onClick={async () => {
						await api("DELETE", base);
						await reload();
						back();
					}}
				>
					删除网站
				</Button>
			</section>
		</>
	);
}

function FunctionsTab({ base }: { base: string }) {
	const [data] = useLoad(() => api<{ functions: SiteFunction[] }>("GET", `${base}/functions`));
	const [settings, reload] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [query, setQuery] = useState("");
	if (!data || !settings) return null;
	const disabled = new Set(settings.disabled_functions);
	const match = (f: SiteFunction) =>
		`${f.title} ${f.name} ${f.group} ${f.description}`.toLowerCase().includes(query.toLowerCase());
	const groups = Map.groupBy(data.functions.filter(match), (f) => f.group || "其他");
	const toggle = async (names: string[], enabled: boolean) => {
		const next = new Set(disabled);
		for (const name of names) enabled ? next.delete(name) : next.add(name);
		await api("PUT", `${base}/settings`, { ...settings, disabled_functions: [...next] });
		await reload();
	};
	return (
		<>
			<p class="hint">功能由网站登记，执行时仍按用户在网站里的权限校验。取消勾选后助手不再使用它。</p>
			<Text type="search" placeholder="筛选功能" value={query} onChange={setQuery} />
			{[...groups].map(([group, list]) => (
				<section key={group}>
					<div class="row">
						<h2 class="grow">{group}</h2>
						<Button
							onClick={() =>
								toggle(
									list.map((f) => f.name),
									list.some((f) => disabled.has(f.name)),
								)
							}
						>
							{list.some((f) => disabled.has(f.name)) ? "全部启用" : "全部停用"}
						</Button>
					</div>
					<table>
						<tbody>
							{list.map((f) => (
								<tr key={f.name}>
									<th scope="row">
										<Check
											label={f.title || f.name}
											value={!disabled.has(f.name)}
											onChange={(value) => toggle([f.name], value)}
										/>
										<small>{f.description}</small>
									</th>
									<td class="tags">
										<span class={`tag ${f.risk}`}>{RISK[f.risk]}</span>
										{f.public && <span class="tag">访客可用</span>}
										{f.admin && <span class="tag">仅管理员</span>}
										{f.target === "page" && <span class="tag">页面执行</span>}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</section>
			))}
		</>
	);
}

function ContentTab({ base }: { base: string }) {
	const [query, setQuery] = useState("");
	const [search, setSearch] = useState("");
	const [data] = useLoad(
		() =>
			api<{ hits: { id: string; title: string; url: string; excerpt: string; updated_at: string }[] }>(
				"GET",
				`${base}/search?q=${encodeURIComponent(search)}`,
			),
		search,
	);
	return (
		<>
			<p class="hint">这里看到的就是助手能检索到的内容。留空显示最近更新。</p>
			<form
				class="row"
				onSubmit={(e) => {
					e.preventDefault();
					setSearch(query);
				}}
			>
				<Text type="search" value={query} onChange={setQuery} placeholder="试着搜一下" />
				<Button type="submit">检索</Button>
			</form>
			{data?.hits.length === 0 && <p class="empty">没有结果。</p>}
			{data?.hits.map((h) => (
				<section key={h.id}>
					<h2>
						<a href={h.url} target="_blank" rel="noreferrer">
							{h.title}
						</a>
					</h2>
					<p class="hint">
						<code>{h.id}</code>，{new Date(h.updated_at).toLocaleString()}
					</p>
					<p class="clamp">{h.excerpt}</p>
				</section>
			))}
		</>
	);
}

function CallsTab({ base }: { base: string }) {
	const [data, reload] = useLoad(() => api<{ calls: CallEntry[] }>("GET", `${base}/calls`));
	return (
		<>
			<div class="row">
				<p class="hint grow">最近 200 次功能调用。</p>
				<Button onClick={reload}>刷新</Button>
			</div>
			{data?.calls.length === 0 && <p class="empty">还没有调用。</p>}
			<div class="scroll">
				<table>
					<tbody>
						{data?.calls.map((c) => (
							<tr key={c.id}>
								<th scope="row">
									<code>{c.function}</code>
									<small>
										{new Date(c.created_at).toLocaleString()}，{c.user_id}
									</small>
								</th>
								<td>
									<code class="clamp">{c.arguments}</code>
								</td>
								<td>
									<span class={`tag ${c.status}`}>{STATUS[c.status] ?? c.status}</span>
									{c.message && <small>{c.message}</small>}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
}
