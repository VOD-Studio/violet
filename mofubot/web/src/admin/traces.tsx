import { useState } from "preact/hooks";
import { api, type Settings, type Trace } from "./api.ts";
import { Button, Check, useLoad } from "./ui.tsx";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`;

export function TracesTab({ base }: { base: string }) {
	const [settings, reloadSettings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reload] = useLoad(() => api<{ traces: Trace[] }>("GET", `${base}/traces`));
	const [selected, setSelected] = useState("");
	if (!settings || !data) return null;
	return (
		<>
			<div class="row">
				<div class="grow">
					<Check
						label="记录回答过程"
						value={settings.trace}
						onChange={async (trace) => {
							await api("PUT", `${base}/settings`, { ...settings, trace });
							await reloadSettings();
						}}
					/>
					<p class="hint">会保存用户的问题和工具返回的内容，只在排查问题时开启。记录保留 7 天，用户删除对话时一起删除。</p>
				</div>
				<Button onClick={reload}>刷新</Button>
			</div>
			{data.traces.length === 0 && <p class="empty">还没有记录。</p>}
			{data.traces.map((t) => (
				<section key={t.id}>
					<div class="row">
						<div class="grow">
							<h2 class="clamp">{t.question || "（没有文字）"}</h2>
							<p class="hint">
								{new Date(t.created_at).toLocaleString()}，{t.owner}，{seconds(t.ms)}，{t.tokens} token
								{t.cost > 0 && `，费用 ${t.cost.toFixed(4)}`}
							</p>
							{t.error && <p class="error">{t.error}</p>}
						</div>
						<Button onClick={() => setSelected(selected === t.id ? "" : t.id)}>{selected === t.id ? "收起" : "查看"}</Button>
					</div>
					{selected === t.id && <Detail path={`${base}/traces/${t.id}`} />}
				</section>
			))}
		</>
	);
}

function Detail({ path }: { path: string }) {
	const [t] = useLoad(() => api<Trace>("GET", path), path);
	if (!t) return null;
	return (
		<ol class="trace">
			<Part title="系统说明" text={t.system} />
			<Part title="交给模型的消息" text={t.prompt} />
			{t.steps?.map((s, i) => (
				<li key={i}>
					<b>{s.kind === "model" ? `模型 ${s.name}` : `工具 ${s.name}`}</b>{" "}
					<small>
						{seconds(s.ms)}
						{s.kind === "model" && `，输入 ${s.tokens.input}，输出 ${s.tokens.output}`}
						{s.status !== "ok" && `，${s.status}`}
					</small>
					{s.input && <pre class="logs">{s.input}</pre>}
					{s.output && <pre class="logs">{s.output}</pre>}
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
				<summary>{title}</summary>
				<pre class="logs">{text}</pre>
			</details>
		</li>
	);
}
