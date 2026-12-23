import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, type ChatRoom, type ChatSettings, type Learned, type RoomMemory, type Settings } from "./api.ts";
import {
	Area,
	Button,
	Check,
	Choice,
	Dialog,
	Empty,
	Field,
	Fields,
	Loading,
	lines,
	NumberInput,
	Panel,
	Percent,
	Row,
	Rows,
	report,
	SaveBar,
	TabBar,
	Text,
	useLoad,
	Wide,
} from "./ui.tsx";

export function ChatTab({ base }: { base: string }) {
	const [settings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reloadRooms] = useLoad(() => api<{ rooms: ChatRoom[] }>("GET", `${base}/rooms`));
	if (!settings || !data) return <Loading />;
	return (
		<>
			{data.rooms.length === 0 ? (
				<Panel>
					<Empty>还没有收到聊天室的消息。把助手的账号加进聊天室后，这里会出现它。</Empty>
				</Panel>
			) : (
				<Panel title="聊天室">
					<Rows>
						{data.rooms.map((room) => (
							<RoomRow
								key={room.id}
								room={room}
								save={(change) => api("PUT", `${base}/rooms`, { ...room, ...change }).then(reloadRooms, report)}
							/>
						))}
					</Rows>
				</Panel>
			)}
			<MemorySection base={base} />
			<LearnedSection base={base} />
			<ChatForm base={base} settings={settings} />
		</>
	);
}

function ChatForm({ base, settings }: { base: string; settings: Settings }) {
	const [value, setValue] = useState(settings.chat);
	const [excluded, setExcluded] = useState(() => lines.from(value.learn_exclude));
	const [blocked, setBlocked] = useState(() => lines.from(value.blocked_words));
	const patch = (v: Partial<ChatSettings>) => setValue({ ...value, ...v });
	const setPeriod = (at: number, change: Partial<ChatSettings["periods"][number]>) =>
		patch({ periods: value.periods.map((p, i) => (i === at ? { ...p, ...change } : p)) });
	return (
		<>
			<Panel title="说话习惯">
				<Check label="在聊天室里发言" value={value.enabled} onChange={(enabled) => patch({ enabled })} />
				<Check label="把较长的回复分成几条" value={value.split} onChange={(split) => patch({ split })} />
				<Check label="按字数模拟打字的停顿" value={value.typing} onChange={(typing) => patch({ typing })} />
				<Fields>
					<Field label="主动聊天的积极程度" help="群里有新消息时看一眼的概率，看过之后由模型决定说不说话。0% 表示从不主动说话。">
						<Percent value={value.frequency} onChange={(frequency) => patch({ frequency })} />
					</Field>
					<Field label="出现错字的概率">
						<Percent step={0.01} value={value.typo_chance} onChange={(typo_chance) => patch({ typo_chance })} />
					</Field>
				</Fields>
			</Panel>
			<Panel
				title="时段"
				hint="倍数与积极程度相乘，0 表示这段时间不主动插话。"
				actions={
					<Button
						icon={Plus}
						onClick={() => patch({ periods: [...(value.periods ?? []), { from: "23:00", to: "07:00", factor: 0 }] })}
					>
						添加时段
					</Button>
				}
			>
				{value.periods?.length > 0 && (
					<Rows>
						{value.periods.map((p, i) => (
							<li key={i} className="grid grid-cols-[1fr_1fr_5rem_auto] items-end gap-2 py-3 first:pt-0 last:pb-0">
								<Field label="从">
									<Text type="time" value={p.from} onChange={(from) => setPeriod(i, { from })} />
								</Field>
								<Field label="到">
									<Text type="time" value={p.to} onChange={(to) => setPeriod(i, { to })} />
								</Field>
								<Field label="倍数">
									<NumberInput step={0.1} value={p.factor} onChange={(factor) => setPeriod(i, { factor })} />
								</Field>
								<Button
									kind="danger"
									icon={Trash2}
									label="删除时段"
									onClick={() => patch({ periods: value.periods.filter((_, at) => at !== i) })}
								/>
							</li>
						))}
					</Rows>
				)}
			</Panel>
			<Panel title="学习与屏蔽">
				<Fields>
					<Field label="使用学到的说法" help="在上面的聊天室列表里选择从哪里学习。">
						<Choice
							value={value.learned}
							onChange={(learned) => patch({ learned: learned as ChatSettings["learned"] })}
							options={[
								{ value: "approved", label: "只用审核过的" },
								{ value: "all", label: "除了拒绝的都用" },
								{ value: "off", label: "不使用" },
							]}
						/>
					</Field>
					<Field label="不学习这些人" help="每行一个用户名称或 ID。">
						<Area rows={2} value={excluded} onChange={setExcluded} />
					</Field>
					<Wide>
						<Field label="屏蔽词" help="每行一个。包含屏蔽词的消息不处理，包含屏蔽词的回复不发送。">
							<Area rows={2} value={blocked} onChange={setBlocked} />
						</Field>
					</Wide>
				</Fields>
				<Check
					label="各聊天室共享学到的说法"
					value={value.share_learned}
					onChange={(share_learned) => patch({ share_learned })}
				/>
			</Panel>
			<SaveBar
				onSave={async () => {
					const chat = { ...value, blocked_words: lines.to(blocked), learn_exclude: lines.to(excluded) };
					// 其他标签页可能改过别的设置，保存前重新读取。
					await api("PUT", `${base}/settings`, { ...(await api<Settings>("GET", `${base}/settings`)), chat });
				}}
			/>
		</>
	);
}

