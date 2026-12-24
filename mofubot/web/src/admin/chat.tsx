import { useRef, useState } from "react";
import { when } from "../shared/format.ts";
import { api, type ChatRoom, type ChatSettings, type Observation, type Settings, type Site } from "./api.ts";
import { Picks } from "./audience.tsx";
import { HOUR_LEVELS, hoursFrom, levelOf, periodsFrom } from "./hours.ts";
import { Die, Tape } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { MemoryView } from "./memory.tsx";
import { change, useData } from "./query.ts";
import { Feed, Said, Say, Typing, useRehearsal } from "./rehearsal.tsx";
import { Column, Columns, useWide } from "./scroll.tsx";
import { Button, Check, Detail, Empty, Hint, Item, List, report, Seg, useSettled } from "./ui.tsx";

export function ChatTab({ base, site }: { base: string; site: Site }) {
	const [view, setView] = useState<"rooms" | "memory">("rooms");
	return (
		<>
			<Seg
				label="聊天室"
				className="self-start"
				value={view}
				onChange={setView}
				items={[
					["rooms", "在哪些群里"],
					["memory", "记住的事和说法"],
				]}
			/>
			{view === "rooms" ? <Rooms base={base} site={site} /> : <MemoryView base={base} />}
		</>
	);
}

function Rooms({ base, site }: { base: string; site: Site }) {
	const { rooms } = useData<{ rooms: ChatRoom[] }>(`${base}/rooms`, () => 10_000);
	const settings = useData<Settings>(`${base}/settings`);
	const [chosen, setChosen] = useState("");
	const wide = useWide();
	const room = rooms.find((r) => r.id === chosen) ?? rooms[0];
	const saveChat = async (patch: Partial<ChatSettings>) => {
		// 其他标签页可能改过别的设置，保存前重新读取
		const now = await api<Settings>("GET", `${base}/settings`);
		await change("PUT", `${base}/settings`, { ...now, chat: { ...now.chat, ...patch } });
	};
	if (!room)
		return (
			<Empty title="还没有加入聊天室">
				把助手的账号加进网站的聊天室，那里有人说话之后就会出现在这里。
				<div className="mx-auto mt-4 max-w-xs text-left text-ink">
					<Check
						label="在群里发言"
						value={settings.chat.enabled}
						onChange={(enabled) => {
							saveChat({ enabled }).catch(report);
						}}
					/>
				</div>
			</Empty>
		);
	const name = room.name || room.id;
	const talk = <Talk key={room.id} base={base} site={site} room={room} />;
	const controls = <RoomSettings key={room.id} base={base} room={room} rooms={rooms} settings={settings} saveChat={saveChat} />;
	return (
		<Columns at="xl" className="lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_17.75rem]">
			<Column>
				<List label="聊天室">
					{rooms.map((r) => (
						<Item
							key={r.id}
							media={<Die name={r.name || r.id} size={42} />}
							title={
								<span className="flex items-baseline justify-between gap-2">
									<span className="truncate">{r.name || r.id}</span>
									<time className="shrink-0 font-normal font-sans text-[13px] text-mut">{when(r.active_at)}</time>
								</span>
							}
							hint={
								(r.platform ? `${r.platform} · ` : "") +
								(r.direct ? "私聊" : Date.parse(r.paused_until) > Date.now() ? "安静一天" : r.last || "发了图片")
							}
							selected={wide ? r === room : r.id === chosen}
							onClick={() => setChosen(r.id)}
						/>
					))}
				</List>
			</Column>
			{wide ? (
				<>
					<Column>{talk}</Column>
					<Column className="lg:max-xl:col-start-2">{controls}</Column>
				</>
			) : (
				<Detail title={name} open={room.id === chosen} onClose={() => setChosen("")}>
					<div className="flex flex-col gap-6">
						{talk}
						<div className="px-2">{controls}</div>
					</div>
				</Detail>
			)}
		</Columns>
	);
}

type Message = Observation["messages"][number] & { why?: string };

/** 把每次“看一眼”的理由放到对应的消息旁边：开口的写在它说的话下面，没开口的写在当时最后一条消息之后 */
function timeline({ messages, looks }: Observation) {
	const list: Message[] = messages.map((m) => ({ ...m }));
	const silent = new Map<string, string>();
	for (const look of looks) {
		const at = Date.parse(look.at);
		if (look.spoke) {
			const said = list.find((m) => m.self && !m.why && Date.parse(m.at) >= at - 2000);
			if (said) said.why = look.why;
			continue;
		}
		const before = list.findLast((m) => Date.parse(m.at) <= at);
		if (before) silent.set(before.id, look.why);
	}
	return { list, silent };
}

