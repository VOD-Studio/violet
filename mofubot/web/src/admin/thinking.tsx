import { type CSSProperties, useState } from "react";
import type { Model } from "./api.ts";
import { cn } from "./lib/utils.ts";
import { Hint } from "./ui.tsx";

type Level = Model["thinking"];

const LEVELS: { id: Exclude<Level, "">; label: string; hint: string; color: string; pale: string }[] = [
	{ id: "off", label: "不想", hint: "直接回答，最快也最省。", color: "#c9c0dc", pale: "#d8d0e6" },
	{ id: "low", label: "低", hint: "稍微想一想。", color: "#8fcdff", pale: "#a9daff" },
	{ id: "medium", label: "中", hint: "想清楚再说。", color: "#bda6f5", pale: "#cdbbfa" },
	{ id: "high", label: "高", hint: "仔细推敲，要多等一会儿。", color: "#ff9dbb", pale: "#ffb3ca" },
	{ id: "max", label: "最高", hint: "想到底，最慢也最贵。", color: "#ffcf4d", pale: "#ffdf80" },
];
const LAST = LEVELS.length - 1;
/** 没有设置时停在中间，只作示意 */
const REST = 2;

const CHEEKS =
	'<ellipse cx="21" cy="38.4" rx="2.8" ry="1.8" fill="#ff8fae" stroke="none"/><ellipse cx="43" cy="38.4" rx="2.8" ry="1.8" fill="#ff8fae" stroke="none"/>';
const SMILE = '<path d="M29 37q1.5 2.2 3 0q1.5 2.2 3 0" stroke-width="2.2"/>';
const dots = (y: number, r = 2.4) =>
	`<circle cx="25" cy="${y}" r="${r}" fill="#43355f" stroke="none"/><circle cx="39" cy="${y}" r="${r}" fill="#43355f" stroke="none"/>`;
const star = (x: number, y: number, r: number, fill: string, line = 0) =>
	`<path d="M${x} ${y - r}l${r * 0.3} ${r * 0.7} ${r * 0.7} ${r * 0.3}-${r * 0.7} ${r * 0.3}-${r * 0.3} ${r * 0.7}-${r * 0.3}-${r * 0.7}-${r * 0.7}-${r * 0.3} ${r * 0.7}-${r * 0.3}Z" fill="${fill}" ${line ? `stroke-width="${line}"` : 'stroke="none"'}/>`;

/** 机器人在每一档的表情，和 LEVELS 一一对应 */
const FACES = [
	`<path d="M21.5 32.500q3.5 3 7 0M35.5 32.500q3.5 3 7 0" stroke-width="2.4"/><path d="M30 38.500h4" stroke-width="2.2"/><g class="snore"><path d="M50 1h6l-6 7h6" stroke-width="2.6"/><path d="M60-7h4l-4 5h4" stroke-width="2.2"/></g>`,
	`${dots(33)}${SMILE}`,
	`${dots(30.5)}<circle cx="32" cy="38.5" r="1.8" stroke-width="2"/>`,
	`<path d="M21 28.500l6 1.800M43 28.500l-6 1.8" stroke-width="2.4"/>${dots(33.6, 2.7)}<path d="M29.5 39h5" stroke-width="2.2"/><path d="M22-1l-4-3M42-1l4-3" stroke="#ff7fa2" stroke-width="2.8"/>`,
	`${star(25, 33, 5.6, "#43355f")}${star(39, 33, 5.6, "#43355f")}<path d="M28.5 38.200q3.5 4.5 7 0Z" fill="#ff8fae" stroke-width="2"/>${star(4, 10, 7, "#ffe070", 2.4)}${star(60, 8, 8.5, "#ffe070", 2.4)}`,
];

