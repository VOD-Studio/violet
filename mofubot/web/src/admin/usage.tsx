import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { about, date, number, seconds, yuan } from "../shared/format.ts";
import { USAGE, USAGE_DAYS, type UsageFailure, type UsageRow } from "./api.ts";
import { Popover, PopoverAnchor, PopoverContent } from "./components/ui/popover.tsx";
import { cn } from "./lib/utils.ts";
import { useData } from "./query.ts";
import { Advanced, Card, Dialog, Empty, Hint, Page, Problem, Seg, Text } from "./ui.tsx";

const TASKS: Record<string, string> = {
	chat: "对话",
	light: "判断与整理",
	vision: "看图",
	embedding: "内容检索",
	image: "画图",
	speech: "说话",
	song: "唱歌",
	cover: "翻唱",
	hearing: "听语音",
	search: "联网",
	test: "测试",
};
const TRIAL = "添加模型时的试用";
const WEEK = 7;

type Field = "calls" | "input" | "output" | "cached" | "cost" | "errors" | "stopped";
const sum = (rows: UsageRow[], key: Field) => rows.reduce((total, row) => total + row[key], 0);

/** 到今天为止的日期，写法和服务端的 day 一致 */
const lastDays = (count: number) =>
	Array.from({ length: count }, (_, i) => {
		const at = new Date();
		at.setDate(at.getDate() - (count - 1 - i));
		return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((v) => String(v).padStart(2, "0")).join("-");
	});
/** 日期按当地时间理解，直接交给 Date 会当成 UTC */
const dayOf = (day: string) => date(`${day}T00:00`);

const Stat = ({ value, label, className }: { value: string; label: string; className: string }) => (
	<div className={`flex min-w-0 flex-col-reverse rounded-4xl px-6 py-4 ${className}`}>
		<dt className="text-mut text-sm">{label}</dt>
		<dd className="truncate font-cute max-sm:text-2xl text-4xl/12 tabular-nums">{value}</dd>
	</div>
);

const BY = {
	model: (r: UsageRow) => r.model,
	task: (r: UsageRow) => TASKS[r.task] ?? r.task,
};
type By = keyof typeof BY;
type Group = { name: string; rows: UsageRow[]; cost: number; calls: number };
/** 费用高的在前，没有费用的按次数 */
const grouped = (rows: UsageRow[], by: By): Group[] =>
	[...Map.groupBy(rows, BY[by])]
		.map(([name, list]) => ({ name, rows: list, cost: sum(list, "cost"), calls: sum(list, "calls") }))
		.sort((a, b) => b.cost - a.cost || b.calls - a.calls);

/** 图里单独上色的几项，其余合并成灰色 */
const COLORS = ["#ec6690", "#4a96ea", "#c79312", "#8f74e8", "#2ba27c"];
const REST = "var(--off-deep)";
const Dot = ({ color }: { color: string }) => (
	<span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ background: color }} />
);
const priced = ({ cost, calls }: Group) => (cost > 0 ? `${yuan(cost)}，${number(calls)} 次` : `${number(calls)} 次`);

/** 提示框里最多列出的项数 */
const TIP = 8;