function Talk({ base, site, room }: { base: string; site: Site; room: ChatRoom }) {
	const seen = useData<Observation>(`${base}/observation?room=${encodeURIComponent(room.id)}`, () => 5000);
	const { entries, busy, send, clear } = useRehearsal({ site: site.id, room: room.id });
	const { list, silent } = timeline(seen);
	return (
		<section
			aria-label="最近的对话"
			className="sheet-dots relative flex min-h-110 min-w-0 flex-col gap-2 rounded-[34px] p-3 max-lg:h-[60dvh] lg:max-xl:h-[calc(100dvh-19rem)] xl:grow xl:basis-0"
		>
			<Tape width={116} left="calc(50% - 58px)" />
			{seen.private ? (
				<div className="grid flex-1 place-items-center">
					<Empty title="这是私聊">内容只属于对方，这里不显示。</Empty>
				</div>
			) : (
				<>
					<Feed label="最近的对话" newest={`${list.at(-1)?.id} ${seen.looks.length} ${entries.length} ${busy}`}>
						{list.length === 0 && <Hint>还没有保存过对话。</Hint>}
						{list.map((m, i) => (
							<div key={m.id} className="flex flex-col gap-3.5">
								{m.self ? (
									<Said mine texts={[m.text || m.images || "（发了图片）"]} why={m.why} />
								) : (
									<div className="flex min-w-0 gap-2.5 pr-8">
										<Die name={m.name} round size={38} className={cn(list[i - 1]?.name === m.name && "invisible")} />
										<div className="min-w-0">
											{list[i - 1]?.name !== m.name && <p className="text-[13px] text-mut">{m.name}</p>}
											<p className="bubble">{m.text || `（图片）${m.images}`}</p>
										</div>
									</div>
								)}
								{silent.has(m.id) && <p className="pl-12 text-right text-mut text-sm">没接话：{silent.get(m.id)}</p>}
							</div>
						))}
						{seen.thinking && <Typing>它在想要不要接话</Typing>}
						{entries.length > 0 && (
							<div className="flex items-center gap-3 text-mut text-sm">
								<hr className="flex-1 border-mut/30 border-dashed" />
								以下是试的，不会发到群里
								<button type="button" onClick={clear} className="rounded-lg px-1.5 underline underline-offset-4">
									清掉
								</button>
								<hr className="flex-1 border-mut/30 border-dashed" />
							</div>
						)}
						{entries.map((v, i) =>
							v.self ? (
								<Said key={i} mine {...v} why={v.silent ? `没接话：${v.why}` : v.why} />
							) : (
								<div key={i} className="pop flex min-w-0 gap-2.5 pr-8">
									<Die name="我" round size={38} />
									<p className="bubble">{v.text}</p>
								</div>
							),
						)}
						{busy && <Typing>它在想要不要接话</Typing>}
					</Feed>
					<Say placeholder="试着说一句，看它接不接" busy={busy} onSend={send} />
				</>
			)}
		</section>
	);
}

const VOLUMES = [
	{ label: "只答话", value: 0 },
	{ label: "偶尔", value: 0.1 },
	{ label: "适中", value: 0.3 },
	{ label: "话多", value: 0.7 },
] as const;
const nearest = (frequency: number) =>
	VOLUMES.reduce(
		(best, v, i) => (Math.abs(v.value - frequency) < Math.abs((VOLUMES[best]?.value ?? 0) - frequency) ? i : best),
		0,
	);

