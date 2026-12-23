import { useState } from "preact/hooks";
import { api, type ChatRoom, type ChatSettings, type Learned, type Settings } from "./api.ts";
import { Area, Button, Check, Dialog, Field, lines, NumberInput, report, Text, toast, useLoad } from "./ui.tsx";

function parsePeriod(line: string) {
	const [range = "", factor = "1"] = line.trim().split(/\s+/);
	const [from = "", to = ""] = range.split("-");
	return { from, to, factor: Number(factor) };
}

export function ChatTab({ base }: { base: string }) {
	const [settings] = useLoad(() => api<Settings>("GET", `${base}/settings`));
	const [data, reloadRooms] = useLoad(() => api<{ rooms: ChatRoom[] }>("GET", `${base}/rooms`));
	if (!settings || !data) return null;
	const saveRoom = (room: ChatRoom, change: Partial<ChatRoom>) =>
		api("PUT", `${base}/rooms`, { ...room, ...change }).then(reloadRooms, report);
	return (
		<>
			<ChatForm base={base} settings={settings} />
			{data.rooms.length === 0 ? (
				<p class="empty">还没有收到聊天室的消息。把助手的账号加进聊天室后，这里会出现它。</p>
			) : (
				<section>
					<h2>聊天室</h2>
					<table>
						<thead>
							<tr>
								<th>名称</th>
								<th>旁听</th>
								<th>学习说法</th>
								<th>积极程度</th>
								<th>状态</th>
							</tr>
						</thead>
						<tbody>
							{data.rooms.map((room) => (
								<RoomRow key={room.id} room={room} fallback={settings.chat.frequency} save={(change) => saveRoom(room, change)} />
							))}
						</tbody>
					</table>
				</section>
			)}
			<LearnedSection base={base} />
		</>
	);
}

function ChatForm({ base, settings }: { base: string; settings: Settings }) {
	const [value, setValue] = useState(settings.chat);
	const [periods, setPeriods] = useState(() => lines.from(value.periods.map((p) => `${p.from}-${p.to} ${p.factor}`)));
	const [excluded, setExcluded] = useState(() => lines.from(value.learn_exclude));
	const [blocked, setBlocked] = useState(() => lines.from(value.blocked_words));
	const patch = (v: Partial<ChatSettings>) => setValue({ ...value, ...v });
	return (
		<section class="fields">
			<Check label="在聊天室里发言" value={value.enabled} onChange={(enabled) => patch({ enabled })} />
			<div class="pair">
				<Field
					label="主动聊天的积极程度"
					help="0 到 1，是群里有新消息时看一眼的概率，看过之后由模型决定说不说话。0 表示从不主动说话。"
				>
					<NumberInput step={0.05} value={value.frequency} onChange={(frequency) => patch({ frequency })} />
				</Field>
				<Field label="出现错字的概率" help="0 到 1。">
					<NumberInput step={0.01} value={value.typo_chance} onChange={(typo_chance) => patch({ typo_chance })} />
				</Field>
			</div>
			<Check label="把较长的回复分成几条" value={value.split} onChange={(split) => patch({ split })} />
			<Check label="按字数模拟打字的停顿" value={value.typing} onChange={(typing) => patch({ typing })} />
			<Field label="时段" help="每行一段，例如 23:00-07:00 0。最后的数字与积极程度相乘，0 表示这段时间不插话。">
				<Area rows={3} value={periods} onChange={setPeriods} />
			</Field>
			<Field label="屏蔽词" help="每行一个。包含屏蔽词的消息不处理，包含屏蔽词的回复不发送。">
				<Area rows={3} value={blocked} onChange={setBlocked} />
			</Field>
			<div class="pair">
				<Field label="使用学到的说法" help="在下面的聊天室列表里选择从哪里学习。">
					<select value={value.learned} onChange={(e) => patch({ learned: e.currentTarget.value as ChatSettings["learned"] })}>
						<option value="approved">只用审核过的</option>
						<option value="all">除了拒绝的都用</option>
						<option value="off">不使用</option>
					</select>
				</Field>
				<Field label="不学习这些人" help="每行一个用户名称或 ID。">
					<Area rows={2} value={excluded} onChange={setExcluded} />
				</Field>
			</div>
			<Check label="各聊天室共享学到的说法" value={value.share_learned} onChange={(share_learned) => patch({ share_learned })} />
			<div class="row">
				<Button
					kind="primary"
					onClick={async () => {
						const chat = {
							...value,
							periods: lines.to(periods).map(parsePeriod),
							blocked_words: lines.to(blocked),
							learn_exclude: lines.to(excluded),
						};
						// 其他标签页可能改过别的设置，保存前重新读取。
						await api("PUT", `${base}/settings`, { ...(await api<Settings>("GET", `${base}/settings`)), chat });
						toast("已保存");
					}}
				>
					保存
				</Button>
			</div>
		</section>
	);
}