/** 每天一根柱子，指着或点一下列出当天各项的消耗，点中后整页只看那天 */
function Trend({
	rows,
	days,
	day,
	by,
	colorOf,
	onDay,
}: {
	rows: UsageRow[];
	days: string[];
	day: string;
	by: By;
	colorOf: (name: string) => string;
	onDay: (day: string) => void;
}) {
	const [tip, setTip] = useState("");
	const byDay = Map.groupBy(rows, (r) => r.day);
	const paid = days.some((d) => sum(byDay.get(d) ?? [], "cost") > 0);
	const key = paid ? "cost" : "calls";
	const say = (value: number) => (paid ? yuan(value) : number(value));
	const peak = Math.max(...days.map((d) => sum(byDay.get(d) ?? [], key)));
	const labelled = days.length <= WEEK;
	const today = days.length - 1;
	return (
		<div className="flex flex-col gap-2">
			<p className="text-mut text-sm">
				{paid ? "每天的费用" : "每天的调用次数"}
				{!labelled && `，最多的一天 ${say(peak)}`}
			</p>
			<div className={cn("flex h-52 items-stretch", labelled ? "gap-2 sm:gap-4" : "gap-1 sm:gap-1.5")}>
				{days.map((d, i) => {
					const list = byDay.get(d) ?? [];
					const value = sum(list, key);
					const groups = grouped(list, by);
					const over = groups.slice(TIP);
					const shown = labelled || i === 0 || i === today || i === Math.floor(today / 2);
					return (
						<Popover key={d} open={tip === d} onOpenChange={(open) => !open && setTip((now) => (now === d ? "" : now))}>
							<PopoverAnchor asChild>
								<button
									type="button"
									aria-pressed={d === day}
									aria-label={`${dayOf(d)}，${say(value)}`}
									disabled={list.length === 0}
									onPointerEnter={(e) => e.pointerType === "mouse" && setTip(d)}
									onPointerLeave={(e) => e.pointerType === "mouse" && setTip("")}
									onFocus={(e) => e.currentTarget.matches(":focus-visible") && setTip(d)}
									onBlur={() => setTip("")}
									onClick={() => {
										setTip(d);
										onDay(d === day ? "" : d);
									}}
									className={cn(
										"group relative flex min-w-0 flex-1 flex-col rounded-xl pb-6 transition-opacity disabled:cursor-default",
										day && d !== day && "opacity-40 hover:opacity-100",
									)}
								>
									<span className="flex min-h-0 w-full flex-1 flex-col items-center justify-end">
										{labelled && value > 0 && <span className="text-mut text-xs tabular-nums sm:text-sm">{say(value)}</span>}
										{value === 0 ? (
											<span className="h-1 w-full max-w-14 rounded-full bg-off-deep" />
										) : (
											<span
												className="mt-1 flex min-h-1.5 w-full max-w-14 origin-bottom flex-col-reverse gap-0.5 overflow-hidden rounded-lg"
												style={{ height: `${(value / peak) * 100}%`, animation: "grow .6s var(--out) both" }}
											>
												{stack(groups, key, colorOf).map((part) => (
													<span
														key={part.color}
														className="min-h-0.5 basis-0"
														style={{ flexGrow: part.value / value, background: part.color }}
													/>
												))}
											</span>
										)}
									</span>
									{shown && (
										<span
											aria-hidden="true"
											className={cn(
												"absolute bottom-0 whitespace-nowrap text-xs sm:text-sm",
												d === day ? "text-ink" : "text-mut",
												labelled || (i !== 0 && i !== today) ? "left-1/2 -translate-x-1/2" : i === 0 ? "left-0" : "right-0",
											)}
										>
											{i === today ? "今天" : labelled ? Number(d.slice(8)) : dayOf(d)}
										</span>
									)}
								</button>
							</PopoverAnchor>
							<PopoverContent
								side="top"
								align="center"
								collisionPadding={12}
								onOpenAutoFocus={(e) => e.preventDefault()}
								onCloseAutoFocus={(e) => e.preventDefault()}
								className="pointer-events-none w-72 max-w-[calc(100vw-1.5rem)] px-4.5 py-3.5"
							>
								<p className="flex items-baseline justify-between gap-3 pb-1.5">
									<span className="font-cute text-lg">{dayOf(d)}</span>
									<span className="text-sm tabular-nums">
										{priced({ name: "", rows: list, cost: sum(list, "cost"), calls: sum(list, "calls") })}
									</span>
								</p>
								<ul className="flex flex-col gap-1 text-sm">
									{groups.slice(0, TIP).map((g) => (
										<li key={g.name} className="flex items-center gap-2">
											<Dot color={colorOf(g.name)} />
											<span className="min-w-0 flex-1 truncate">{g.name}</span>
											<span className="shrink-0 text-mut tabular-nums">{priced(g)}</span>
										</li>
									))}
									{over.length > 0 && (
										<li className="text-mut">
											另外 {over.length} 个，共 {number(over.reduce((total, g) => total + g.calls, 0))} 次
										</li>
									)}
								</ul>
							</PopoverContent>
						</Popover>
					);
				})}
			</div>
		</div>
	);
}

/** 一根柱子从下到上的各段，同色的合成一段 */
const stack = (groups: Group[], key: "cost" | "calls", colorOf: (name: string) => string) =>
	[...COLORS, REST]
		.map((color) => ({
			color,
			value: groups.reduce((total, g) => (colorOf(g.name) === color ? total + g[key] : total), 0),
		}))
		.filter((part) => part.value > 0);

const RADIUS = 42;
const ROUND = 2 * Math.PI * RADIUS;
/** 段与段之间的空隙 */
const GAP = 2;

