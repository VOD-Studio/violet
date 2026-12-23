import { Suspense, useState } from "react";
import { moment } from "../shared/format.ts";
import type { AgentRun, ExternalAgent, Site } from "./api.ts";
import { AudienceFields } from "./audience.tsx";
import { Die } from "./icon.tsx";
import { idFrom, pairs } from "./pairs.ts";
import { useData } from "./query.ts";
import { Area, Button, Card, Check, Dialog, Field, Hint, Loading, lines, Mini, Seg, Strip, Tag, Text, type Tone } from "./ui.tsx";

const EMPTY: ExternalAgent = {
	id: "",
	name: "",
	enabled: true,
	access: "admins",
	sites: [],
	people: [],
	rooms: null,
	skill: "",
	url: "",
	headers: {},
	command: [],
	env: {},
	dir: "",
};

/** 把写代码这类要很多步骤的任务交给别的智能体 */
export function AgentsCard({
	agents,
	sites,
	onSave,
}: {
	agents: ExternalAgent[];
	sites: Site[];
	onSave: (agents: ExternalAgent[]) => Promise<unknown>;
}) {
	const [open, setOpen] = useState<number | "runs" | null>(null);
	const close = () => setOpen(null);
	return (
		<>
			<Card
				tone="sky"
				icon="program"
				title="外部智能体"
				hint="写代码、整理大量文件这类活，可以交给它们去做"
				actions={
					<>
						<Button onClick={() => setOpen("runs")}>记录</Button>
						<Button icon="add" onClick={() => setOpen(agents.length)}>
							添加
						</Button>
					</>
				}
			>
				{agents.length === 0 ? (
					<Hint>支持 Agent Client Protocol 的都能接，比如 Codex、Claude Code 和 Gemini CLI。</Hint>
				) : (
					<ul aria-label="外部智能体" className="flex flex-col gap-2">
						{agents.map((a, i) => (
							<Strip
								key={a.id}
								tone="paper"
								media={<Die name={a.name} size={46} />}
								title={a.name}
								hint={a.skill || a.url || a.command.join(" ")}
								actions={
									<>
										{!a.enabled && <Tag>已停用</Tag>}
										<Mini icon="edit" label={`设置 ${a.name}`} onClick={() => setOpen(i)} />
									</>
								}
							/>
						))}
					</ul>
				)}
			</Card>
			{typeof open === "number" && (
				<AgentDialog
					value={agents[open] ?? EMPTY}
					sites={sites}
					onClose={close}
					onSave={(value) => {
						const id =
							value.id ||
							idFrom(
								value.name,
								agents.map((a) => a.id),
								"agent",
							);
						return onSave(agents.toSpliced(open, 1, { ...value, id }));
					}}
					onRemove={() => onSave(agents.toSpliced(open, 1))}
				/>
			)}
			{open === "runs" && (
				<Dialog title="交代过的任务" onClose={close}>
					<div className="min-h-84">
						<Suspense fallback={<Loading rows={3} tall />}>
							<Runs />
						</Suspense>
					</div>
				</Dialog>
			)}
		</>
	);
}