function RoomRow({
	room,
	fallback,
	save,
}: {
	room: ChatRoom;
	fallback: number;
	save: (change: Partial<ChatRoom>) => Promise<void>;
}) {
	const paused = Date.parse(room.paused_until) > Date.now();
	return (
		<tr>
			<th scope="row">{room.direct ? `私聊：${room.name || room.id}` : room.name || room.id}</th>
			<td>{room.direct ? "总会回复" : <Check label="旁听" value={room.listen} onChange={(listen) => save({ listen })} />}</td>
			<td>{!room.direct && <Check label="学习" value={room.learn} onChange={(learn) => save({ learn })} />}</td>
			<td>
				{!room.direct && (
					<input
						type="number"
						aria-label="积极程度"
						min={0}
						max={1}
						step={0.05}
						placeholder={String(fallback)}
						value={room.frequency ?? ""}
						onChange={(e) => save({ frequency: e.currentTarget.value === "" ? null : e.currentTarget.valueAsNumber })}
					/>
				)}
			</td>
			<td>
				<Button onClick={() => save({ paused_until: new Date(paused ? 0 : Date.now() + 24 * 3600_000).toISOString() })}>
					{paused ? "恢复发言" : "暂停一天"}
				</Button>
			</td>
		</tr>
	);
}

const STATUS: Record<Learned["status"], string> = { pending: "待审核", approved: "使用中", rejected: "已拒绝" };

function LearnedSection({ base }: { base: string }) {
	const [data, reload] = useLoad(() => api<{ learned: Learned[] }>("GET", `${base}/learned`));
	const [status, setStatus] = useState<Learned["status"]>("pending");
	const [editing, setEditing] = useState<Learned | null>(null);
	if (!data || data.learned.length === 0) return null;
	const shown = data.learned.filter((v) => v.status === status);
	const save = (v: Learned) => api("PUT", `${base}/learned`, v).then(reload, report);
	return (
		<section>
			<h2>学到的说法</h2>
			<nav class="tabs">
				{(Object.keys(STATUS) as Learned["status"][]).map((id) => (
					<button key={id} type="button" aria-current={status === id} onClick={() => setStatus(id)}>
						{STATUS[id]} {data.learned.filter((v) => v.status === id).length}
					</button>
				))}
			</nav>
			{shown.length === 0 ? (
				<p class="empty">这里还没有内容。</p>
			) : (
				<table>
					<thead>
						<tr>
							<th>情境或词语</th>
							<th>说法或含义</th>
							<th>来源</th>
							<th />
						</tr>
					</thead>
					<tbody>
						{shown.map((v) => (
							<tr key={v.id}>
								<th scope="row">{v.subject}</th>
								<td>{v.content}</td>
								<td>
									{v.room_name || v.room_id}，{v.seen} 次
								</td>
								<td>
									<div class="row">
										{v.status !== "approved" && <Button onClick={() => save({ ...v, status: "approved" })}>使用</Button>}
										{v.status !== "rejected" && <Button onClick={() => save({ ...v, status: "rejected" })}>拒绝</Button>}
										<Button onClick={() => setEditing(v)}>编辑</Button>
										<Button kind="danger" onClick={() => api("DELETE", `${base}/learned/${v.id}`).then(reload, report)}>
											删除
										</Button>
									</div>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
			{editing && (
				<Dialog title="编辑说法" onClose={() => setEditing(null)} onSave={() => save(editing).then(() => setEditing(null))}>
					<Field label={editing.kind === "term" ? "词语" : "情境"}>
						<Text value={editing.subject} onChange={(subject) => setEditing({ ...editing, subject })} />
					</Field>
					<Field label={editing.kind === "term" ? "含义" : "说法"}>
						<Text value={editing.content} onChange={(content) => setEditing({ ...editing, content })} />
					</Field>
				</Dialog>
			)}
		</section>
	);
}
