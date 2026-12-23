import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight, Globe, KeyRound, Plus, Power, RefreshCw, Search, Trash2 } from "lucide-react";
import { Suspense, useState } from "react";
import { AddedSection } from "./added.tsx";
import { api, type CallEntry, type PersonaLibrary, type Settings, type Site, type SiteFunction } from "./api.ts";
import { ChatTab } from "./chat.tsx";
import { JournalTab } from "./journal.tsx";
import { change, read, refresh, useData } from "./query.ts";
import { TracesTab } from "./traces.tsx";
import {
	Button,
	Check,
	Choice,
	ColorInput,
	Copyable,
	Dialog,
	Empty,
	Field,
	Fields,
	Hint,
	IconSticker,
	Loading,
	NumberInput,
	PageHeader,
	Panel,
	Row,
	Rows,
	report,
	SaveBar,
	TabBar,
	Tag,
	Text,
	Wide,
} from "./ui.tsx";

const RISK = { read: "只读", write: "会修改", confirm: "需确认" };
const RISK_TONE = { read: "mint", write: "lemon", confirm: "peach" } as const;
const STATUS: Record<string, string> = {
	ok: "成功",
	error: "失败",
	rejected: "用户拒绝",
	confirmation_required: "已请本人确认",
	unknown: "未知",
	pending: "进行中",
};
const STATUS_TONE: Record<string, "mint" | "danger" | "lemon"> = { ok: "mint", error: "danger", unknown: "lemon" };

const TABS = {
	settings: "设置",
	chat: "聊天室",
	journal: "日记",
	functions: "功能",
	content: "内容检索",
	calls: "调用记录",
	traces: "回答过程",
};
type Tab = keyof typeof TABS;

function KeyDialog({ name, value, onClose }: { name: string; value: string; onClose: () => void }) {
	return (
		<Dialog title={`“${name}”的站点密钥`} onClose={onClose}>
			<p>只显示这一次。放在网站服务端的配置里，不要写进页面。</p>
			<Copyable text={value} />
		</Dialog>
	);
}

export function SitesPage() {
	const { sites } = useData<{ sites: Site[] }>("sites", () => 10_000);
	const [name, setName] = useState<string | null>(null);
	const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
	return (
		<>
			<PageHeader title="网站">
				<Button kind="primary" icon={Plus} onClick={() => setName("")}>
					添加网站
				</Button>
			</PageHeader>
			{sites.length === 0 && <Empty>还没有网站接入。添加后把站点密钥填到网站的配置里，它会自己连过来。</Empty>}
			{sites.map((s) => (
				<Link
					key={s.id}
					to="/sites/$site/{-$tab}"
					params={{ site: s.id }}
					className="rounded-3xl transition-transform hover:-translate-y-0.5"
				>
					<Panel
						media={<IconSticker icon={Globe} tone={s.online ? "mint" : "lemon"} className="-rotate-6" />}
						title={
							<>
								{s.hello.name || s.name} <Tag tone={s.online ? "mint" : "lemon"}>{s.online ? "已连接" : "未连接"}</Tag>{" "}
								{!s.enabled && <Tag>已停用</Tag>}
							</>
						}
						hint={`${s.hello.url || "等待网站连接"}，${s.documents} 份内容，${s.functions} 项功能`}
						actions={<ChevronRight className="size-5 text-muted-foreground" aria-hidden />}
					/>
				</Link>
			))}
			{name !== null && (
				<Dialog
					title="添加网站"
					saveLabel="添加"
					onClose={() => setName(null)}
					onSave={async () => {
						const { key } = await change<{ key: string }>("POST", "sites", { name });
						setCreated({ name, key });
					}}
				>
					<Field label="名称">
						<Text required value={name} onChange={setName} />
					</Field>
				</Dialog>
			)}
			{created && <KeyDialog name={created.name} value={created.key} onClose={() => setCreated(null)} />}
		</>
	);
}

export function SitePage() {
	const { site: id, tab: chosen = "" } = useParams({ from: "/sites/$site/{-$tab}" });
	const { sites } = useData<{ sites: Site[] }>("sites");
	const navigate = useNavigate();
	const site = sites.find((s) => s.id === id);
	if (!site) return <Navigate to="/sites" replace />;
	const tab = chosen in TABS ? (chosen as Tab) : "settings";
	const base = `sites/${site.id}`;
	return (
		<>
			<PageHeader title={site.hello.name || site.name} back={() => navigate({ to: "/sites" })} />
			<TabBar
				label="网站设置"
				value={tab}
				items={Object.entries(TABS) as [Tab, string][]}
				onChange={(next) =>
					navigate({ to: "/sites/$site/{-$tab}", params: { site: site.id, tab: next }, replace: true, resetScroll: false })
				}
			/>
			<Suspense key={base} fallback={<Loading />}>
				{tab === "settings" && <SettingsTab base={base} site={site} />}
				{tab === "chat" && <ChatTab base={base} />}
				{tab === "journal" && <JournalTab base={base} />}
				{tab === "functions" && <FunctionsTab base={base} />}
				{tab === "content" && <ContentTab base={base} />}
				{tab === "calls" && <CallsTab base={base} />}
				{tab === "traces" && <TracesTab base={base} />}
			</Suspense>
		</>
	);
}

