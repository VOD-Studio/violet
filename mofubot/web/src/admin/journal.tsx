import { NotebookPen, RefreshCw, Send } from "lucide-react";
import { useState } from "react";
import { api, type JournalEntry, type JournalSettings, type Settings } from "./api.ts";
import {
	Button,
	Check,
	Choice,
	Empty,
	Field,
	Fields,
	Loading,
	NumberInput,
	Panel,
	Row,
	Rows,
	SaveBar,
	Tag,
	Text,
	toast,
	useLoad,
} from "./ui.tsx";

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
const TONE = { running: "sky", done: "mint", skipped: undefined, failed: "danger", unknown: "lemon" } as const;
const KIND = { diary: "日记", moment: "动态" };

export function JournalTab({ base }: { base: string }) {
	const [settings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reload] = useLoad(() => api<Journal>("GET", `${base}/journal`));
	if (!settings || !data) return <Loading />;
	if (data.functions.length === 0)
		return <Empty>网站还没有登记以 MofuBot 账号发布内容的功能，暂时不能写日记。登记方法见接入协议里的 own。</Empty>;
	const write = async (kind: JournalEntry["kind"]) => {
		await api("POST", `${base}/journal/${kind}`);
		toast("开始写了，过一会儿刷新查看结果");
		await reload();
	};
	return (
		<>
			<JournalForm base={base} settings={settings} functions={data.functions} />
			<Panel title="写过的" actions={<Button icon={RefreshCw} label="刷新" onClick={reload} />}>
				<div className="flex flex-wrap gap-2">
					<Button icon={NotebookPen} onClick={() => write("diary")}>
						现在写一篇日记
					</Button>
					<Button icon={Send} onClick={() => write("moment")}>
						现在发一条动态
					</Button>
				</div>
				{data.entries.length === 0 ? (
					<Empty>还没有写过。</Empty>
				) : (
					<Rows>
						{data.entries.map((e) => (
							<Row
								key={e.slot}
								title={
									<>
										{KIND[e.kind]} <Tag tone={TONE[e.status]}>{STATUS[e.status]}</Tag>
									</>
								}
								hint={
									<>
										{new Date(e.updated_at).toLocaleString()}
										{e.message && `，${e.message}`}
									</>
								}
							>
								<p className="wrap-anywhere mt-1 whitespace-pre-wrap">{e.content}</p>
							</Row>
						))}
					</Rows>
				)}
			</Panel>
		</>
	);
}

function JournalForm({ base, settings, functions }: { base: string; settings: Settings; functions: Journal["functions"] }) {
	const [value, setValue] = useState(settings.journal);
	const patch = (v: Partial<JournalSettings>) => setValue({ ...value, ...v });
	const targets = [{ value: "", label: "自动选择" }, ...functions.map((f) => ({ value: f.name, label: f.title }))];
	return (
		<>
			<Panel>
				<Check label="每天写日记" value={value.diary} onChange={(diary) => patch({ diary })} />
				<Fields>
					<Field label="写日记的时间" help="按网站的时区计算。">
						<Text type="time" value={value.diary_time} onChange={(diary_time) => patch({ diary_time })} />
					</Field>
					<Field label="日记发到">
						<Choice value={value.diary_function} options={targets} onChange={(diary_function) => patch({ diary_function })} />
					</Field>
					<Field label="每天的动态" help="0 到 10 条，在白天随机的时间发出。0 表示不发。">
						<NumberInput value={value.moments} onChange={(moments) => patch({ moments })} />
					</Field>
					<Field label="动态发到">
						<Choice value={value.moment_function} options={targets} onChange={(moment_function) => patch({ moment_function })} />
					</Field>
				</Fields>
			</Panel>
			<SaveBar
				onSave={async () => {
					// 其他标签页可能改过别的设置，保存前重新读取。
					await api("PUT", `${base}/settings`, { ...(await api<Settings>("GET", `${base}/settings`)), journal: value });
				}}
			/>
		</>
	);
}
