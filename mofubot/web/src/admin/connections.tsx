import { Cable, FlaskConical, Globe, Plus, Trash2 } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { api, type Connections, type McpServer, type Site, type WebAccess } from "./api.ts";
import { AudienceFields } from "./audience.tsx";
import {
	Area,
	Button,
	Check,
	Choice,
	Dialog,
	Field,
	Hint,
	IconSticker,
	Loading,
	lines,
	PageHeader,
	Panel,
	Problem,
	Tag,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

const pairs = {
	from: (value: Record<string, string>, separator: string) =>
		lines.from(Object.entries(value).map(([k, v]) => `${k}${separator}${v}`)),
	to: (value: string, separator: string) =>
		Object.fromEntries(
			lines.to(value).map((line) => {
				const at = line.indexOf(separator.trim());
				return at < 0 ? [line.trim(), ""] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
			}),
		),
};

const EMPTY: McpServer = {
	id: "",
	name: "",
	enabled: true,
	access: "users",
	sites: [],
	url: "",
	headers: {},
	command: [],
	env: {},
};

export function ConnectionsPage() {
	const [data, reload] = useLoad(async () => {
		const [connections, { sites }] = await Promise.all([
			api<Connections>("GET", "connections"),
			api<{ sites: Site[] }>("GET", "sites"),
		]);
		return { ...connections, sites };
	});
	const [web, setWeb] = useState<WebAccess | null>(null);
	const [server, setServer] = useState<{ value: McpServer; index: number } | null>(null);
	const waiting = data?.settings.servers.some((s) => s.enabled && !data.status.find((v) => v.id === s.id)?.connected);
	useEffect(() => {
		if (!waiting) return;
		const timer = setInterval(reload, 3000);
		return () => clearInterval(timer);
	}, [waiting, reload]);
	if (!data) return <Loading />;
	const { settings } = data;
	const kind = data.search_kinds.find((k) => k.id === settings.web.search);
	const save = async (change: Partial<Connections["settings"]>) => {
		await api("PUT", "connections", { ...settings, ...change });
		await reload();
	};
	const saveServer = (index: number, value: McpServer | null) => {
		const servers = [...settings.servers];
		servers.splice(index, 1, ...(value ? [value] : []));
		return save({ servers });
	};
	return (
		<>
			<PageHeader title="连接">
				<Button kind="primary" icon={Plus} onClick={() => setServer({ value: EMPTY, index: settings.servers.length })}>
					添加 MCP 服务
				</Button>
			</PageHeader>
			<Hint>读过网站以外的内容之后，会修改数据的操作都要用户同意才会执行。</Hint>
			<Panel
				media={<IconSticker icon={Globe} tone="sky" />}
				title="联网"
				hint={`检索：${kind?.label ?? "未启用"}，读取网页：${settings.web.read ? "已启用" : "未启用"}`}
				actions={
					<>
						{kind && (
							<Button
								icon={FlaskConical}
								onClick={async () => {
									const found = await api<{ service: string; results: number }>("POST", "connections/search");
									toast(`正常：由 ${found.service} 找到 ${found.results} 条结果`);
								}}
							>
								测试检索
							</Button>
						)}
						<Button onClick={() => setWeb(settings.web)}>设置</Button>
					</>
				}
			>
				{settings.web.access !== "all" && <Hint>聊天室里不能联网：使用范围需要选“所有人”。</Hint>}
			</Panel>
			{settings.servers.map((s, i) => {
				const status = data.status.find((v) => v.id === s.id);
				const state = !s.enabled ? "已停用" : status?.connected ? "已连接" : status?.error ? "连接失败" : "连接中";
				return (
					<Panel
						key={s.id}
						media={<IconSticker icon={Cable} tone="lilac" />}
						title={
							<>
								{s.name} <Tag tone={status?.connected ? "mint" : status?.error ? "danger" : undefined}>{state}</Tag>
							</>
						}
						hint={s.url || s.command.join(" ")}
						actions={
							<>
								<Button onClick={() => saveServer(i, { ...s, enabled: !s.enabled })}>{s.enabled ? "停用" : "启用"}</Button>
								<Button onClick={() => setServer({ value: s, index: i })}>设置</Button>
								<Button
									kind="danger"
									icon={Trash2}
									label={`删除 ${s.name}`}
									confirm={`删除“${s.name}”？`}
									onClick={() => saveServer(i, null)}
								/>
							</>
						}
					>
						{status?.connected && <Hint>{status.tools.join("，") || "没有提供工具"}</Hint>}
						{status?.error && <Problem>{status.error}</Problem>}
					</Panel>
				);
			})}
			{web && (
				<Dialog title="联网设置" onClose={() => setWeb(null)} onSave={() => save({ web })}>
					<Field label="检索服务" help={data.search_kinds.find((k) => k.id === web.search)?.help}>
						<Choice
							value={web.search}
							onChange={(search) => setWeb({ ...web, search, base_url: "", api_key: "" })}
							options={[{ value: "", label: "不启用" }, ...data.search_kinds.map((k) => ({ value: k.id, label: k.label }))]}
						/>
					</Field>
					{data.search_kinds
						.filter((k) => k.id === web.search)
						.map((k) => (
							<Fragment key={k.id}>
								<Field label="地址" help={k.default_base_url && "留空使用默认地址。"}>
									<Text
										value={web.base_url}
										placeholder={k.default_base_url}
										onChange={(base_url) => setWeb({ ...web, base_url })}
									/>
								</Field>
								{k.needs_key && (
									<Field label="密钥">
										<Text type="password" value={web.api_key} onChange={(api_key) => setWeb({ ...web, api_key })} />
									</Field>
								)}
							</Fragment>
						))}
					<Check label="允许读取网页" value={web.read} onChange={(read) => setWeb({ ...web, read })} />
					<AudienceFields value={web} sites={data.sites} onChange={(v) => setWeb({ ...web, ...v })} />
				</Dialog>
			)}
			{server && (
				<ServerDialog
					value={server.value}
					fixed={server.index < settings.servers.length}
					sites={data.sites}
					onClose={() => setServer(null)}
					onSave={(value) => saveServer(server.index, value)}
				/>
			)}
		</>
	);
}

function ServerDialog({
	value,
	fixed,
	sites,
	onClose,
	onSave,
}: {
	value: McpServer;
	fixed: boolean;
	sites: Site[];
	onClose: () => void;
	onSave: (value: McpServer) => Promise<unknown>;
}) {
	const [draft, setDraft] = useState(value);
	const [local, setLocal] = useState(value.command.length > 0);
	const [headers, setHeaders] = useState(() => pairs.from(value.headers, ": "));
	const [command, setCommand] = useState(() => lines.from(value.command));
	const [env, setEnv] = useState(() => pairs.from(value.env, "="));
	const patch = (v: Partial<McpServer>) => setDraft({ ...draft, ...v });
	return (
		<Dialog
			title={fixed ? `设置 ${value.name}` : "添加 MCP 服务"}
			onClose={onClose}
			onSave={() =>
				onSave(
					local
						? { ...draft, url: "", headers: {}, command: lines.to(command), env: pairs.to(env, "=") }
						: { ...draft, headers: pairs.to(headers, ": "), command: [], env: {} },
				)
			}
		>
			<Field label="名称">
				<Text required value={draft.name} onChange={(name) => patch({ name })} />
			</Field>
			{!fixed && (
				<Field label="标识" help="用作工具名称的前缀，小写字母开头，例如 github。添加后不能修改。">
					<Text required value={draft.id} onChange={(id) => patch({ id })} />
				</Field>
			)}
			<Field label="连接方式">
				<Choice
					value={local ? "command" : "url"}
					onChange={(v) => setLocal(v === "command")}
					options={[
						{ value: "url", label: "HTTP 地址" },
						{ value: "command", label: "在服务器上启动程序" },
					]}
				/>
			</Field>
			{local ? (
				<>
					<Field label="命令" help="每行一个参数，第一行是程序。它能读取 MofuBot 的数据，只运行你信任的程序。">
						<Area rows={3} value={command} onChange={setCommand} />
					</Field>
					<Field label="环境变量" help="每行一个，格式为 名称=值。">
						<Area rows={2} value={env} onChange={setEnv} />
					</Field>
				</>
			) : (
				<>
					<Field label="地址">
						<Text
							type="url"
							required
							value={draft.url}
							placeholder="https://example.com/mcp"
							onChange={(url) => patch({ url })}
						/>
					</Field>
					<Field label="请求头" help="每行一个，格式为 名称: 值，例如 Authorization: Bearer 密钥。">
						<Area rows={2} value={headers} onChange={setHeaders} />
					</Field>
				</>
			)}
			<AudienceFields value={draft} sites={sites} onChange={patch} />
		</Dialog>
	);
}
