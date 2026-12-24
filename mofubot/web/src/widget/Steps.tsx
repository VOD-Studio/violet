import { useId, useState } from "preact/hooks";
import { allSources, hostOf, leading, openable, type Step, summary } from "./steps.ts";

/** 每一步的图标，键与接入协议里的 icon 相同 */
const PATHS: Record<string, string> = {
	think: "M9 18h6M10 21h4M8.5 15c-1.6-1.2-2.5-3-2.5-5a6 6 0 0 1 12 0c0 2-.9 3.8-2.5 5z",
	search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
	web: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 12h17M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z",
	read: "M12 7v13M12 7C10 5.4 7.4 5 4 5v13c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V5c-3.4 0-6 .4-8 2z",
	memory: "M7 3h10a1 1 0 0 1 1 1v17l-6-4.5L6 21V4a1 1 0 0 1 1-1z",
	chat: "M4 5h16v11h-8.5L7 20v-4H4z",
	file: "M6 3h8l4 4v14H6zM14 3v4h4",
	list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
	time: "M12 21a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 8v5l3 2",
	usage: "M5 20v-7M12 20V5M19 20v-10",
	image: "M4 5h16v14H4zM4.5 17l4.5-4.5 3.5 3.5 2.5-2.5 4.5 4M15.5 9h.01",
	music: "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
	voice: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21",
	write: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
	agent: "M6 9h12v10H6zM12 9V5M9.5 13.5v1M14.5 13.5v1M3 13v3M21 13v3",
	tool: "M5 13l5 5L19 7",
	bad: "M12 6v8M12 18.5v.01",
	chevron: "M9 6l6 6-6 6",
};
const Line = ({ name, class: extra = "" }: { name: string; class?: string }) => (
	<svg class={`line ${extra}`} viewBox="0 0 24 24" aria-hidden="true">
		<path d={PATHS[name] ?? PATHS.tool} />
	</svg>
);
const STATUS: Record<string, string> = { ok: "", running: "", error: "没有成功", rejected: "已取消", unknown: "结果未知" };

/** 来源网站的图标。由 MofuBot 代取，取到之前和取不到时显示域名的首字 */
function SiteMark({ url, image }: { url: string; image: (path: string) => string }) {
	const host = new URL(url).hostname;
	const [state, setState] = useState<"" | "shown" | "gone">("");
	return (
		<span class="site" aria-hidden="true">
			{state !== "shown" && hostOf(url).charAt(0).toUpperCase()}
			{state !== "gone" && (
				<img
					src={image(`/v1/icons/${encodeURIComponent(host)}`)}
					alt=""
					loading="lazy"
					data-shown={state === "shown"}
					onLoad={() => setState("shown")}
					onError={() => setState("gone")}
				/>
			)}
		</span>
	);
}

type Found = ReturnType<typeof allSources>;
interface WithImage {
	/** 补全 MofuBot 上的图片地址 */
	image: (path: string) => string;
}

const FoundList = ({ list, image }: { list: Found } & WithImage) => (
	<ul class="found">
		{list.map((s) => (
			<li key={s.url}>
				<a href={s.url} target="_blank" rel="noopener noreferrer">
					<SiteMark url={s.url} image={image} />
					<span class="name">{s.title || hostOf(s.url)}</span>
					<small>{hostOf(s.url)}</small>
				</a>
			</li>
		))}
	</ul>
);

function StepRow({ step, live, image }: { step: Step; live: boolean } & WithImage) {
	const found = openable(step);
	const running = live && step.status === "running";
	const state = running ? "" : (STATUS[step.status] ?? "停下了");
	const mark = step.kind === "think" ? "think" : state ? "bad" : (step.icon ?? "tool");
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
				{found.length > 0 && <FoundList list={found} image={image} />}
			</div>
		</li>
	);
}

/** 回答之前想了什么、查了什么。平时只占一行，点开看全部 */
export function Process({ steps, live, image }: { steps: Step[]; live: boolean } & WithImage) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const working = live && steps.some((s) => s.status === "running");
	return (
		<div class="process">
			<button type="button" class="now" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
				<Line name={leading(steps, live)} class="lead" />
				<span class={working ? "words working" : "words"}>{summary(steps, live)}</span>
				<Line name="chevron" class="chevron" />
			</button>
			<div id={id} class="fold" inert={!open}>
				<ol>
					{steps.map((s) => (
						<StepRow key={s.id} step={s} live={live} image={image} />
					))}
				</ol>
			</div>
		</div>
	);
}

/** 叠在一起的网站图标的个数 */
const STACK = 4;

/** 回答下面的来源：叠在一起的网站图标和总数，点开列出全部 */
export function SourceStack({ steps, image }: { steps: Step[] } & WithImage) {
	const [open, setOpen] = useState(false);
	const id = useId();
	const list = allSources(steps);
	if (list.length === 0) return null;
	const sites = [...new Map(list.map((s) => [hostOf(s.url), s.url])).entries()].slice(0, STACK);
	return (
		<div class="process origins">
			<button type="button" class="now" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
				<span class="stack">
					{sites.map(([host, url]) => (
						<SiteMark key={host} url={url} image={image} />
					))}
				</span>
				<span class="words">{list.length} 个来源</span>
				<Line name="chevron" class="chevron" />
			</button>
			<div id={id} class="fold" inert={!open}>
				<div>
					<FoundList list={list} image={image} />
				</div>
			</div>
		</div>
	);
}