function RoomSettings({
	base,
	room,
	rooms,
	settings,
	saveChat,
}: {
	base: string;
	room: ChatRoom;
	rooms: ChatRoom[];
	settings: Settings;
	saveChat: (patch: Partial<ChatSettings>) => Promise<void>;
}) {
	const save = (patch: Partial<ChatRoom>) => change("PUT", `${base}/rooms`, { ...room, ...patch });
	const flip = (patch: Partial<ChatRoom>) => {
		save(patch).catch(report);
	};
	const [frequency, setFrequency] = useSettled((value: number) => save({ frequency: value }));
	const paused = Date.parse(room.paused_until) > Date.now();
	const volume = nearest(frequency ?? room.frequency ?? settings.chat.frequency);
	const followsDefault = frequency === null && room.frequency === null;
	return (
		<section aria-label="这个群的设置" className="flex flex-col">
			<h2 className="wrap-anywhere font-cute text-2xl/8.5 max-lg:hidden">{room.name || room.id}</h2>
			<p className="mb-3.5 text-mut text-sm max-lg:hidden">{room.direct ? "私聊，总会回复" : paused ? "正在安静" : "群聊"}</p>
			{!room.direct && (
				<>
					<label className="relative flex h-13 items-center justify-between overflow-hidden rounded-[20px] bg-pink px-4.5 has-focus-visible:outline-2 has-focus-visible:outline-accent has-focus-visible:outline-offset-2">
						<span
							aria-hidden="true"
							className="striped absolute inset-y-0 left-0 rounded-[20px] [--stripe-a:var(--pink-deep)] [--stripe-b:light-dark(#ffd7e3,#6b3650)] transition-[width] duration-450 ease-out-soft"
							style={{ width: `${25 + volume * 25}%` }}
						/>
						<span className="relative">说多少</span>
						<span className="relative font-cute text-lg">{VOLUMES[volume]?.label}</span>
						<input
							type="range"
							min={0}
							max={VOLUMES.length - 1}
							value={volume}
							aria-valuetext={VOLUMES[volume]?.label}
							onChange={(e) => setFrequency(VOLUMES[e.currentTarget.valueAsNumber]?.value ?? 0)}
							className="absolute inset-0 m-0 size-full cursor-ew-resize opacity-0"
						/>
					</label>
					<div className="mt-1.5 flex h-7 items-center text-mut text-sm">
						{followsDefault ? (
							"跟随说话的习惯"
						) : (
							<button type="button" onClick={() => flip({ frequency: null })} className="rounded-lg underline underline-offset-4">
								改回跟随说话的习惯
							</button>
						)}
					</div>
					<Hours periods={settings.chat.periods} onSave={(periods) => saveChat({ periods })} />
				</>
			)}
			<div className="mt-3">
				{!room.direct && (
					<>
						<Check label="没叫它也看着群里" value={room.listen} onChange={(listen) => flip({ listen })} />
						<Check label="学大家的说法" value={room.learn} onChange={(learn) => flip({ learn })} />
						<Check label="更新后告诉大家" value={room.announce} onChange={(announce) => flip({ announce })} />
					</>
				)}
				<Check label="记住聊过的事" value={room.remember} onChange={(remember) => flip({ remember })} />
				{/* 其他平台的开关在平台账号上 */}
				{!room.platform && (
					<Check
						label="在网站的聊天室里发言"
						value={settings.chat.enabled}
						onChange={(enabled) => {
							saveChat({ enabled }).catch(report);
						}}
					/>
				)}
			</div>
			{!room.direct && <Circle base={base} room={room} rooms={rooms} />}
			<Button
				className="mt-3"
				onClick={() => save({ paused_until: new Date(paused ? 0 : Date.now() + 24 * 3600_000).toISOString() })}
			>
				{paused ? "恢复说话" : "安静一天"}
			</Button>
		</section>
	);
}

/** 选择与这个群互通的群，互通的群共用同一个 circle */
function Circle({ base, room, rooms }: { base: string; room: ChatRoom; rooms: ChatRoom[] }) {
	const others = rooms.filter((r) => !r.direct && r.id !== room.id);
	if (others.length === 0) return null;
	const linked = others.filter((r) => room.circle && r.circle === room.circle);
	const pick = async (ids: string[]) => {
		const circle = room.circle || others.find((r) => ids.includes(r.id) && r.circle)?.circle || room.id;
		const join = others.filter((r) => ids.includes(r.id) && r.circle !== circle);
		const leave = linked.filter((r) => !ids.includes(r.id));
		if (room.circle !== circle) await change("PUT", `${base}/rooms`, { ...room, circle });
		for (const r of join) await change("PUT", `${base}/rooms`, { ...r, circle });
		for (const r of leave) await change("PUT", `${base}/rooms`, { ...r, circle: "" });
	};
	return (
		<div className="mt-3 flex flex-col gap-1.5">
			<h3 className="font-cute text-[19px]/6.5">和哪些群互通</h3>
			<Hint>它会在这些群里提起彼此聊过的事，选中的群之间也互通。</Hint>
			<Picks
				label="和哪些群互通"
				options={others.map((r) => [r.id, r.name || r.id])}
				value={linked.map((r) => r.id)}
				onChange={(ids) => {
					pick(ids).catch(report);
				}}
			/>
		</div>
	);
}

