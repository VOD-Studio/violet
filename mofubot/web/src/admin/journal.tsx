import { useState } from "preact/hooks";
import { api, type JournalEntry, type JournalSettings, type Settings } from "./api.ts";
import { Button, Check, Field, NumberInput, report, Text, toast, useLoad } from "./ui.tsx";

interface Journal {
	functions: { name: string; title: string }[];
	entries: JournalEntry[];
}

const STATUS: Record<JournalEntry["status"], string> = {
	running: "正在写",
	done: "已发布",
	skipped: "没有写",
	failed: "失败",
	unknown: "结果未知",
};
const KIND = { diary: "日记", moment: "动态" };

export function JournalTab({ base }: { base: string }) {
	const [settings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reload] = useLoad(() => api<Journal>("GET", `${base}/journal`));
	if (!settings || !data) return null;
	if (data.functions.length === 0)
		return <p class="empty">网站还没有登记以 MofuBot 账号发布内容的功能，暂时不能写日记。登记方法见接入协议里的 own。</p>;
	const write = async (kind: JournalEntry["kind"]) => {
		await api("POST", `${base}/journal/${kind}`);
		toast("开始写了，过一会儿刷新查看结果");
		await reload();
	};
	return (
		<>
			<JournalForm base={base} settings={settings} functions={data.functions} />
			<section>
				<h2>写过的</h2>
				<div class="row">
					<Button onClick={() => write("diary")}>现在写一篇日记</Button>
					<Button onClick={() => write("moment")}>现在发一条动态</Button>
					<Button onClick={() => reload().catch(report)}>刷新</Button>
				</div>
				{data.entries.length === 0 ? (
					<p class="empty">还没有写过。</p>
				) : (
					<table>
						<thead>
							<tr>
								<th>时间</th>
								<th>种类</th>
								<th>内容</th>
								<th>结果</th>
							</tr>
						</thead>
						<tbody>
							{data.entries.map((e) => (
								<tr key={e.slot}>
									<th scope="row">{new Date(e.updated_at).toLocaleString()}</th>
									<td>{KIND[e.kind]}</td>
									<td>{e.content}</td>
									<td>
										{STATUS[e.status]}
										{e.message && `：${e.message}`}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</section>
		</>
	);
}

function JournalForm({ base, settings, functions }: { base: string; settings: Settings; functions: Journal["functions"] }) {
	const [value, setValue] = useState(settings.journal);
	const patch = (v: Partial<JournalSettings>) => setValue({ ...value, ...v });
	const choose = (current: string, onChange: (name: string) => void) => (
		<select value={current} onChange={(e) => onChange(e.currentTarget.value)}>
			<option value="">自动选择</option>
			{functions.map((f) => (
				<option key={f.name} value={f.name}>
					{f.title}
				</option>
			))}
		</select>
	);
	return (
		<section class="fields">
			<Check label="每天写日记" value={value.diary} onChange={(diary) => patch({ diary })} />
			<div class="pair">
				<Field label="写日记的时间" help="按网站的时区计算。">
					<Text type="time" value={value.diary_time} onChange={(diary_time) => patch({ diary_time })} />
				</Field>
				<Field label="日记发到">{choose(value.diary_function, (diary_function) => patch({ diary_function }))}</Field>
			</div>
			<div class="pair">
				<Field label="每天的动态" help="0 到 10 条，在白天随机的时间发出。0 表示不发。">
					<NumberInput step={1} value={value.moments} onChange={(moments) => patch({ moments })} />
				</Field>
				<Field label="动态发到">{choose(value.moment_function, (moment_function) => patch({ moment_function }))}</Field>
			</div>
			<div class="row">
				<Button
					kind="primary"
					onClick={async () => {
						// 其他标签页可能改过别的设置，保存前重新读取。
						await api("PUT", `${base}/settings`, { ...(await api<Settings>("GET", `${base}/settings`)), journal: value });
						toast("已保存");
					}}
				>
					保存
				</Button>
			</div>
		</section>
	);
}
