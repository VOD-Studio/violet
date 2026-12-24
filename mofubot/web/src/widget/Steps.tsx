import { useId, useState } from "preact/hooks";
import { hostOf, openable, type Step, summary } from "./steps.ts";

const PATHS = {
	think: "M9 18h6M10 21h4M8.5 15c-1.6-1.2-2.5-3-2.5-5a6 6 0 0 1 12 0c0 2-.9 3.8-2.5 5z",
	search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
	tool: "M5 13l5 5L19 7",
	bad: "M12 6v8M12 18.5v.01",
	chevron: "M9 6l6 6-6 6",
};
const Line = ({ name, class: extra = "" }: { name: keyof typeof PATHS; class?: string }) => (
	<svg class={`line ${extra}`} viewBox="0 0 24 24" aria-hidden="true">
		<path d={PATHS[name]} />
	</svg>
);
const STATUS: Record<string, string> = { ok: "", running: "", error: "没有成功", rejected: "已取消", unknown: "结果未知" };

function StepRow({ step, live }: { step: Step; live: boolean }) {
	const found = openable(step);
	const running = live && step.status === "running";
	const state = running ? "" : (STATUS[step.status] ?? "停下了");
	const mark = step.kind === "think" ? "think" : state ? "bad" : step.sources ? "search" : "tool";
	return (
		<li class={state ? "bad" : ""}>
			<span class="mark" aria-hidden="true">
				{running ? <span class="spinner" /> : <Line name={mark} />}
			</span>
			<div class="body">
				{step.kind === "think" ? (
					<p class="thought">{step.text || (running ? "正在想…" : "想了想")}</p>
				) : (
					<p class="what">
						{step.title}
						{step.detail && <q>{step.detail}</q>}
						{state && <span>（{state}）</span>}
					</p>
				)}
				{found.length > 0 && (
					<ul class="found">
						{found.map((s) => (
							<li key={s.url}>
								<a href={s.url} target="_blank" rel="noopener noreferrer">
									<span>{s.title || hostOf(s.url)}</span>
									<small>{hostOf(s.url)}</small>
								</a>
							</li>
						))}
					</ul>
				)}
			</div>
		</li>
	);
}

/** 回答之前想了什么、查了什么。平时只占一行，点开看全部 */
export function Process({ steps, live }: { steps: Step[]; live: boolean }) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const working = live && steps.some((s) => s.status === "running");
	return (
		<div class="process">
			<button type="button" class="now" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
				<span class={working ? "words working" : "words"}>{summary(steps, live)}</span>
				<Line name="chevron" class="chevron" />
			</button>
			<div id={id} class="fold" inert={!open}>
				<ol>
					{steps.map((s) => (
						<StepRow key={s.id} step={s} live={live} />
					))}
				</ol>
			</div>
		</div>
	);
}
