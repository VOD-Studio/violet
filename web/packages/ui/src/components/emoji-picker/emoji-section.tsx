"use client";

import { type CSSProperties, memo, type ReactNode, useEffect, useRef, useState } from "react";
import { keepFocus } from "./emoji-tabs";
import type { EmojiCell, EmojiGrid } from "./navigation";
import type { EmojiPickerItem, EmojiPickerSection } from "./types";

/** 面板里所有格子共用的选值规则和焦点登记。 */
export interface EmojiCellsContext {
	allowSelected: boolean;
	buttons: Map<string, HTMLButtonElement>;
	onFocus: (key: string) => void;
	onSelect: (item: EmojiPickerItem, element: HTMLElement) => void;
}

interface EmojiSectionProps {
	grid: EmojiGrid;
	/** 键盘停靠的格子，不在这一段时为 null。 */
	activeKey: string | null;
	/** 打开时就在第一屏里。 */
	eager: boolean;
	cells: EmojiCellsContext;
}

/** 一段表情。离可视区还远时只留出高度，滚近了才画，几千张表情也不会拖慢打开。 */
export const EmojiSection = memo(function EmojiSection({
	grid,
	activeKey,
	eager,
	cells,
}: EmojiSectionProps) {
	const { section } = grid;
	const ref = useRef<HTMLElement>(null);
	const [near, setNear] = useState(eager);
	const drawn = near || activeKey !== null;
	useEffect(() => {
		const element = ref.current;
		if (drawn || !element) return;
		if (typeof IntersectionObserver === "undefined") {
			setNear(true);
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) setNear(true);
			},
			{ root: element.closest(".v-emoji-picker__list"), rootMargin: "320px 0px" },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [drawn]);

	return (
		<section ref={ref} aria-label={section.label}>
			<h4 className="v-emoji-picker__label">
				{section.label}
				{section.note && <small>{section.note}</small>}
			</h4>
			{grid.rows > 0 && (
				<EmojiCells
					density={section.density}
					rows={grid.rows}
					items={drawn ? grid.cells : []}
					activeKey={activeKey}
					cells={cells}
					action={section.action}
				/>
			)}
			{section.items.length === 0 && section.emptyMessage != null && (
				<div className="v-emoji-picker__empty">{section.emptyMessage}</div>
			)}
			{section.footnote != null && (
				<div className="v-emoji-picker__empty">{section.footnote}</div>
			)}
		</section>
	);
});

interface EmojiCellsProps {
	density: EmojiPickerSection["density"];
	rows: number;
	items: readonly EmojiCell[];
	activeKey: string | null;
	cells: EmojiCellsContext;
	action?: ReactNode;
}

export function EmojiCells({ density, rows, items, activeKey, cells, action }: EmojiCellsProps) {
	return (
		<div
			className="v-emoji-picker__items"
			data-density={density}
			style={{ "--v-emoji-rows": rows } as CSSProperties}
		>
			{action != null && <div className="v-emoji-picker__action">{action}</div>}
			{items.map((cell) => (
				<EmojiButton
					key={cell.key}
					cell={cell}
					isActive={cell.key === activeKey}
					cells={cells}
				/>
			))}
		</div>
	);
}

interface EmojiButtonProps {
	cell: EmojiCell;
	isActive: boolean;
	cells: EmojiCellsContext;
}

const EmojiButton = memo(function EmojiButton({ cell, isActive, cells }: EmojiButtonProps) {
	const { item, key } = cell;
	const { buttons, allowSelected } = cells;
	const blocked = Boolean(item.disabledReason || (item.selected && !allowSelected));
	return (
		<button
			ref={(element) => {
				if (element) buttons.set(key, element);
				else buttons.delete(key);
			}}
			type="button"
			tabIndex={isActive ? 0 : -1}
			title={item.name}
			aria-label={item.selected ? `${item.name}，已回应` : item.name}
			aria-description={describe(item)}
			aria-disabled={blocked || undefined}
			data-selected={item.selected ? "" : undefined}
			className="v-emoji-picker__item"
			onMouseDown={keepFocus}
			onFocus={() => cells.onFocus(key)}
			onClick={(event) => {
				if (!blocked) cells.onSelect(item, event.currentTarget);
			}}
		>
			<span className="v-emoji-picker__content" aria-hidden="true">
				{item.content}
			</span>
		</button>
	);
});

function describe(item: EmojiPickerItem): string {
	return [item.placeholder, item.aliases?.join(" "), item.disabledReason]
		.filter(Boolean)
		.join(" · ");
}
