import { api, type UsageRow } from "./api.ts";
import { Empty, Loading, PageHeader, Panel, Row, Rows, Tag, useLoad } from "./ui.tsx";

const number = new Intl.NumberFormat("zh-CN");
const TASKS: Record<string, string> = {
	chat: "对话",
	light: "轻量任务",
	vision: "图片理解",
	embedding: "文本向量",
	image: "生成图片",
	speech: "说话",
	hearing: "听语音",
	search: "联网",
	test: "测试",
};

const Stat = ({ label, value }: { label: string; value: string }) => (
	<div className="sticker rounded-3xl bg-card px-4 py-3">
		<dt className="text-muted-foreground">{label}</dt>
		<dd className="wrap-anywhere font-bold text-xl tabular-nums">{value}</dd>
	</div>
);

export function UsagePage() {
	const [data] = useLoad(() => api<{ usage: UsageRow[] | null }>("GET", "usage?days=30"));
	if (!data) return <Loading />;
	const rows = data.usage ?? [];
	const sum = (key: "calls" | "input" | "output" | "cost" | "errors") => rows.reduce((total, row) => total + row[key], 0);
	return (
		<>
			<PageHeader title="用量" />
			<dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<Stat label="30 天调用" value={number.format(sum("calls"))} />
				<Stat label="失败" value={number.format(sum("errors"))} />
				<Stat label="token" value={number.format(sum("input") + sum("output"))} />
				<Stat label="估算费用" value={sum("cost").toFixed(4)} />
			</dl>
			{rows.length === 0 && <Empty>最近 30 天还没有调用模型。</Empty>}
			{[...Map.groupBy(rows, (r) => r.day)].map(([day, list]) => (
				<Panel key={day} title={day}>
					<Rows>
						{list.map((r) => (
							<Row
								key={r.site + r.task + r.model}
								title={
									<>
										{r.model} <Tag>{TASKS[r.task] ?? r.task}</Tag> {r.errors > 0 && <Tag tone="danger">失败 {r.errors}</Tag>}
									</>
								}
								hint={`${r.site ? `${r.site}，` : ""}${number.format(r.calls)} 次，平均 ${(r.avg_ms / 1000).toFixed(1)} 秒`}
							>
								<p className="text-muted-foreground tabular-nums">
									输入 {number.format(r.input)}
									{r.cached > 0 && `（缓存命中 ${number.format(r.cached)}）`}，输出 {number.format(r.output)}
									{r.cost > 0 && `，费用 ${r.cost.toFixed(4)}`}
								</p>
							</Row>
						))}
					</Rows>
				</Panel>
			))}
			<p className="text-muted-foreground">费用按模型设置中的价格计算，没有填写价格时为 0。</p>
		</>
	);
}
