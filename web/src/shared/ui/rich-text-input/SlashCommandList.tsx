import { cn } from "cn";
import { useEffect, useRef } from "react";
import { type SlashCommandCandidate, slashCommandOptionId } from "./slash-command";

export interface SlashCommandListProps {
	/** listbox 的 DOM id，输入框的 `aria-controls` 指向它 */
	id: string;
	/** 已筛选的命令 */
	commands: readonly SlashCommandCandidate[];
	loading?: boolean;
	activeIndex: number;
	onActiveIndexChange: (index: number) => void;
	onSelect: (command: SlashCommandCandidate) => void;
	className?: string;
}

/** `/` 命令候选：名称、作用与提供方。外观沿用提及候选，焦点与键盘由输入框持有。 */
export function SlashCommandList({
	id,
	commands,
	loading = false,
	activeIndex,
	onActiveIndexChange,
	onSelect,
	className,
}: SlashCommandListProps) {
	const listRef = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: 候选变化后同一下标可能是另一行
	useEffect(() => {
		listRef.current
			?.querySelectorAll('[role="option"]')
			[activeIndex]?.scrollIntoView({ block: "nearest" });
	}, [activeIndex, commands]);

	return (
		<div className={cn("v-mention w-90 max-w-[calc(100vw-1rem)]", className)}>
			<div role="status" aria-live="polite" className="v-mention__announcement">
				{loading ? "正在读取命令" : `可用的命令 ${commands.length} 个`}
			</div>
			<div aria-hidden="true" className="v-mention__label">
				命令
			</div>
			<div
				ref={listRef}
				id={id}
				role="listbox"
				aria-label="可用的命令"
				aria-busy={loading || undefined}
				className="v-mention__list"
			>
				{commands.map((command, index) => (
					<button
						key={command.id}
						id={slashCommandOptionId(id, command.id)}
						type="button"
						role="option"
						aria-selected={index === activeIndex}
						tabIndex={-1}
						className="v-mention__option"
						// 按下时拦住失焦，否则浮层先关闭，点击落空
						onMouseDown={(event) => event.preventDefault()}
						// 只跟随真实移动，列表滚动时不会抢走键盘选中的项
						onMouseMove={() => onActiveIndexChange(index)}
						onClick={() => onSelect(command)}
					>
						<span className="flex min-w-0 flex-1 flex-col gap-0.5">
							<span className="truncate text-sm">
								<span className="font-medium">/{command.name}</span>
								{command.aliases?.map((alias) => (
									<span
										key={alias}
										className="ms-2 text-xs text-muted-foreground"
									>
										/{alias}
									</span>
								))}
							</span>
							{command.description && (
								<span className="line-clamp-2 text-xs text-muted-foreground">
									{command.description}
								</span>
							)}
						</span>
						{command.admin && <span className="v-mention__tag">管理员</span>}
						<span className="v-mention__tag max-w-2/5" title={command.source}>
							<span className="truncate leading-normal">{command.source}</span>
						</span>
					</button>
				))}
				{loading && commands.length === 0 && (
					<p className="v-mention__empty">正在读取命令…</p>
				)}
			</div>
		</div>
	);
}