const LEVELS = [
	{ value: "", label: "跟随说话习惯" },
	{ value: "0", label: "只在被叫到时回复" },
	{ value: "0.1", label: "偶尔插话" },
	{ value: "0.3", label: "经常插话" },
	{ value: "0.7", label: "很活跃" },
];

function RoomRow({ room, save }: { room: ChatRoom; save: (change: Partial<ChatRoom>) => Promise<void> }) {
	const paused = Date.parse(room.paused_until) > Date.now();
	const level = String(room.frequency ?? "");
	const levels = LEVELS.some((v) => v.value === level)
		? LEVELS
		: [...LEVELS, { value: level, label: `${Math.round(Number(level) * 100)}% 的消息会看一眼` }];
	return (
		<Row
			title={room.direct ? `私聊：${room.name || room.id}` : room.name || room.id}
			hint={`${room.direct ? "总会回复" : ""}${paused ? "已暂停发言" : ""}`}
			actions={
				<Button onClick={() => save({ paused_until: new Date(paused ? 0 : Date.now() + 24 * 3600_000).toISOString() })}>
					{paused ? "恢复发言" : "暂停一天"}
				</Button>
			}
		>
			<div className="mt-2 flex max-w-sm flex-col gap-3">
				{!room.direct && (
					<>
						<Choice
							label={`${room.name || room.id}的积极程度`}
							value={level}
							options={levels}
							onChange={(v) => save({ frequency: v === "" ? null : Number(v) })}
						/>
						<Check label="旁听" help="没有叫它时也看群里的消息。" value={room.listen} onChange={(listen) => save({ listen })} />
						<Check label="学习说法" value={room.learn} onChange={(learn) => save({ learn })} />
					</>
				)}
				<Check
					label="记住聊过的事"
					help="只用在这个聊天室里。"
					value={room.remember}
					onChange={(remember) => save({ remember })}
				/>
			</div>
		</Row>
	);
}