function Robot({ level }: { level: number }) {
	return (
		<svg
			key={level}
			aria-hidden="true"
			className={cn("sticker-img block size-14 overflow-visible", level === LAST ? "buzz" : "boing")}
			viewBox="-5 -5 74 74"
			strokeLinecap="round"
			strokeLinejoin="round"
			stroke="#43355f"
			strokeWidth={3}
			fill="none"
			dangerouslySetInnerHTML={{
				__html: `<path d="M32 14V7"/><circle cx="32" cy="6" r="${3.4 + level * 0.5}" fill="${level > 0 ? "#ffe070" : "#f5f2fa"}"/><path d="M8 31Q3 31 3 36T8 42ZM56 31Q61 31 61 36T56 42Z" fill="#fff"/><path d="M19 14H45Q56 14 56 25V43Q56 54 45 54H19Q8 54 8 43V25Q8 14 19 14Z" fill="var(--level)"/><path d="M21 22H43Q50 22 50 29V39Q50 46 43 46H21Q14 46 14 39V29Q14 22 21 22Z" fill="#fff" stroke-width="2.6"/>${CHEEKS}${FACES[level]}`,
			}}
		/>
	);
}

/** 思考程度的拖拉条。拖动时跟着手指走，松开后落到最近的一档。空值表示由模型自己决定 */
export function Thinking({ value, onChange }: { value: Level; onChange: (value: Level) => void }) {
	const chosen = LEVELS.findIndex((l) => l.id === value);
	const level = chosen < 0 ? REST : chosen;
	const [drag, setDrag] = useState<number | null>(null);
	const at = drag ?? level;
	const shown = LEVELS[Math.round(at)] ?? LEVELS[REST];
	const idle = chosen < 0 && drag === null;
	const set = (next: number) => onChange(LEVELS[Math.min(LAST, Math.max(0, Math.round(next)))]?.id ?? "");
	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<div className="flex items-center justify-between gap-3">
				<h3 id="thinking" className="font-cute text-lg/6.5">
					思考
				</h3>
				<button
					type="button"
					aria-pressed={chosen < 0}
					onClick={() => onChange(chosen < 0 ? "medium" : "")}
					className="h-9 rounded-[14px] bg-off px-3 font-cute text-[15px] transition-colors not-aria-pressed:hover:bg-lilac aria-pressed:bg-sun aria-pressed:text-plum"
				>
					让模型自己定
				</button>
			</div>
			<div
				data-idle={idle}
				data-drag={drag !== null}
				className="slider relative mt-3 h-21 touch-pan-y select-none"
				style={
					{ "--at": at / LAST, "--level": shown?.color, "--stripe-a": shown?.color, "--stripe-b": shown?.pale } as CSSProperties
				}
			>
				<div className="absolute inset-x-0 top-3.5 h-7 overflow-hidden rounded-full bg-field">
					<div className="slider-fill striped h-full rounded-full" />
				</div>
				<div aria-hidden="true" className="absolute inset-x-7 inset-y-0">
					{LEVELS.map((l, i) => (
						<span key={l.id} className="absolute top-0 flex w-0 flex-col items-center" style={{ left: `${(i / LAST) * 100}%` }}>
							<span
								className={cn("mt-6 size-2.5 rounded-full transition-colors", i <= at && !idle ? "bg-white/85" : "bg-mut/35")}
							/>
							<span
								className={cn(
									"mt-6.5 font-cute text-base/5 whitespace-nowrap transition-colors",
									!idle && l === shown ? "text-ink" : "text-mut",
								)}
							>
								{l.label}
							</span>
						</span>
					))}
					<span className="slider-thumb absolute top-0">
						<Robot level={Math.round(at)} />
					</span>
				</div>
				<input
					type="range"
					min={0}
					max={LAST}
					step="any"
					value={at}
					aria-labelledby="thinking"
					aria-valuetext={idle ? "让模型自己定" : shown?.label}
					onChange={(e) => setDrag(e.currentTarget.valueAsNumber)}
					onPointerDown={() => setDrag(level)}
					onPointerUp={(e) => {
						set(e.currentTarget.valueAsNumber);
						setDrag(null);
					}}
					onPointerCancel={() => setDrag(null)}
					onKeyDown={(e) => {
						const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -LAST, End: LAST, " ": 0 }[e.key];
						if (step === undefined) return;
						e.preventDefault();
						set(level + step);
					}}
					className="slider-input absolute inset-0 m-0 size-full cursor-grab appearance-none rounded-3xl bg-transparent opacity-0 active:cursor-grabbing"
				/>
				<span aria-hidden="true" className="slider-focus" />
			</div>
			<Hint>{idle ? "由模型自己决定想多久。" : shown?.hint}保存时会问一次服务商，不支持会告诉你。</Hint>
		</div>
	);
}
