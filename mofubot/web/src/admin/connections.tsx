import { useState } from "react";
import { api, type Connections, type McpServer, type Site, type WebAccess } from "./api.ts";
import { AudienceFields, roomsOf } from "./audience.tsx";
import { FilesCard } from "./files.tsx";
import { Die } from "./icon.tsx";
import { change, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import {
	Area,
	Button,
	Card,
	Check,
	Choice,
	Dialog,
	Field,
	Hint,
	lines,
	Mini,
	Page,
	Problem,
	report,
	Seg,
	Strip,
	Tag,
	Text,
	toast,
	useAction,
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
	people: [],
	rooms: null,
	url: "",
	headers: {},
	command: [],
	env: {},
};

/** 填写中的 MCP 服务，请求头等按行编辑 */
interface Form {
	value: McpServer;
	local: boolean;
	headers: string;
	command: string;
	env: string;
}
const formOf = (value: McpServer): Form => ({
	value,
	local: value.command.length > 0,
	headers: pairs.from(value.headers, ": "),
	command: lines.from(value.command),
	env: pairs.from(value.env, "="),
});
const serverOf = ({ value, local, headers, command, env }: Form): McpServer =>
	local
		? { ...value, url: "", headers: {}, command: lines.to(command), env: pairs.to(env, "=") }
		: { ...value, headers: pairs.to(headers, ": "), command: [], env: {} };

/** 从名称取出能用作标识的部分，中文名称取不出来时按序号编 */
function idFrom(name: string, taken: string[]) {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "_")
			.replace(/^[^a-z]+|_+$/g, "")
			.slice(0, 24) || "mcp";
	for (let i = 1; ; i++) {
		const id = i === 1 ? base : `${base}${i}`;
		if (!taken.includes(id)) return id;
	}
}

export function ConnectionsPage() {
	const data = useData<Connections>("connections", ({ settings, status }) => {
		const waiting = settings.servers.some((s) => s.enabled && !status.find((v) => v.id === s.id)?.connected);
		return waiting && 3000;
	});
	const { sites } = useData<{ sites: Site[] }>("sites");
	const [editing, setEditing] = useState<{ form: Form; index: number } | null>(null);
	const [web, setWeb] = useState<WebAccess | null>(null);
	const { settings } = data;
	const save = (patch: Partial<Connections["settings"]>) => change("PUT", "connections", { ...settings, ...patch });
	const saveServer = (index: number, value: McpServer | null) =>
		save({ servers: settings.servers.toSpliced(index, 1, ...(value ? [value] : [])) });
	return (
		<Page title="连接">
			<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
				<Column className="gap-3.5">
					<WebCard data={data} onSave={(web) => save({ web })} onEdit={() => setWeb(settings.web)} />
					<FilesCard sites={sites} />
					{settings.servers.length > 0 && (
						<ul aria-label="MCP 服务" className="flex flex-col gap-3">
							{settings.servers.map((s, i) => {
								const status = data.status.find((v) => v.id === s.id);
								const state = !s.enabled
									? "已停用"
									: status?.connected
										? `${status.tools.length} 个工具`
										: status?.error
											? "没连上"
											: "连接中";
								return (
									<Strip
										key={s.id}
										tone={!s.enabled ? "off" : status?.connected ? "mint" : status?.error ? "pink" : "lemon"}
										media={<Die name={s.name} size={50} />}
										title={s.name}
										hint={status?.connected ? status.tools.join("，") || "没有提供工具" : s.url || s.command.join(" ")}
										actions={
											<>
												<Tag tone={!s.enabled ? "paper" : status?.connected ? "mint" : status?.error ? "pink" : "lemon"}>
													{state}
												</Tag>
												<Mini icon="edit" label={`设置 ${s.name}`} onClick={() => setEditing({ form: formOf(s), index: i })} />
											</>
										}
									>
										{s.enabled && status?.error && <Problem>{status.error}</Problem>}
									</Strip>
								);
							})}
						</ul>
					)}
				</Column>
				<Column>
					<AddServer
						sites={sites}
						onAdd={(form) =>
							save({
								servers: [
									...settings.servers,
									{
										...serverOf(form),
										id:
											form.value.id ||
											idFrom(
												form.value.name,
												settings.servers.map((s) => s.id),
											),
									},
								],
							})
						}
					/>
				</Column>
			</Columns>
			{web && <WebDialog value={web} data={data} sites={sites} onClose={() => setWeb(null)} onSave={(web) => save({ web })} />}
			{editing && (
				<Dialog
					title={editing.form.value.name}
					onClose={() => setEditing(null)}
					onSave={() => saveServer(editing.index, serverOf(editing.form))}
					actions={
						<Button
							kind="danger"
							icon="trash"
							label="删除"
							confirm={`删除“${editing.form.value.name}”？`}
							onClick={async () => {
								await saveServer(editing.index, null);
								setEditing(null);
							}}
						/>
					}
				>
					<Check
						label="启用"
						value={editing.form.value.enabled}
						onChange={(enabled) =>
							setEditing({ ...editing, form: { ...editing.form, value: { ...editing.form.value, enabled } } })
						}
					/>
					<ServerFields sites={sites} form={editing.form} onChange={(form) => setEditing({ ...editing, form })} />
				</Dialog>
			)}
		</Page>
	);
}