function MemorySection({ base }: { base: string }) {
	const [data, reload] = useLoad(() => api<{ memories: RoomMemory[] }>("GET", `${base}/memories`));
	const [room, setRoom] = useState("");
	const [editing, setEditing] = useState<RoomMemory | null>(null);
	if (!data || data.memories.length === 0) return null;
	const rooms = [...new Map(data.memories.map((v) => [v.room_id, v.room_name || v.room_id]))];
	// 选中的聊天室里最后一条删除后，回到第一个。
	const current = rooms.some(([id]) => id === room) ? room : (rooms[0]?.[0] ?? "");
	return (
		<Panel title="记住的事" hint="成员在聊天室里 @ 它并发送 /忘了我，可以删除关于自己的记忆并不再被记住。">
			{rooms.length > 1 && (
				<div className="max-w-sm">
					<Choice label="聊天室" value={current} onChange={setRoom} options={rooms.map(([value, label]) => ({ value, label }))} />
				</div>
			)}
			<Rows>
				{data.memories
					.filter((v) => v.room_id === current)
					.map((v) => (
						<Row
							key={v.id}
							title={v.person_name || "大家"}
							hint={new Date(v.updated_at).toLocaleDateString()}
							actions={
								<>
									<Button onClick={() => setEditing(v)}>编辑</Button>
									<Button
										kind="danger"
										icon={Trash2}
										label="删除"
										onClick={async () => {
											await api("DELETE", `${base}/memories/${v.id}`);
											await reload();
										}}
									/>
								</>
							}
						>
							<p className="wrap-anywhere">{v.content}</p>
						</Row>
					))}
			</Rows>
			{editing && (
				<Dialog
					title="编辑记忆"
					onClose={() => setEditing(null)}
					onSave={async () => {
						await api("PUT", `${base}/memories`, editing);
						await reload();
					}}
				>
					<Field label={`关于${editing.person_name || "大家"}`}>
						<Area rows={3} value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
		</Panel>
	);
}

const STATUS: Record<Learned["status"], string> = { pending: "待审核", approved: "使用中", rejected: "已拒绝" };

function LearnedSection({ base }: { base: string }) {
	const [data, reload] = useLoad(() => api<{ learned: Learned[] }>("GET", `${base}/learned`));
	const [status, setStatus] = useState<Learned["status"]>("pending");
	const [editing, setEditing] = useState<Learned | null>(null);
	if (!data || data.learned.length === 0) return null;
	const shown = data.learned.filter((v) => v.status === status);
	const save = async (v: Learned) => {
		await api("PUT", `${base}/learned`, v);
		await reload();
	};
	return (
		<Panel title="学到的说法">
			<TabBar
				label="学到的说法"
				value={status}
				onChange={setStatus}
				items={(Object.keys(STATUS) as Learned["status"][]).map((id) => [
					id,
					`${STATUS[id]} ${data.learned.filter((v) => v.status === id).length}`,
				])}
			/>
			{shown.length === 0 ? (
				<Empty>这里还没有内容。</Empty>
			) : (
				<Rows>
					{shown.map((v) => (
						<Row
							key={v.id}
							title={v.subject}
							hint={`${v.room_name || v.room_id}，${v.seen} 次`}
							actions={
								<>
									{v.status !== "approved" && <Button onClick={() => save({ ...v, status: "approved" })}>使用</Button>}
									{v.status !== "rejected" && <Button onClick={() => save({ ...v, status: "rejected" })}>拒绝</Button>}
									<Button onClick={() => setEditing(v)}>编辑</Button>
									<Button
										kind="danger"
										icon={Trash2}
										label="删除"
										onClick={async () => {
											await api("DELETE", `${base}/learned/${v.id}`);
											await reload();
										}}
									/>
								</>
							}
						>
							<p className="wrap-anywhere">{v.content}</p>
						</Row>
					))}
				</Rows>
			)}
			{editing && (
				<Dialog title="编辑说法" onClose={() => setEditing(null)} onSave={() => save(editing)}>
					<Field label={editing.kind === "term" ? "词语" : "情境"}>
						<Text value={editing.subject} onChange={(subject) => setEditing({ ...editing, subject })} />
					</Field>
					<Field label={editing.kind === "term" ? "含义" : "说法"}>
						<Text value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
		</Panel>
	);
}
