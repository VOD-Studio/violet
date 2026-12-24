import { useState } from "react";
import { about, date, number, seconds, yuan } from "../shared/format.ts";
import type { UsageRow } from "./api.ts";
import { cn } from "./lib/utils.ts";
import { useData } from "./query.ts";
import { Card, Empty, Item, List, Page, Strip, Tag } from "./ui.tsx";

const DAYS = 30;
const TASKS: Record<string, string> = {
	chat: "对话",
	light: "判断与整理",
	vision: "看图",
	embedding: "内容检索",
	image: "画图",
	speech: "说话",
	hearing: "听语音",
	search: "联网",
	test: "测试",
};
/** 图里单独显示的任务，其余合并成“其他” */
const SERIES = [
	{ id: "chat", label: "对话", color: "#ff8fae" },
	{ id: "light", label: "判断与整理", color: "#7cbcff" },
	{ id: "vision", label: "看图", color: "#ffd257" },
	{ id: "", label: "其他", color: "#bda6f5" },
];
const seriesOf = (task: string) => SERIES.find((s) => s.id === task) ?? (SERIES[3] as (typeof SERIES)[number]);

const sum = (rows: UsageRow[], key: "calls" | "input" | "output" | "cached" | "cost" | "errors") =>
	rows.reduce((total, row) => total + row[key], 0);

/** 最近 30 天的日期，写法和服务端的 day 一致 */
const lastDays = () =>
	Array.from({ length: DAYS }, (_, i) => {
		const at = new Date();
		at.setUTCDate(at.getUTCDate() - (DAYS - 1 - i));
		return at.toISOString().slice(0, 10);
	});

const Stat = ({ value, label, className }: { value: string; label: string; className: string }) => (
	<div className={`flex min-w-0 flex-col-reverse rounded-4xl px-6 py-4 ${className}`}>
		<dt className="text-mut text-sm">{label}</dt>
		<dd className="truncate font-cute max-sm:text-2xl text-4xl/12 tabular-nums">{value}</dd>
	</div>
);

/** 每个模型 30 天的消耗，选中一个后整页只看它 */
function Models({ rows, model, onChoose }: { rows: UsageRow[]; model: string; onChoose: (model: string) => void }) {
	const models = [...Map.groupBy(rows, (r) => r.model)]
		.map(([name, list]) => ({
			name,
			calls: sum(list, "calls"),
			errors: sum(list, "errors"),
			input: sum(list, "input"),
			cached: sum(list, "cached"),
			output: sum(list, "output"),
			cost: sum(list, "cost"),
		}))
		.sort((a, b) => b.cost - a.cost || b.calls - a.calls);
	const spent = sum(rows, "cost");
	return (
		<Card title="各模型的消耗" hint="点一个模型，这一页就只看它。">
			<List label="模型" className="-mx-1.5">
				<Item
					title="全部模型"
					hint={`${number(sum(rows, "calls"))} 次`}
					end={<span className="font-cute text-lg tabular-nums">{yuan(spent)}</span>}
					selected={!model}
					onClick={() => onChoose("")}
				/>
				{models.map((m) => (
					<Item
						key={m.name}
						title={m.name}
						hint={
							<>
								{number(m.calls)} 次
								{m.input + m.output > 0 && (
									<>
										，输入 {about(m.input)}
										{m.cached > 0 && `（缓存 ${about(m.cached)}）`}，输出 {about(m.output)}
									</>
								)}
								{m.errors > 0 && `，失败 ${number(m.errors)}`}
							</>
						}
						end={
							<span className="flex shrink-0 items-center gap-3">
								<span aria-hidden="true" className="h-2.5 w-28 overflow-hidden rounded-full bg-off-deep max-sm:hidden">
									<span
										className="block h-full rounded-full bg-accent"
										style={{ width: `${spent > 0 ? (m.cost / spent) * 100 : 0}%` }}
									/>
								</span>
								<span className={cn("min-w-16 text-right font-cute text-lg tabular-nums", m.cost === 0 && "text-base text-mut")}>
									{m.cost > 0 ? yuan(m.cost) : "没有标价"}
								</span>
							</span>
						}
						selected={m.name === model}
						onClick={() => onChoose(m.name)}
					/>
				))}
			</List>
		</Card>
	);
}