function SettingsTab({ base, site }: { base: string; site: Site }) {
	const navigate = useNavigate();
	const saved = useData<Settings>(`${base}/settings`);
	const personas = useData<PersonaLibrary>("personas");
	const [draft, setDraft] = useState<Settings | null>(null);
	const [key, setKey] = useState("");
	const value = draft ?? saved;
	const patch = (v: Partial<Settings>) => setDraft({ ...value, ...v });
	const { widget, limits } = value;
	const limit = (name: keyof Settings["limits"]) => ({
		value: limits[name],
		onChange: (v: number) => patch({ limits: { ...limits, [name]: v } }),
	});
	return (
		<>
			<Panel title="基本">
				<Fields>
					<Field label="人设">
						<Choice
							value={value.persona_id}
							onChange={(persona_id) => patch({ persona_id })}
							options={[
								...personas.personas.map((p) => ({ value: p.id, label: p.name, group: "我的" })),
								{ value: "", label: personas.default.name, group: "内置" },
								...personas.presets.map((p) => ({ value: p.id, label: p.name, group: "内置" })),
							]}
						/>
					</Field>
					<Field label="时区">
						<Text list="timezones" value={value.timezone} onChange={(timezone) => patch({ timezone })} />
						<datalist id="timezones">
							{Intl.supportedValuesOf("timeZone").map((zone) => (
								<option key={zone} value={zone} />
							))}
						</datalist>
					</Field>
					<Field label="对话保留天数" help="0 表示一直保留。">
						<NumberInput value={value.retention_days} onChange={(retention_days) => patch({ retention_days })} />
					</Field>
				</Fields>
				<Check
					label="保留长期记忆"
					help="聊天窗口里按登录用户，聊天室里按聊天室，互不相通。关闭后不再记也不再用，已有的不删除。"
					value={value.memory}
					onChange={(memory) => patch({ memory })}
				/>
			</Panel>
			<Panel title="聊天窗口" hint="在网站角落里单独和它对话的窗口。">
				<Check
					label="在网站上显示聊天窗口"
					value={widget.enabled}
					onChange={(enabled) => patch({ widget: { ...widget, enabled } })}
				/>
				{widget.enabled && (
					<>
						<Check
							label="允许未登录的访客对话"
							value={value.guests_allowed}
							onChange={(guests_allowed) => patch({ guests_allowed })}
						/>
						<Fields>
							<Field label="窗口颜色">
								<ColorInput value={widget.color} onChange={(color) => patch({ widget: { ...widget, color } })} />
							</Field>
							<Field label="窗口位置">
								<Choice
									value={widget.position}
									onChange={(position) => patch({ widget: { ...widget, position } })}
									options={[
										{ value: "right", label: "右下角" },
										{ value: "left", label: "左下角" },
									]}
								/>
							</Field>
							<Wide>
								<Field
									label="嵌入代码"
									help={`放在页面末尾。允许嵌入的来源由网站登记：${(site.hello.origins ?? []).join("，") || "还没有登记"}`}
								>
									<Copyable
										text={`<script src="${new URL("../widget.js", location.href).href}" data-site="${site.id}" defer></script>`}
									/>
								</Field>
							</Wide>
						</Fields>
					</>
				)}
			</Panel>
			<Panel title="每天的用量" hint="0 表示不限制。访客按来源地址计算，后三项按整个网站合计。">
				<Fields>
					<Field label="每位访客的消息数">
						<NumberInput {...limit("guest_messages")} />
					</Field>
					<Field label="每位登录用户的消息数">
						<NumberInput {...limit("user_messages")} />
					</Field>
					<Field label="token" help="用来控制费用。">
						<NumberInput {...limit("tokens")} />
					</Field>
					<Field label="生成图片数">
						<NumberInput {...limit("pictures")} />
					</Field>
					<Field label="语音条数">
						<NumberInput {...limit("voices")} />
					</Field>
				</Fields>
			</Panel>
			<SaveBar onSave={async () => setDraft(await change<Settings>("PUT", `${base}/settings`, value))} />
			<Panel title="管理网站">
				<div className="flex flex-wrap gap-2">
					<Button icon={Power} onClick={() => change("PATCH", base, { enabled: !site.enabled })}>
						{site.enabled ? "停用网站" : "启用网站"}
					</Button>
					<Button
						icon={KeyRound}
						confirm="重新生成后旧密钥立即失效，网站需要换上新密钥才能连接。继续？"
						onClick={async () => setKey((await api<{ key: string }>("POST", `${base}/key`)).key)}
					>
						重新生成密钥
					</Button>
					<Button
						kind="danger"
						icon={Trash2}
						confirm={`删除“${site.name}”以及它的内容、对话和记录？此操作不能撤销。`}
						onClick={async () => {
							await api("DELETE", base);
							await navigate({ to: "/sites", replace: true });
							await refresh();
						}}
					>
						删除网站
					</Button>
				</div>
			</Panel>
			{key && <KeyDialog name={site.name} value={key} onClose={() => setKey("")} />}
		</>
	);
}

