import { useState } from "react";
import { moment, when } from "../shared/format.ts";
import type { CallEntry } from "./api.ts";
import { Die } from "./icon.tsx";
import { refresh, useData } from "./query.ts";
import { Button, Card, Code, Detail, Empty, Item, List, Problem, Seg, Tag } from "./ui.tsx";

const STATUS: Record<string, { label: string; tone: "mint" | "pink" | "lemon" | "off" }> = {
	ok: { label: "成功", tone: "mint" },
	error: { label: "失败", tone: "pink" },
	rejected: { label: "本人不同意", tone: "off" },
	confirmation_required: { label: "等本人", tone: "lemon" },
	unknown: { label: "结果未知", tone: "lemon" },
	pending: { label: "进行中", tone: "off" },
};
type Filter = "all" | "ok" | "confirmation_required" | "error";

const pretty = (text: string) => {
	try {
		return JSON.stringify(JSON.parse(text), null, 2);
	} catch {
		return text;
	}
};

export function CallsTab({ base }: { base: string }) {
	const { calls } = useData<{ calls: CallEntry[] }>(`${base}/calls`);
	const [filter, setFilter] = useState<Filter>("all");
	const [chosen, setChosen] = useState("");
	const shown = calls.filter((c) => filter === "all" || c.status === filter);
	const call = shown.find((c) => c.id === chosen) ?? shown[0];
	const status = (c: CallEntry) => STATUS[c.status] ?? { label: c.status, tone: "off" as const };
	return (
		<div className="grid grid-cols-1 items-start gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
			<section aria-label="调用记录" className="flex min-w-0 flex-col gap-4">
				<div className="flex items-center justify-between gap-3">
					<Seg
						label="结果"
						value={filter}
						onChange={setFilter}
						items={[
							["all", "全部"],
							["ok", "成功"],
							["confirmation_required", "等本人"],
							["error", "失败"],
						]}
					/>
					<Button kind="plain" icon="refresh" label="刷新" onClick={refresh} />
				</div>
				{shown.length === 0 && <Empty>{calls.length === 0 ? "还没有调用过网站的功能。" : "没有这一类记录。"}</Empty>}
				<List label="最近 200 次调用">
					{shown.map((c) => (
						<Item
							key={c.id}
							media={<Die name={c.function} size={42} />}
							title={c.function}
							hint={c.user_id}
							end={
								<>
									<time className="text-mut text-sm max-sm:hidden">{when(c.created_at)}</time>
									<Tag tone={status(c).tone}>{status(c).label}</Tag>
								</>
							}
							selected={c === call}
							onClick={() => setChosen(c.id)}
						/>
					))}
				</List>
			</section>
			{call && (
				<Detail title={call.function} open={call.id === chosen} onClose={() => setChosen("")} className="sticky top-8">
					<Card dotted tape title={call.function} hint={`${call.user_id}，${moment(call.created_at)}`}>
						<h3 className="font-cute text-lg/6.5">交给网站的</h3>
						<Code>{pretty(call.arguments) || "没有参数"}</Code>
						<h3 className="font-cute text-lg/6.5">结果</h3>
						{call.status === "error" ? <Problem>{call.message || "失败"}</Problem> : <p>{call.message || status(call).label}</p>}
					</Card>
				</Detail>
			)}
		</div>
	);
}