function WebCard({
	data: { settings, search_kinds },
	onSave,
	onEdit,
}: {
	data: Connections;
	onSave: (web: WebAccess) => Promise<unknown>;
	onEdit: () => void;
}) {
	const { web } = settings;
	const kind = search_kinds.find((k) => k.id === web.search);
	const first = search_kinds.find((k) => !k.needs_key);
	const flip = (patch: Partial<WebAccess>) => {
		onSave({ ...web, ...patch }).catch(report);
	};
	return (
		<Card
			tone="lilac"
			icon="web"
			title="联网"
			hint={kind ? `用${kind.label}搜索` : web.read ? "只读网页，不搜索" : "现在不能上网"}
			actions={
				<>
					{kind && (
						<Button
							onClick={async () => {
								const found = await api<{ service: string; results: number }>("POST", "connections/search");
								toast(`能用，由 ${found.service} 找到 ${found.results} 条`);
							}}
						>
							测一下
						</Button>
					)}
					<Mini icon="edit" label="设置联网" onClick={onEdit} />
				</>
			}
		>
			<div className="grid grid-cols-1 gap-x-9 sm:grid-cols-2">
				<Check
					label="搜索"
					value={web.search !== ""}
					onChange={(on) => flip({ search: on ? (first?.id ?? "") : "", base_url: "", api_key: "" })}
				/>
				<Check label="读网页" value={web.read} onChange={(read) => flip({ read })} />
				<Check label="聊天室里也能联网" value={roomsOf(web) !== "off"} onChange={(on) => flip({ rooms: on ? ["*"] : [] })} />
			</div>
			<Hint>读过外面的内容之后，要改数据的操作都会先问本人。</Hint>
		</Card>
	);
}

function WebDialog({
	value,
	data,
	sites,
	onClose,
	onSave,
}: {
	value: WebAccess;
	data: Connections;
	sites: Site[];
	onClose: () => void;
	onSave: (web: WebAccess) => Promise<unknown>;
}) {
	const [web, setWeb] = useState(value);
	const kind = data.search_kinds.find((k) => k.id === web.search);
	return (
		<Dialog title="联网" onClose={onClose} onSave={() => onSave(web)}>
			<Field label="用什么搜索" help={kind?.help}>
				<Choice
					value={web.search}
					onChange={(search) => setWeb({ ...web, search, base_url: "", api_key: "" })}
					options={[{ value: "", label: "不搜索" }, ...data.search_kinds.map((k) => ({ value: k.id, label: k.label }))]}
				/>
			</Field>
			{kind && (
				<Field label="地址" help={kind.default_base_url && "留空使用默认地址。"}>
					<Text value={web.base_url} placeholder={kind.default_base_url} onChange={(base_url) => setWeb({ ...web, base_url })} />
				</Field>
			)}
			{kind?.needs_key && (
				<Field label="密钥">
					<Text type="password" value={web.api_key} onChange={(api_key) => setWeb({ ...web, api_key })} />
				</Field>
			)}
			<AudienceFields value={web} sites={sites} onChange={(v) => setWeb({ ...web, ...v })} />
		</Dialog>
	);
}

function AddServer({ sites, onAdd }: { sites: Site[]; onAdd: (form: Form) => Promise<unknown> }) {
	const [form, setForm] = useState(() => formOf(EMPTY));
	const [state, run] = useAction();
	return (
		<Card dotted tape title="添加 MCP 服务" hint="它会多出一批工具。要改数据的，仍然先问本人。">
			<form
				className="flex flex-col gap-4"
				onSubmit={(e) => {
					e.preventDefault();
					void run(async () => {
						await onAdd(form);
						setForm(formOf(EMPTY));
					});
				}}
			>
				<ServerFields sites={sites} form={form} onChange={setForm} fresh />
				<Button type="submit" kind="primary" state={state}>
					连接
				</Button>
			</form>
		</Card>
	);
}

function ServerFields({
	form,
	sites,
	fresh,
	onChange,
}: {
	form: Form;
	sites: Site[];
	fresh?: boolean;
	onChange: (form: Form) => void;
}) {
	const { value } = form;
	const patch = (v: Partial<McpServer>) => onChange({ ...form, value: { ...value, ...v } });
	return (
		<>
			<Seg
				label="连接方式"
				value={form.local ? "command" : "url"}
				onChange={(v) => onChange({ ...form, local: v === "command" })}
				items={[
					["url", "网址"],
					["command", "本机程序"],
				]}
			/>
			<Field label="名称">
				<Text required value={value.name} placeholder="比如：日历" onChange={(name) => patch({ name })} />
			</Field>
			{form.local ? (
				<>
					<Field label="命令" help="每行一个参数，第一行是程序。它能读取 MofuBot 的数据，只运行你信任的程序。">
						<Area required rows={2} value={form.command} onChange={(command) => onChange({ ...form, command })} />
					</Field>
					<Field label="环境变量" help="每行一个，格式为 名称=值。">
						<Area rows={1} value={form.env} onChange={(env) => onChange({ ...form, env })} />
					</Field>
				</>
			) : (
				<>
					<Field label="地址">
						<Text
							type="url"
							required
							value={value.url}
							placeholder="https://example.com/mcp"
							onChange={(url) => patch({ url })}
						/>
					</Field>
					<Field label="请求头" help="没有就不填。每行一个，例如 Authorization: Bearer 密钥。">
						<Area rows={1} value={form.headers} onChange={(headers) => onChange({ ...form, headers })} />
					</Field>
				</>
			)}
			{fresh && (
				<Field label="标识" help="工具名称的前缀，用小写字母，添加后不能改。留空自动生成。">
					<Text value={value.id} placeholder="自动生成" onChange={(id) => patch({ id })} />
				</Field>
			)}
			<AudienceFields value={value} sites={sites} onChange={patch} />
		</>
	);
}