/** 各项占多少的环形图，指着一段在中间显示它，平时显示合计 */
function Ring({
	groups,
	colorOf,
	active,
	onActive,
}: {
	groups: Group[];
	colorOf: (name: string) => string;
	active: string;
	onActive: (color: string) => void;
}) {
	const key = groups.some((g) => g.cost > 0) ? "cost" : "calls";
	const total = groups.reduce((all, g) => all + g[key], 0);
	const say = (value: number) => (key === "cost" ? yuan(value) : number(value));
	const parts = stack(groups, key, colorOf);
	const part = parts.find((v) => v.color === active);
	const same = groups.filter((g) => g[key] > 0 && colorOf(g.name) === active);
	let from = 0;
	return (
		<div className="relative mx-auto size-48 shrink-0">
			<svg viewBox="0 0 100 100" aria-hidden="true" className="size-full -rotate-90">
				{parts.map(({ color, value }) => {
					const length = (value / total) * ROUND;
					const gap = parts.length > 1 ? Math.min(GAP, length / 2) : 0;
					const start = from;
					from += length;
					return (
						<circle
							key={color}
							cx="50"
							cy="50"
							r={RADIUS}
							fill="none"
							strokeWidth="13"
							strokeDasharray={`${length - gap} ${ROUND}`}
							strokeDashoffset={-start}
							style={{ stroke: color }}
							className={cn("transition-opacity", part && color !== active && "opacity-30")}
							onPointerEnter={() => onActive(color)}
							onPointerLeave={(e) => e.pointerType === "mouse" && onActive("")}
						/>
					);
				})}
			</svg>
			<div className="pointer-events-none absolute inset-9 flex flex-col items-center justify-center text-center">
				<span className="font-cute text-3xl/9 tabular-nums">{say(part ? part.value : total)}</span>
				<span className="line-clamp-2 wrap-anywhere text-mut text-xs/4">
					{part ? `${same.length === 1 ? same[0]?.name : "其他"} ${Math.round((part.value / total) * 100)}%` : "合计"}
				</span>
			</div>
		</div>
	);
}

const LINE = "flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 text-left transition-colors hover:bg-off";
/** 一行：色点、名称、次数和费用 */
const Line = ({ name, cost, calls, color }: { name: string; cost: number; calls: number; color: string }) => (
	<>
		<Dot color={color} />
		<span className="min-w-0 flex-1 truncate">{name}</span>
		{cost > 0 && <span className="shrink-0 text-mut text-sm tabular-nums">{number(calls)} 次</span>}
		<span className="min-w-14 shrink-0 text-right font-cute text-lg tabular-nums">
			{cost > 0 ? yuan(cost) : `${number(calls)} 次`}
		</span>
	</>
);