function AgentDialog({
	value,
	sites,
	onClose,
	onSave,
	onRemove,
}: {
	value: ExternalAgent;
	sites: Site[];
	onClose: () => void;
	onSave: (value: ExternalAgent) => Promise<unknown>;
	onRemove: () => Promise<unknown>;
}) {
	const [draft, setDraft] = useState(value);
	const [remote, setRemote] = useState(value.url !== "");
	const [command, setCommand] = useState(lines.from(value.command));
	const [env, setEnv] = useState(pairs.from(value.env, "="));
	const [headers, setHeaders] = useState(pairs.from(value.headers, ": "));
	const patch = (v: Partial<ExternalAgent>) => setDraft({ ...draft, ...v });
	return (
		<Dialog
			title={value.name || "添加外部智能体"}
			onClose={onClose}
			onSave={() =>
				onSave(
					remote
						? { ...draft, headers: pairs.to(headers, ": "), command: [], env: {} }
						: { ...draft, url: "", headers: {}, command: lines.to(command), env: pairs.to(env, "=") },
				)
			}
			actions={
				value.id && (
					<Button
						kind="danger"
						icon="trash"
						label="删除"
						confirm={`删除“${value.name}”？以前的记录会留着。`}
						onClick={async () => {
							await onRemove();
							onClose();
						}}
					/>
				)
			}
		>
			{value.id && <Check label="启用" value={draft.enabled} onChange={(enabled) => patch({ enabled })} />}
			<Seg
				label="在哪里运行"
				value={remote ? "url" : "command"}
				onChange={(v) => setRemote(v === "url")}
				items={[
					["command", "本机程序"],
					["url", "别的机器"],
				]}
			/>
			<Field label="名称">
				<Text required value={draft.name} placeholder="比如：Codex" onChange={(name) => patch({ name })} />
			</Field>
			<Field label="它擅长什么" help="MofuBot 看着这句话决定什么时候交给它。">
				<Text value={draft.skill} placeholder="比如：改这个网站的代码" onChange={(skill) => patch({ skill })} />
			</Field>
			{remote ? (
				<>
					<Field label="地址" help="用 WebSocket 转发 Agent Client Protocol 的地址。">
						<Text required value={draft.url} placeholder="wss://example.com/acp" onChange={(url) => patch({ url })} />
					</Field>
					<Field label="请求头" help="没有就不填。每行一个，例如 Authorization: Bearer 密钥。">
						<Area rows={1} value={headers} onChange={setHeaders} />
					</Field>
				</>
			) : (
				<>
					<Field label="命令" help="每行一个参数，第一行是程序。它能读写服务器上的文件，只运行你信任的程序。">
						<Area required rows={2} value={command} placeholder={"npx\n@agentclientprotocol/codex-acp"} onChange={setCommand} />
					</Field>
					<Field label="环境变量" help="每行一个，格式为 名称=值，比如它要用的密钥。">
						<Area rows={1} value={env} onChange={setEnv} />
					</Field>
				</>
			)}
			<Field label="在哪个文件夹里工作" help={remote ? "那台机器上的绝对路径。" : "留空使用 MofuBot 的工作区。"}>
				<Text value={draft.dir} placeholder="/srv/project" onChange={(dir) => patch({ dir })} />
			</Field>
			<AudienceFields value={draft} sites={sites} noRooms onChange={patch} />
		</Dialog>
	);
}

const STATUS: Record<AgentRun["status"], { tone: Tone; label: string }> = {
	running: { tone: "lemon", label: "正在做" },
	done: { tone: "mint", label: "做完了" },
	failed: { tone: "pink", label: "没做成" },
	stopped: { tone: "lilac", label: "停下了" },
};

function Runs() {
	const { runs } = useData<{ runs: AgentRun[] }>(
		"connections/runs",
		({ runs }) => runs.some((r) => r.status === "running") && 3000,
	);
	if (runs.length === 0) return <Hint>还没有交代过任务。</Hint>;
	return (
		<ul className="flex flex-col gap-3">
			{runs.map((r) => (
				<li key={r.id} className="rounded-3xl bg-lilac px-4 py-3">
					<div className="flex items-center gap-2">
						<span className="min-w-0 flex-1 truncate font-cute text-lg/6.5">{r.agent}</span>
						<Tag tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Tag>
					</div>
					<p className="text-mut text-sm">
						{r.owner}，{moment(r.started_at)}
					</p>
					<p className="wrap-anywhere mt-1.5 whitespace-pre-wrap">{r.task}</p>
					{(r.result || r.steps.length > 0) && (
						<details className="mt-1.5">
							<summary className="w-fit cursor-pointer rounded-lg font-cute text-mut">做了 {r.steps.length} 件事</summary>
							{r.steps.length > 0 && (
								<ol className="wrap-anywhere mt-1 list-decimal pl-5 text-sm">
									{r.steps.map((s, i) => (
										<li key={i}>
											{s.title}
											{s.status === "failed" && "（失败）"}
										</li>
									))}
								</ol>
							)}
							<p className="wrap-anywhere mt-2 whitespace-pre-wrap text-[15px]">{r.result}</p>
						</details>
					)}
				</li>
			))}
		</ul>
	);
}
