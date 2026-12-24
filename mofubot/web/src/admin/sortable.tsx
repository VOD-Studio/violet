import {
	closestCenter,
	DndContext,
	type DragEndEvent,
	KeyboardSensor,
	type Modifier,
	PointerSensor,
	type UniqueIdentifier,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	arrayMove,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ReactNode, useState } from "react";
import { cn } from "./lib/utils.ts";
import { report } from "./ui.tsx";

const upright: Modifier = ({ transform }) => ({ ...transform, x: 0 });

function Row({ id, name, alone, children }: { id: string; name: string; alone: boolean; children: ReactNode }) {
	const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
		id,
		disabled: alone,
	});
	return (
		<li
			ref={setNodeRef}
			style={{ transform: CSS.Translate.toString(transform), transition }}
			className={cn(
				"flex min-h-13 items-center gap-2 rounded-3xl bg-off py-2 pr-2 transition-shadow",
				alone ? "pl-4.5" : "pl-1.5",
				isDragging && "relative z-10 bg-off-deep shadow-[0_8px_18px_var(--shade)]",
			)}
		>
			{!alone && (
				<button
					type="button"
					{...attributes}
					{...listeners}
					ref={setActivatorNodeRef}
					data-dragging={isDragging || undefined}
					aria-label={`调整 ${name} 的顺序`}
					className="grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-2xl text-mut hover:text-ink active:cursor-grabbing"
				>
					<svg aria-hidden="true" width="12" height="20" viewBox="0 0 12 20" fill="currentColor">
						{[3, 10, 17].map((y) => [2.5, 9.5].map((x) => <circle key={`${x},${y}`} cx={x} cy={y} r="2" />))}
					</svg>
				</button>
			)}
			{children}
		</li>
	);
}

/** 拖动左边的把手调整先后，键盘上按空格拿起、用上下键移动。onSort 完成前先显示新的顺序，失败时恢复 */
export function Sortable<T>({
	label,
	items,
	idOf,
	nameOf,
	onSort,
	children,
}: {
	label: string;
	items: T[];
	idOf: (item: T) => string;
	nameOf: (item: T) => string;
	onSort: (items: T[]) => unknown;
	children: (item: T, index: number) => ReactNode;
}) {
	const [moved, setMoved] = useState<T[]>();
	const list = moved ?? items;
	const ids = list.map(idOf);
	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
	);
	const name = (id: UniqueIdentifier) => {
		const item = list[ids.indexOf(String(id))];
		return item === undefined ? "" : nameOf(item);
	};
	const place = (id: UniqueIdentifier) => ids.indexOf(String(id)) + 1;
	const drop = async ({ active, over }: DragEndEvent) => {
		if (!over || over.id === active.id) return;
		const next = arrayMove(list, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
		setMoved(next);
		try {
			await onSort(next);
		} catch (error) {
			report(error);
		} finally {
			setMoved(undefined);
		}
	};
	return (
		<DndContext
			sensors={sensors}
			collisionDetection={closestCenter}
			modifiers={[upright]}
			onDragEnd={drop}
			accessibility={{
				screenReaderInstructions: { draggable: "按空格拿起，用上下键移动，再按空格放下，按 Esc 取消。" },
				announcements: {
					onDragStart: ({ active }) => `拿起了 ${name(active.id)}`,
					onDragOver: ({ active, over }) => (over ? `${name(active.id)} 移到第 ${place(over.id)} 个` : undefined),
					onDragEnd: ({ active, over }) => (over ? `${name(active.id)} 放在第 ${place(over.id)} 个` : undefined),
					onDragCancel: ({ active }) => `${name(active.id)} 放回原处`,
				},
			}}
		>
			<SortableContext items={ids} strategy={verticalListSortingStrategy}>
				<ol aria-label={label} className="flex flex-col gap-2.5">
					{list.map((item, i) => (
						<Row key={idOf(item)} id={idOf(item)} name={nameOf(item)} alone={list.length < 2}>
							{children(item, i)}
						</Row>
					))}
				</ol>
			</SortableContext>
		</DndContext>
	);
}