/** 弹窗里的一项，点开看细节 */
function Entry({ group, color, by, open }: { group: Group; color: string; by: By; open: boolean }) {
	const { rows, calls } = group;
	const parts = grouped(rows, by === "model" ? "task" : "model");
	const facts: [string, string, boolean][] = [
		["调用", `${number(calls)} 次`, true],
		["平均用时", seconds(rows.reduce((total, r) => total + r.avg_ms * r.calls, 0) / calls), true],
		["输入", about(sum(rows, "input")), sum(rows, "input") > 0],
		["其中缓存", about(sum(rows, "cached")), sum(rows, "cached") > 0],
		["输出", about(sum(rows, "output")), sum(rows, "output") > 0],
		["失败", `${number(sum(rows, "errors"))} 次`, sum(rows, "errors") > 0],
		["中途取消", `${number(sum(rows, "stopped"))} 次`, sum(rows, "stopped") > 0],
	];
	return (
		<li className="min-w-0">
			<details open={open} className="rounded-2xl transition-colors open:bg-off">
				<summary className={cn(LINE, "list-none [&::-webkit-details-marker]:hidden")}>
					<Line {...group} color={color} />
				</summary>
				<div className="flex flex-col gap-3 px-3 pt-1 pb-4">
					<dl className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-x-4 gap-y-2.5">
						{facts.map(
							([label, value, show]) =>
								show && (
									<div key={label}>
										<dt className="text-mut text-sm">{label}</dt>
										<dd className="tabular-nums">{value}</dd>
									</div>
								),
						)}
					</dl>
					{parts.length > 1 && (
						<ul className="flex flex-col gap-1 text-sm">
							{parts.map((part) => (
								<li key={part.name} className="flex gap-3">
									<span className="min-w-0 flex-1 truncate">{part.name}</span>
									<span className="shrink-0 text-mut tabular-nums">{priced(part)}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			</details>
		</li>
	);
}

/** 全部条目，可以按名称查找，focus 是打开时展开的一项 */
function Everything({
	groups,
	by,
	colorOf,
	focus,
	onClose,
}: {
	groups: Group[];
	by: By;
	colorOf: (name: string) => string;
	focus: string;
	onClose: () => void;
}) {
	const [query, setQuery] = useState("");
	const list = groups.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()));
	// 点开的那项放在最前面，不用往下找
	const order = [...list.filter((g) => g.name === focus), ...list.filter((g) => g.name !== focus)];
	return (
		<Dialog title={by === "model" ? "各模型的消耗" : "各用途的消耗"} onClose={onClose}>
			{groups.length > SHOWN && <Text value={query} onChange={setQuery} placeholder="查找" aria-label="查找" />}
			<ul className="-mx-3 flex min-w-0 flex-col gap-0.5">
				{order.map((g) => (
					<Entry key={g.name} group={g} color={colorOf(g.name)} by={by} open={g.name === focus} />
				))}
			</ul>
			{list.length === 0 && <Hint>没有找到。</Hint>}
			{list.some((g) => g.cost === 0) && <Hint>只写了次数的是免费，或者没有填价格。价格在“模型”页里填。</Hint>}
		</Dialog>
	);
}

/** 页面上最多列出的行数，多出来的合并成一行，条目再多也不会变长 */
const SHOWN = COLORS.length + 1;

/** 各项的消耗：环形图加列表，点一行看细节 */
function Spending({ rows, by, colorOf }: { rows: UsageRow[]; by: By; colorOf: (name: string) => string }) {
	const [active, setActive] = useState("");
	const [focus, setFocus] = useState<string | null>(null);
	const all = grouped(rows, by);
	const rest = all.filter((g) => colorOf(g.name) === REST);
	const lines = all.length <= SHOWN ? all : all.filter((g) => colorOf(g.name) !== REST);
	const line = (key: string, name: string, cost: number, calls: number, color: string, target: string) => (
		<li key={key} className="min-w-0">
			<button
				type="button"
				className={LINE}
				onClick={() => setFocus(target)}
				onPointerEnter={(e) => e.pointerType === "mouse" && cost > 0 && setActive(color)}
				onPointerLeave={(e) => e.pointerType === "mouse" && setActive("")}
			>
				<Line name={name} cost={cost} calls={calls} color={color} />
			</button>
		</li>
	);
	return (
		<div className="flex flex-col gap-x-8 gap-y-4 sm:flex-row sm:items-center">
			<Ring groups={all} colorOf={colorOf} active={active} onActive={setActive} />
			<ul className="-mx-3 flex min-w-0 flex-1 flex-col gap-0.5 sm:mx-0">
				{lines.map((g) => line(g.name, g.name, g.cost, g.calls, colorOf(g.name), g.name))}
				{all.length > SHOWN &&
					line(
						"",
						`其他 ${rest.length} 个`,
						rest.reduce((total, g) => total + g.cost, 0),
						rest.reduce((total, g) => total + g.calls, 0),
						REST,
						"",
					)}
			</ul>
			{focus !== null && <Everything groups={all} by={by} colorOf={colorOf} focus={focus} onClose={() => setFocus(null)} />}
		</div>
	);
}

/** 失败的调用。还没恢复的直接列出来，之后又成功过的收起 */
function Failures({ failures }: { failures: UsageFailure[] }) {
	const list = [...Map.groupBy(failures, (f) => f.model)].map(([name, all]) => {
		const reasons = [...Map.groupBy(all, (f) => f.error)]
			.map(([error, same]) => ({ error, count: same.reduce((total, f) => total + f.count, 0) }))
			.sort((a, b) => b.count - a.count);
		return {
			name,
			count: reasons.reduce((total, r) => total + r.count, 0),
			reason: reasons[0]?.error ?? "",
			// 改对配置之前的失败，之后成功过就算恢复了
			recovered: all.every((f) => f.recovered),
		};
	});
	const show = (recovered: boolean) =>
		list
			.filter((v) => v.recovered === recovered)
			.sort((a, b) => b.count - a.count)
			.map((v) => (
				<li key={v.name} className="min-w-0">
					<div className="flex items-baseline gap-3">
						<span className="min-w-0 flex-1 truncate font-cute text-lg/6.5">{v.name}</span>
						<span className="shrink-0 text-mut text-sm tabular-nums">{v.count} 次</span>
					</div>
					<div className="line-clamp-3">
						<Problem>{v.reason}</Problem>
					</div>
				</li>
			));
	const [broken, fixed] = [show(false), show(true)];
	const more = broken.splice(3);
	const rest = fixed.length > 0 && (
		<Advanced title={`${fixed.length} 个模型失败过，已经恢复`}>
			<ul className="flex flex-col gap-4">{fixed}</ul>
		</Advanced>
	);
	if (broken.length === 0) return rest;
	return (
		<>
			<Card
				tone="peach"
				title="有模型用不了"
				hint="最近一次还是失败，下面是最常见的原因"
				actions={
					<Link to="/models" className="rounded-md text-sm underline underline-offset-4">
						去看模型
					</Link>
				}
			>
				<ul className="flex flex-col gap-4">{broken}</ul>
				{more.length > 0 && (
					<Advanced title={`还有 ${more.length} 个`}>
						<ul className="flex flex-col gap-4">{more}</ul>
					</Advanced>
				)}
			</Card>
			{rest}
		</>
	);
}

export function UsagePage() {
	const data = useData<{ usage: UsageRow[] | null; failures: UsageFailure[] | null }>(USAGE);
	const named = <T extends { model: string }>(list: T[] | null) => (list ?? []).map((r) => ({ ...r, model: r.model || TRIAL }));
	const [by, setBy] = useState<By>("model");
	const [month, setMonth] = useState(false);
	const [picked, setDay] = useState("");
	const all = named(data.usage);
	const recent = lastDays(USAGE_DAYS);
	const today = recent.at(-1) ?? "";
	const used = new Set(all.map((r) => r.day));
	// 刚开始用的时候，前面空着的日子不画
	const first = recent.findIndex((d) => used.has(d));
	const days = recent.slice(month ? Math.min(Math.max(first, 0), USAGE_DAYS - WEEK) : -WEEK);
	const day = days.includes(picked) ? picked : "";
	const within = (r: { day: string }) => (day ? r.day === day : days.includes(r.day));
	const rows = all.filter(within);
	// 颜色按图里这几天的合计分配，点某一天时同一个模型不变色
	const order = grouped(
		all.filter((r) => days.includes(r.day)),
		by,
	).map((g) => g.name);
	const colorOf = (name: string) => COLORS[order.indexOf(name)] ?? REST;
	const label = day ? (day === today ? "今天" : dayOf(day)) : `最近 ${month ? USAGE_DAYS : WEEK} 天`;
	const range = day === today && !month ? "today" : month ? "month" : "week";
	return (
		<Page
			title="用量"
			actions={
				<Seg
					label="时间"
					value={range}
					items={[
						["today", "今天"],
						["week", `${WEEK} 天`],
						["month", `${USAGE_DAYS} 天`],
					]}
					onChange={(next) => {
						setMonth(next === "month");
						setDay(next === "today" ? today : "");
					}}
				/>
			}
		>
			{all.length === 0 ? (
				<Empty title="还没有用量">最近 {USAGE_DAYS} 天没有调用过模型。</Empty>
			) : (
				<>
					<dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
						<Stat label={`${label}的调用`} value={number(sum(rows, "calls"))} className="bg-pink" />
						<Stat label="估算费用" value={yuan(sum(rows, "cost"))} className="bg-sky" />
						<Stat label="token" value={about(sum(rows, "input") + sum(rows, "output"))} className="bg-lemon" />
						<Stat label="失败" value={number(sum(rows, "errors"))} className="bg-mint" />
					</dl>
					<Card
						title="消耗"
						actions={
							<Seg
								label="分类方式"
								value={by}
								items={[
									["model", "按模型"],
									["task", "按用途"],
								]}
								onChange={setBy}
							/>
						}
					>
						{rows.length > 0 ? <Spending rows={rows} by={by} colorOf={colorOf} /> : <Empty>这段时间没有调用过模型。</Empty>}
						<Trend rows={all} days={days} day={day} by={by} colorOf={colorOf} onDay={setDay} />
						<Hint>点一天只看那天，点一行看细节。费用是估算的，按 1 美元 = 7 元折算。</Hint>
					</Card>
					<Failures failures={named(data.failures).filter(within)} />
				</>
			)}
		</Page>
	);
}