export function UsagePage() {
	const data = useData<{ usage: UsageRow[] | null }>(`usage?days=${DAYS}`);
	const all = (data.usage ?? []).map((r) => ({ ...r, model: r.model || "添加模型时的试用" }));
	const [only, setOnly] = useState("");
	const model = all.some((r) => r.model === only) ? only : "";
	const rows = model ? all.filter((r) => r.model === model) : all;
	const [chosen, setChosen] = useState("");
	const byDay = Map.groupBy(rows, (r) => r.day);
	const days = lastDays();
	const peak = Math.max(1, ...days.map((day) => sum(byDay.get(day) ?? [], "calls")));
	const day = byDay.has(chosen) ? chosen : (days.findLast((d) => byDay.has(d)) ?? "");
	const errors = sum(rows, "errors");
	return (
		<Page title="用量">
			{all.length === 0 ? (
				<Empty title="还没有用量">最近 {DAYS} 天没有调用过模型。</Empty>
			) : (
				<>
					<dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
						<Stat label={`最近 ${DAYS} 天的调用次数`} value={number(sum(rows, "calls"))} className="bg-pink" />
						<Stat label="估算费用" value={yuan(sum(rows, "cost"))} className="bg-sky" />
						<Stat label="token" value={about(sum(rows, "input") + sum(rows, "output"))} className="bg-lemon" />
						<Stat label="失败" value={number(errors)} className="bg-mint" />
					</dl>
					<Models rows={all} model={model} onChoose={setOnly} />
					<Card>
						<div className="flex h-64 items-end gap-1 sm:gap-1.5">
							{days.map((d) => {
								const list = byDay.get(d) ?? [];
								const calls = sum(list, "calls");
								return (
									<button
										key={d}
										type="button"
										aria-pressed={d === day}
										aria-label={`${date(d)}，${number(calls)} 次`}
										title={`${date(d)}，${number(calls)} 次`}
										disabled={calls === 0}
										onClick={() => setChosen(d)}
										className="group flex h-full min-w-0 flex-1 flex-col justify-end gap-0.5 rounded-lg transition-opacity not-aria-pressed:opacity-70 hover:opacity-100 disabled:cursor-default"
									>
										{calls === 0 && <span className="h-1 rounded-full bg-off-deep" />}
										{SERIES.toReversed().map((s) => {
											const part = sum(
												list.filter((r) => seriesOf(r.task) === s),
												"calls",
											);
											if (part === 0) return null;
											return (
												<span
													key={s.label}
													className="min-h-0.5 origin-bottom rounded-[5px]"
													style={{
														height: `${(part / peak) * 100}%`,
														background: s.color,
														animation: "grow .6s var(--out) both",
													}}
												/>
											);
										})}
									</button>
								);
							})}
						</div>
						<div aria-hidden="true" className="flex justify-between text-mut text-sm">
							<span>{date(days[0] ?? "")}</span>
							<span>{date(days[DAYS / 2] ?? "")}</span>
							<span>今天</span>
						</div>
						<dl className="grid grid-cols-2 gap-x-8 gap-y-4 xl:grid-cols-4">
							{SERIES.map((s) => {
								const calls = sum(
									rows.filter((r) => seriesOf(r.task) === s),
									"calls",
								);
								return (
									<div key={s.label}>
										<div className="flex items-baseline justify-between gap-2">
											<dt>{s.label}</dt>
											<dd className="font-cute text-lg tabular-nums">{number(calls)}</dd>
										</div>
										<div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-off">
											<div
												className="h-full rounded-full"
												style={{ width: `${(calls / sum(rows, "calls")) * 100}%`, background: s.color }}
											/>
										</div>
									</div>
								);
							})}
						</dl>
					</Card>
					<Card
						title={model ? `${model} 在${date(day)}的明细` : `${date(day)}的明细`}
						hint="点上面的柱子换一天。费用按 1 美元 = 7 元折算，没有价格的模型不计入。"
					>
						<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,27rem),1fr))] gap-3">
							{(byDay.get(day) ?? []).map((r) => (
								<Strip
									key={r.site + r.task + r.model}
									tone="off"
									title={
										<>
											{TASKS[r.task] ?? r.task} <span className="font-normal font-sans text-mut text-sm">{r.model}</span>
										</>
									}
									hint={
										<>
											{r.site && `${r.site}，`}
											{number(r.calls)} 次，平均 {seconds(r.avg_ms)}，输入 {number(r.input)}
											{r.cached > 0 && `（缓存 ${number(r.cached)}）`}，输出 {number(r.output)}
										</>
									}
									actions={
										<>
											{r.errors > 0 && <Tag tone="pink">失败 {number(r.errors)}</Tag>}
											{r.cost > 0 && <span className="font-cute text-lg">{yuan(r.cost)}</span>}
										</>
									}
								/>
							))}
						</ul>
					</Card>
				</>
			)}
		</Page>
	);
}