function FunctionsTab({ base }: { base: string }) {
	const { functions } = useData<{ functions: SiteFunction[] }>(`${base}/functions`);
	const settings = useData<Settings>(`${base}/settings`);
	const [query, setQuery] = useState("");
	const disabled = new Set(settings.disabled_functions);
	const match = (f: SiteFunction) =>
		`${f.title} ${f.name} ${f.group} ${f.description}`.toLowerCase().includes(query.toLowerCase());
	const groups = Map.groupBy(functions.filter(match), (f) => f.group || "其他");
	const toggle = async (names: string[], enabled: boolean) => {
		const next = new Set(disabled);
		for (const name of names) enabled ? next.delete(name) : next.add(name);
		await change("PUT", `${base}/settings`, { ...settings, disabled_functions: [...next] });
	};
	return (
		<>
			<Hint>功能由网站登记，执行时仍按用户在网站里的权限校验。关掉后助手不再使用它。</Hint>
			<Text type="search" aria-label="筛选功能" placeholder="筛选功能" value={query} onChange={setQuery} />
			{groups.size === 0 && <Empty>没有符合的功能。</Empty>}
			{[...groups].map(([group, list]) => {
				const off = list.some((f) => disabled.has(f.name));
				return (
					<Panel
						key={group}
						title={group}
						actions={
							<Button
								onClick={() =>
									toggle(
										list.map((f) => f.name),
										off,
									)
								}
							>
								{off ? "全部启用" : "全部停用"}
							</Button>
						}
					>
						<Rows>
							{list.map((f) => (
								<li key={f.name} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
									<Check
										label={f.title || f.name}
										help={f.description}
										value={!disabled.has(f.name)}
										onChange={(value) => {
											toggle([f.name], value).catch(report);
										}}
									/>
									<div className="flex flex-wrap gap-1.5">
										<Tag tone={RISK_TONE[f.risk]}>{RISK[f.risk]}</Tag>
										{f.public && <Tag>访客可用</Tag>}
										{f.admin && <Tag>仅管理员</Tag>}
										{f.target === "page" && <Tag>页面执行</Tag>}
									</div>
								</li>
							))}
						</Rows>
					</Panel>
				);
			})}
		</>
	);
}

function ContentTab({ base }: { base: string }) {
	const [query, setQuery] = useState("");
	const [search, setSearch] = useState("");
	const { data } = useQuery({
		...read<{ hits: { id: string; title: string; url: string; excerpt: string; updated_at: string }[] }>(
			`${base}/search?q=${encodeURIComponent(search)}`,
		),
		placeholderData: keepPreviousData,
	});
	return (
		<>
			<AddedSection base={base} />
			<Hint>这里看到的就是助手能检索到的内容。留空显示最近更新。</Hint>
			<form
				className="flex gap-2"
				onSubmit={(e) => {
					e.preventDefault();
					setSearch(query);
				}}
			>
				<Text type="search" aria-label="检索内容" value={query} onChange={setQuery} placeholder="试着搜一下" />
				<Button type="submit" icon={Search}>
					检索
				</Button>
			</form>
			{data?.hits.length === 0 && <Empty>没有结果。</Empty>}
			{data?.hits.map((h) => (
				<Panel
					key={h.id}
					title={
						h.url ? (
							<a href={h.url} target="_blank" rel="noreferrer" className="text-link underline underline-offset-4">
								{h.title}
							</a>
						) : (
							h.title
						)
					}
					hint={`${h.id}，${new Date(h.updated_at).toLocaleString()}`}
				>
					<p className="wrap-anywhere line-clamp-3">{h.excerpt}</p>
				</Panel>
			))}
		</>
	);
}

function CallsTab({ base }: { base: string }) {
	const { calls } = useData<{ calls: CallEntry[] }>(`${base}/calls`);
	return (
		<Panel title="最近 200 次功能调用" actions={<Button icon={RefreshCw} label="刷新" onClick={refresh} />}>
			{calls.length === 0 && <Empty>还没有调用。</Empty>}
			<Rows>
				{calls.map((c) => (
					<Row
						key={c.id}
						title={
							<>
								<code>{c.function}</code> <Tag tone={STATUS_TONE[c.status]}>{STATUS[c.status] ?? c.status}</Tag>
							</>
						}
						hint={
							<>
								{new Date(c.created_at).toLocaleString()}，{c.user_id}
								{c.message && `，${c.message}`}
							</>
						}
					>
						<code className="wrap-anywhere line-clamp-3 font-mono text-xs">{c.arguments}</code>
					</Row>
				))}
			</Rows>
		</Panel>
	);
}
