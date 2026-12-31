import { type SpringOptions, springSet, springStop, springTo } from "@shared/lib/spring";
import { dropPath, linkPath } from "@shared/lib/water/water-path";
import { useLayoutEffect, useRef, useState } from "react";
import type { ChatUser } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";

const RADIUS = 27;
/** 相邻两滴的圆心最多隔这么远，人多时收紧。 */
const GAP = 52;
const HEIGHT = 84;

interface Droplet {
	size: number;
	x: number;
	leaving: boolean;
	paint: () => void;
}

/** 选中的人排成一串水滴，挨着的连在一起；点一下去掉。 */
export function PickedDrops({
	users,
	onRemove,
}: {
	users: readonly ChatUser[];
	onRemove: (user: ChatUser) => void;
}) {
	const hostRef = useRef<HTMLDivElement>(null);
	const pathRef = useRef<SVGPathElement>(null);
	const drops = useRef(new Map<string, Droplet>());
	const box = useRef({
		height: 0,
		paint() {
			if (hostRef.current)
				hostRef.current.style.height = `${Math.max(0, box.current.height).toFixed(1)}px`;
		},
	});
	// 刚去掉的人留到缩没了才拿走
	const [shown, setShown] = useState<readonly ChatUser[]>(users);
	const kept = shown.filter((user) => !users.some(({ id }) => id === user.id));
	const visible = [...users, ...kept];

	useLayoutEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const buttons = new Map(
			[...host.querySelectorAll<HTMLElement>("[data-picked]")].map((element) => [
				element.dataset.picked,
				element,
			]),
		);
		const draw = () => {
			const list = [...drops.current].sort((a, b) => a[1].x - b[1].x);
			let path = "";
			list.forEach(([id, drop], index) => {
				const size = Math.max(0, drop.size);
				const spot = { x: RADIUS + 2 + drop.x, y: 30, radius: RADIUS * size };
				path += dropPath(spot);
				const next = list[index + 1]?.[1];
				if (next)
					path += linkPath(
						spot,
						{
							x: RADIUS + 2 + next.x,
							y: 30,
							radius: RADIUS * Math.max(0, next.size),
						},
						1.9,
					);
				const button = buttons.get(id);
				if (button)
					button.style.transform = `translate(${(drop.x + 7).toFixed(1)}px, 8px) scale(${size.toFixed(3)})`;
			});
			pathRef.current?.setAttribute("d", path);
		};
		const gap = Math.min(GAP, (host.clientWidth - 60) / Math.max(1, users.length - 1));
		users.forEach((user, index) => {
			let drop = drops.current.get(user.id);
			if (!drop) {
				drop = { size: 0, x: index * gap, leaving: false, paint: draw };
				drops.current.set(user.id, drop);
			}
			drop.leaving = false;
			springTo(drop, "size", 1, GROW);
			springTo(drop, "x", index * gap, SLIDE);
		});
		for (const [id, drop] of drops.current) {
			if (drop.leaving || users.some((user) => user.id === id)) continue;
			drop.leaving = true;
			springTo(drop, "size", 0, {
				...SHRINK,
				onDone: () => {
					if (!drop.leaving) return;
					springStop(drop);
					drops.current.delete(id);
					draw();
					setShown((list) => list.filter((user) => user.id !== id));
				},
			});
		}
		draw();
		springTo(box.current, "height", users.length ? HEIGHT : 0, ROOM);
		setShown((list) => [
			...users,
			...list.filter((user) => !users.some(({ id }) => id === user.id)),
		]);
	}, [users]);

	useLayoutEffect(() => {
		const list = drops.current;
		const height = box.current;
		springSet(height, "height", height.height);
		return () => {
			springStop(height);
			for (const drop of list.values()) springStop(drop);
		};
	}, []);

	return (
		<div
			ref={hostRef}
			className="relative mx-4.5 h-0 shrink-0 data-empty:invisible"
			data-empty={visible.length === 0 ? "" : undefined}
		>
			<svg
				aria-hidden="true"
				className="absolute top-0 left-0 h-15 w-full overflow-visible text-selected"
			>
				<path ref={pathRef} fill="currentColor" />
			</svg>
			{visible.map((user) => (
				<button
					key={user.id}
					type="button"
					data-picked={user.id}
					aria-label={`去掉 ${user.display_name}`}
					className="group absolute top-0 left-0 w-11 origin-[50%_22px] text-center"
					style={{ transform: "scale(0)" }}
					onClick={() => onRemove(user)}
				>
					<ChatAvatar
						user={user}
						linked={false}
						className="size-11 group-focus-visible:outline-2 group-focus-visible:outline-ring"
					/>
					<span className="mt-2 block truncate text-xs text-muted-foreground">
						{user.display_name}
					</span>
				</button>
			))}
		</div>
	);
}

const GROW: SpringOptions = { stiffness: 340, damping: 20 };
const SHRINK: SpringOptions = { stiffness: 420, damping: 34 };
const SLIDE: SpringOptions = { stiffness: 260, damping: 25 };
const ROOM: SpringOptions = { stiffness: 300, damping: 30 };
