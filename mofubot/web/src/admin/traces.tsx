import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { api, type Settings, type Trace } from "./api.ts";
import { Button, Check, Code, Empty, Loading, Panel, Problem, report, useLoad } from "./ui.tsx";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`;

export function TracesTab({ base }: { base: string }) {
	const [settings, reloadSettings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reload] = useLoad(() => api<{ traces: Trace[] }>("GET", `${base}/traces`));
	const [selected, setSelected] = useState("");
	if (!settings || !data) return <Loading />;
	return (
		<>
			<Panel>
				<Check
					label="记录回答过程"
					help="会保存用户的问题和工具返回的内容，只在排查问题时开启。记录保留 7 天，用户删除对话时一起删除。"
					value={settings.trace}
					onChange={(trace) => {
						api("PUT", `${base}/settings`, { ...settings, trace }).then(reloadSettings, report);
					}}
				/>
				<div>
					<Button icon={RefreshCw} onClick={reload}>
						刷新
					</Button>
				</div>
			</Panel>
			{data.traces.length === 0 && <Empty>还没有记录。</Empty>}
			{data.traces.map((t) => (
				<Panel
					key={t.id}
					title={t.question}
					hint={
						<>
							{new Date(t.created_at).toLocaleString()}，{t.owner}，{seconds(t.ms)}，{t.tokens} token
							{t.cost > 0 && `，费用 ${t.cost.toFixed(4)}`}
						</>
					}
					actions={
						<Button onClick={() => setSelected(selected === t.id ? "" : t.id)}>{selected === t.id ? "收起" : "查看"}</Button>
					}
				>
					{t.error && <Problem>{t.error}</Problem>}
					{selected === t.id && <Detail path={`${base}/traces/${t.id}`} />}
				</Panel>
			))}
		</>
	);
}

function Detail({ path }: { path: string }) {
	const [t] = useLoad(() => api<Trace>("GET", path), path);
	if (!t) return <Loading />;
	return (
		<ol className="flex flex-col gap-4">
			<Part title="系统说明" text={t.system} />
			<Part title="交给模型的消息" text={t.prompt} />
			{t.steps?.map((s, i) => (
				<li key={i} className="flex flex-col gap-2">
					<div>
						<b>{s.kind === "model" ? `模型 ${s.name}` : `工具 ${s.name}`}</b>{" "}
						<span className="text-muted-foreground">
							{seconds(s.ms)}
							{s.kind === "model" && `，输入 ${s.tokens.input}，输出 ${s.tokens.output}`}
							{s.status !== "ok" && `，${s.status}`}
						</span>
					</div>
					{s.input && <Code>{s.input}</Code>}
					{s.output && <Code>{s.output}</Code>}
				</li>
			))}
			<Part title="回答" text={t.reply} />
		</ol>
	);
}

function Part({ title, text }: { title: string; text?: string }) {
	if (!text) return null;
	return (
		<li>
			<details>
				<summary className="mb-2 w-fit font-medium">{title}</summary>
				<Code>{text}</Code>
			</details>
		</li>
	);
}
