import { Button, Kbd } from "@violet/ui";
import { useEffect, useRef } from "react";

/**
 * 设置页底部的保存条：有改动时才出现，写明几项没保存，放弃回到已保存的值。
 * 有改动时 ⌘S / Ctrl+S 直接保存，不必滚动找按钮。
 */
export function SettingsSaveBar({
	count,
	pending,
	disabled,
	onSave,
	onDiscard,
}: {
	/** 改动项数；0 或 false 时不显示，true 表示有改动但不知道几项 */
	count: number | boolean;
	pending: boolean;
	/** 保存不可用（如版本冲突），条仍显示 */
	disabled?: boolean;
	onSave: () => void;
	onDiscard?: () => void;
}) {
	const dirty = count === true || (typeof count === "number" && count > 0);
	const saveRef = useRef(onSave);
	saveRef.current = onSave;

	useEffect(() => {
		if (!dirty || pending || disabled) return;
		const handleKey = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
				event.preventDefault();
				saveRef.current();
			}
		};
		window.addEventListener("keydown", handleKey);
		return () => window.removeEventListener("keydown", handleKey);
	}, [dirty, pending, disabled]);

	if (!dirty) return null;
	return (
		<div
			role="region"
			aria-label="未保存的改动"
			className="sticky bottom-0 z-10 mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-edge-hairline bg-card px-4 py-2.5 shadow-sm"
		>
			<span className="text-sm">
				{typeof count === "number" ? `有 ${count} 项改动还没保存` : "有改动还没保存"}
			</span>
			<span className="hidden text-xs text-muted-foreground sm:inline">
				<Kbd>⌘S</Kbd> 保存
			</span>
			<span className="flex-1" />
			{onDiscard ? (
				<Button
					type="button"
					size="sm"
					variant="ghost"
					onClick={onDiscard}
					disabled={pending}
				>
					放弃
				</Button>
			) : null}
			<Button type="button" size="sm" onClick={onSave} disabled={pending || disabled}>
				{pending ? "保存中…" : "保存"}
			</Button>
		</div>
	);
}

/** react-hook-form 的 dirtyFields 是嵌套对象，数出其中为 true 的叶子。 */
export function countDirtyFields(dirty: unknown): number {
	if (dirty === true) return 1;
	if (Array.isArray(dirty))
		return dirty.reduce<number>((n, item) => n + countDirtyFields(item), 0);
	if (dirty && typeof dirty === "object") {
		return Object.values(dirty).reduce<number>((n, item) => n + countDirtyFields(item), 0);
	}
	return 0;
}
