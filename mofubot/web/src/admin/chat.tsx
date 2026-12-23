import { useState } from "preact/hooks";
import { api, type ChatRoom, type ChatSettings, type Settings } from "./api.ts";
import { Area, Button, Check, Field, lines, NumberInput, report, toast, useLoad } from "./ui.tsx";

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
		</>
	);
}

function ChatForm({ base, settings }: { base: string; settings: Settings }) {
	const [value, setValue] = useState(settings.chat);
	const [periods, setPeriods] = useState(() => lines.from(value.periods.map((p) => `${p.from}-${p.to} ${p.factor}`)));
	const [blocked, setBlocked] = useState(() => lines.from(value.blocked_words));
	const patch = (v: Partial<ChatSettings>) => setValue({ ...value, ...v });
	return (
		<section class="fields">
			<Check label="在聊天室里发言" value={value.enabled} onChange={(enabled) => patch({ enabled })} />
			<div class="pair">
				<Field label="插话的积极程度" help="0 到 1，只影响开启旁听的聊天室。0 表示从不主动插话。">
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
			<div class="row">
				<Button
					kind="primary"
					onClick={async () => {
						const chat = { ...value, periods: lines.to(periods).map(parsePeriod), blocked_words: lines.to(blocked) };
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