const BARS = [
	{ height: 10, color: "var(--off-switch)" },
	{ height: 34, color: "#ffd257" },
	{ height: 62, color: "#7cbcff" },
	{ height: 96, color: "#ff8fae" },
] as const;

/** 24 根柱子表示一天里每个小时说多少，上下拖动调整，可以一次划过好几根 */
function Hours({
	periods,
	onSave,
}: {
	periods: ChatSettings["periods"];
	onSave: (periods: ChatSettings["periods"]) => Promise<void>;
}) {
	const [draft, setDraft] = useSettled((hours: number[]) => onSave(periodsFrom(hours)));
	const [current, setCurrent] = useState(12);
	const [hover, setHover] = useState<number | null>(null);
	const box = useRef<HTMLDivElement>(null);
	const hours = draft ?? hoursFrom(periods);
	const set = (hour: number, level: number) => {
		const next = Math.min(HOUR_LEVELS.length - 1, Math.max(0, level));
		if (levelOf(hours[hour] ?? 1) === next) return;
		setDraft(hours.with(hour, HOUR_LEVELS[next]?.factor ?? 1));
	};
	const paint = (event: React.PointerEvent) => {
		const area = box.current?.getBoundingClientRect();
		if (!area) return;
		const hour = Math.min(23, Math.max(0, Math.floor(((event.clientX - area.left) / area.width) * 24)));
		setHover(hour);
		if (event.buttons !== 1) return;
		setCurrent(hour);
		set(hour, Math.floor((1 - (event.clientY - area.top) / area.height) * HOUR_LEVELS.length));
	};
	const shown = hover ?? null;
	return (
		<div className="mt-4">
			<h3 className="font-cute text-[19px]/6.5">什么时候话多</h3>
			<p className="h-5 text-mut text-sm">
				{shown === null ? "上下拖动调整，所有群共用" : `${shown} 点，${HOUR_LEVELS[levelOf(hours[shown] ?? 1)]?.label}`}
			</p>
			{/* biome-ignore lint/a11y/useSemanticElements: 一组滑杆，不需要 fieldset 的样式 */}
			<div
				ref={box}
				role="group"
				aria-label="每小时说多少"
				className="mt-3 grid touch-none grid-cols-[repeat(24,minmax(0,1fr))]"
				onPointerDown={(e) => {
					e.currentTarget.setPointerCapture(e.pointerId);
					paint(e);
				}}
				onPointerMove={paint}
				onPointerLeave={() => setHover(null)}
			>
				{hours.map((factor, hour) => {
					const level = levelOf(factor);
					const bar = BARS[level] ?? BARS[2];
					return (
						<div
							key={hour}
							role="slider"
							tabIndex={hour === current ? 0 : -1}
							aria-label={`${hour} 点`}
							aria-valuemin={0}
							aria-valuemax={HOUR_LEVELS.length - 1}
							aria-valuenow={level}
							aria-valuetext={HOUR_LEVELS[level]?.label}
							onFocus={() => setHover(hour)}
							onBlur={() => setHover(null)}
							onKeyDown={(e) => {
								const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
								const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
								if (!move && !step) return;
								e.preventDefault();
								if (step) return set(hour, level + step);
								const next = Math.min(23, Math.max(0, hour + (move ?? 0)));
								setCurrent(next);
								(box.current?.children[next] as HTMLElement | undefined)?.focus();
							}}
							className="flex h-24 cursor-ns-resize items-end rounded-full px-[1.5px]"
						>
							<span
								className={cn(
									"block w-full rounded-full transition-[height,background-color,filter] duration-300 ease-spring",
									hover === hour && "brightness-90",
								)}
								style={{ height: bar.height, background: bar.color }}
							/>
						</div>
					);
				})}
			</div>
			<div aria-hidden="true" className="mt-2 flex justify-between text-[13px] text-mut">
				<span>0 点</span>
				<span>12 点</span>
				<span>24 点</span>
			</div>
		</div>
	);
}
