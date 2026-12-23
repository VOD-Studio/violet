import { type ReactNode, Suspense, useState } from "react";
import { moment, number, seconds, yuan } from "../shared/format.ts";
import type { Settings, Trace, TraceStep } from "./api.ts";
import { Icon, type IconName } from "./icon.tsx";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import { Button, Card, Check, Code, Detail, Empty, Item, List, Problem, report, Skeleton } from "./ui.tsx";

export function TracesTab({ base }: { base: string }) {
	const settings = useData<Settings>(`${base}/settings`);
	const { traces } = useData<{ traces: Trace[] }>(`${base}/traces`);
	const [chosen, setChosen] = useState("");
	const trace = traces.find((t) => t.id === chosen) ?? traces[0];
	return (
		<Columns className="lg:grid-cols-[22rem_minmax(0,1fr)]">
			<Column label="最近的回答" className="gap-3.5">
				<Card tone="lemon" className="gap-1!">
					<Check
						label="记录回答过程"
						value={settings.trace}
						onChange={(trace) => {
							change("PUT", `${base}/settings`, { ...settings, trace }).catch(report);
						}}
					/>
					<div className="flex items-end justify-between gap-3">
						<p className="text-mut text-sm">会存下用户的问题和工具返回的内容，查完记得关。只留 7 天，用户删除对话时一起删除。</p>
						<Button kind="plain" icon="refresh" label="刷新" onClick={refresh} />
					</div>
				</Card>
				<List label="最近的回答">
					{traces.map((t) => (
						<Item
							key={t.id}
							title={t.question}
							hint={`${t.owner}，${moment(t.created_at)}`}
							end={<span className="font-cute text-lg">{t.error ? "失败" : seconds(t.ms)}</span>}
							selected={t === trace}
							onClick={() => setChosen(t.id)}
						/>
					))}
				</List>
			</Column>
			{trace ? (
				<Detail title={trace.question} open={trace.id === chosen} onClose={() => setChosen("")}>
					<Suspense key={trace.id} fallback={<Waiting />}>
						<Steps path={`${base}/traces/${trace.id}`} />
					</Suspense>
				</Detail>
			) : (
				<Empty>{settings.trace ? "还没有记录，等有人来聊。" : "打开“记录回答过程”之后，这里会显示它是怎么一步步回答的。"}</Empty>
			)}
		</Columns>
	);
}

const Waiting = () => (
	<div role="status" aria-label="正在读取" className="flex flex-col gap-6">
		{[0, 1, 2, 3].map((i) => (
			<Skeleton key={i} className="h-18 w-full rounded-3xl" />
		))}
	</div>
);

/** 时间条的颜色，和图标一样按这一步做的事区分 */
const LOOKS: Record<TraceStep["kind"], { icon: IconName; color: string }> = {
	model: { icon: "model", color: "#bda6f5" },
	tool: { icon: "toolbox", color: "#ffd257" },
};

function Steps({ path }: { path: string }) {
	const t = useData<Trace>(path);
	const steps = t.steps ?? [];
	const total = Math.max(
		1,
		steps.reduce((sum, s) => sum + s.ms, 0),
	);
	let passed = 0;
	return (
		<>
			<h2 className="wrap-anywhere line-clamp-3 shrink-0 font-cute text-2xl/8.5 max-lg:hidden">{t.question}</h2>
			<p className="mb-6 text-mut text-sm">
				{t.owner}，{moment(t.created_at)}，{number(t.tokens)} token
				{t.cost > 0 && `，${yuan(t.cost)}`}
			</p>
			<ol>
				{(t.system || t.prompt) && (
					<Step icon="chat" title="听到一句话">
						<Part title="系统说明" text={t.system} />
						<Part title="交给模型的消息" text={t.prompt} />
					</Step>
				)}
				{steps.map((s, i) => {
					const { icon, color } = LOOKS[s.kind];
					const from = passed;
					passed += s.ms;
					return (
						<Step
							key={i}
							icon={icon}
							title={s.kind === "model" ? "想怎么说" : `用 ${s.name}`}
							end={seconds(s.ms)}
							bar={{ color, from: (from / total) * 100, width: (s.ms / total) * 100 }}
							hint={
								<>
									{s.kind === "model" && `${s.name}，输入 ${number(s.tokens.input)}，输出 ${number(s.tokens.output)}`}
									{s.status !== "ok" && ` ${s.status}`}
								</>
							}
						>
							<Part title={s.kind === "model" ? "收到的" : "参数"} text={s.input} />
							<Part title={s.kind === "model" ? "写出的" : "结果"} text={s.output} />
						</Step>
					);
				})}
				<Step icon="send" title="发出去" last>
					{t.error && <Problem>{t.error}</Problem>}
					{t.reply && <p className="bubble mt-1.5 bg-sky!">{t.reply}</p>}
				</Step>
			</ol>
		</>
	);
}

function Step({
	icon,
	title,
	end,
	bar,
	hint,
	last,
	children,
}: {
	icon: IconName;
	title: string;
	end?: string;
	bar?: { color: string; from: number; width: number };
	hint?: ReactNode;
	last?: boolean;
	children?: ReactNode;
}) {
	return (
		<li className="relative flex gap-4 pb-6">
			{!last && <span aria-hidden="true" className="absolute top-14 bottom-1 left-6 border-off-deep border-l-4 border-dotted" />}
			<Icon name={icon} size={48} />
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline justify-between gap-3">
					<h3 className="wrap-anywhere font-cute text-lg/6.5">{title}</h3>
					<span className="shrink-0 text-mut text-sm">{end}</span>
				</div>
				{bar && (
					<div aria-hidden="true" className="relative mt-2 mb-1.5 h-2.5 overflow-hidden rounded-full bg-off">
						<span
							className="absolute inset-y-0 min-w-2.5 rounded-full"
							style={{ left: `min(${bar.from}%, 100% - 10px)`, width: `${bar.width}%`, background: bar.color }}
						/>
					</div>
				)}
				{hint && <p className="wrap-anywhere text-mut text-sm">{hint}</p>}
				{children}
			</div>
		</li>
	);
}

function Part({ title, text }: { title: string; text?: string }) {
	if (!text) return null;
	return (
		<details className="group mt-1.5">
			<summary className="flex h-8 w-fit items-center gap-1 rounded-xl bg-off pr-3 pl-2 text-mut text-sm transition-colors hover:bg-lilac [&::-webkit-details-marker]:hidden">
				<Icon name="next" size={14} className="transition-transform duration-300 ease-spring group-open:rotate-90" />
				{title}
			</summary>
			<div className="mt-2">
				<Code>{text}</Code>
			</div>
		</details>
	);
}
