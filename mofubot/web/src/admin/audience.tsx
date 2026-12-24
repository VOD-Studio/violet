import { type ReactNode, Suspense, useState } from "react";
import { type Audience, type ChatRoom, type Site, siteName } from "./api.ts";
import { useData } from "./query.ts";
import { Area, Field, Hint, lines, Seg, Skeleton, useAhead } from "./ui.tsx";

const HINTS: Record<string, string> = {
	all: "没登录的访客也能用。",
	users: "登录之后才能用。",
	admins: "只有网站的管理员能用。",
};
const ROOM_HINTS = {
	on: "聊天室里分不清是谁，说话的人都能用到。",
	off: "只在聊天窗口里能用。",
	some: "一个都不选就是聊天室里不能用。",
};
type Rooms = keyof typeof ROOM_HINTS;

/** 聊天室里能不能用，没有单独设置时对所有人开放的才能用 */
export function roomsOf({ access, rooms }: Audience): Rooms {
	if (!rooms) return access === "all" ? "on" : "off";
	return rooms.includes("*") ? "on" : rooms.length > 0 ? "some" : "off";
}

/** 设置一项能力给谁用、在哪些聊天室和网站用 */
export function AudienceFields({
	value,
	sites,
	noRooms,
	onChange,
}: {
	value: Audience;
	sites: Site[];
	/** 只能在聊天窗口里用，不需要设置聊天室 */
	noRooms?: boolean;
	onChange: (change: Partial<Audience>) => void;
}) {
	// 选了“选几个”但还没有选时，与“不能用”的取值相同
	const [picking, setPicking] = useState(false);
	const rooms = picking ? "some" : roomsOf(value);
	const shown = value.sites.length > 0 ? sites.filter((s) => value.sites.includes(s.id)) : sites;
	return (
		<>
			<Group title="谁可以用">
				<Seg
					label="谁可以用"
					value={value.access}
					onChange={(access) => onChange({ access })}
					items={[
						["all", "所有人"],
						["users", "登录用户"],
						["admins", "管理员"],
					]}
				/>
				<Hint>{HINTS[value.access]}</Hint>
			</Group>
			{value.access === "admins" && (
				<Field label="还有这些人" help="每行一个用户 ID，在“回答过程”里能看到。">
					<Area rows={1} value={lines.from(value.people ?? [])} onChange={(v) => onChange({ people: v ? v.split("\n") : [] })} />
				</Field>
			)}
			{!noRooms && (
				<Group title="聊天室里">
					<Seg
						label="聊天室里"
						value={rooms}
						onChange={(v) => {
							setPicking(v === "some");
							onChange({ rooms: v === "on" ? ["*"] : v === "off" ? [] : (value.rooms ?? []).filter((id) => id !== "*") });
						}}
						items={[
							["on", "能用"],
							["off", "不能用"],
							["some", "选几个"],
						]}
					/>
					<Hint>{ROOM_HINTS[rooms]}</Hint>
					{rooms === "some" &&
						shown.map((s) => (
							<Suspense key={s.id} fallback={<Skeleton className="h-11 w-full rounded-2xl" />}>
								<RoomPicker
									site={s}
									named={shown.length > 1}
									value={value.rooms ?? []}
									onChange={(list) => {
										setPicking(true);
										onChange({ rooms: list });
									}}
								/>
							</Suspense>
						))}
				</Group>
			)}
			{sites.length > 1 && (
				<Group title="用在哪些网站">
					<Picks
						label="用在哪些网站"
						options={sites.map((s) => [s.id, siteName(s)])}
						value={value.sites}
						onChange={(list) => onChange({ sites: list })}
					/>
					<Hint>都不选表示全部。</Hint>
				</Group>
			)}
		</>
	);
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
	<div className="flex flex-col gap-1.5">
		<h3 className="font-cute text-lg/6.5">{title}</h3>
		{children}
	</div>
);

/** 从一个网站的聊天室里选几个 */
function RoomPicker({
	site,
	named,
	value,
	onChange,
}: {
	site: Site;
	named: boolean;
	value: string[];
	onChange: (value: string[]) => void;
}) {
	const { rooms } = useData<{ rooms: ChatRoom[] }>(`sites/${site.id}/rooms`);
	return (
		<>
			{named && <h4 className="font-cute text-mut">{siteName(site)}</h4>}
			{rooms.length > 0 ? (
				<Picks
					label={`${siteName(site)}的聊天室`}
					options={rooms.map((r) => [`${site.id}/${r.id}`, r.name || r.id])}
					value={value}
					onChange={onChange}
				/>
			) : (
				<Hint>还没有聊天室，它加入之后会出现在这里。</Hint>
			)}
		</>
	);
}

/** 可以选多项的一排按钮。onChange 返回 Promise 时，点的那个转圈到保存结束 */
export function Picks({
	label,
	options,
	value,
	onChange,
}: {
	label: string;
	options: [id: string, name: string][];
	value: string[];
	onChange: (value: string[]) => unknown;
}) {
	const [picked, busy, set] = useAhead(value, onChange);
	const [last, setLast] = useState("");
	return (
		// biome-ignore lint/a11y/useSemanticElements: 一组按钮，不需要 fieldset 的样式
		<div role="group" aria-label={label} aria-busy={busy} className="flex flex-wrap gap-2">
			{options.map(([id, name]) => {
				const on = picked.includes(id);
				return (
					<button
						key={id}
						type="button"
						aria-pressed={on}
						data-state={busy && id === last ? "busy" : ""}
						onClick={() => {
							if (busy) return;
							setLast(id);
							void set(on ? picked.filter((v) => v !== id) : [...picked, id]);
						}}
						className="acting grid h-11 max-w-full rounded-2xl bg-field px-4 font-cute transition-colors not-aria-pressed:hover:bg-lilac aria-pressed:bg-sun aria-pressed:text-plum"
					>
						<span className="label max-w-full truncate">{name}</span>
						<span className="spinner" aria-hidden="true" />
					</button>
				);
			})}
		</div>
	);
}
