import { iconProps, WaterButton } from "@violet/ui";
import { cn } from "cn";
import { ArrowRightLeft, Check, Columns2 } from "lucide-react";
import { useState } from "react";
import { useCollectBotPick } from "../../api/message-tools";
import { useMessageActions } from "../../hooks/use-message-actions";
import { usePickSea } from "../../hooks/use-pick-sea";
import type { BotPick, BotPicks, ChatMessage } from "../../model/types";
import { PICK_LOOKS, PickThing } from "./PickThing";

/** 连同它在这次推荐里的序号，收走别的以后序号不变。 */
interface NumberedPick {
	pick: BotPick;
	index: number;
}

/** 几样东西的各项放在一张表里比。 */
function CompareTable({ labels, items }: { labels: string[]; items: NumberedPick[] }) {
	return (
		// biome-ignore lint/a11y/noNoninteractiveTabindex: 比较表可能比气泡宽，键盘要能横着滚
		<section aria-label="放在一起比" tabIndex={0} className="mt-2.5 overflow-x-auto">
			<table className="w-full border-collapse text-sm leading-[1.35]">
				<thead>
					<tr>
						<td />
						{items.map(({ pick, index }) => (
							<th
								key={index}
								scope="col"
								className="min-w-21 py-1.75 pe-2 text-start align-top font-semibold"
							>
								<span className="mb-1.5 block w-13">
									<PickThing pick={pick} />
								</span>
								{pick.title}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{labels.map((label, row) => (
						<tr
							key={`${row}-${label}`}
							className="odd:bg-(--chat-quote,var(--secondary))"
						>
							<th
								scope="row"
								className="py-1.75 ps-2 pe-3.5 text-start text-[13px] font-normal whitespace-nowrap text-muted-foreground"
							>
								{label}
							</th>
							{items.map(({ pick, index }) => (
								<td key={index} className="py-1.75 pe-2 align-top font-medium">
									{pick.values?.[row] || "不清楚"}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

interface PickSeaProps {
	items: NumberedPick[];
	/** 第一次出现时一样一样浮上来。 */
	rise: boolean;
	collected: ReadonlySet<number>;
	/** 省略时不能收下。 */
	onCollect?: (index: number) => void;
	collecting: boolean;
	onReject: (index: number) => void;
	/** 省略时不能换一批。 */
	onSwap?: () => void;
	/** 省略时不能放在一起比。 */
	onCompare?: () => void;
}

/** 东西漂在水面上，一次看一样，下面写为什么挑它。 */
function PickSea({
	items,
	rise,
	collected,
	onCollect,
	collecting,
	onReject,
	onSwap,
	onCompare,
}: PickSeaProps) {
	const ids = items.map(({ index }) => String(index));
	const sea = usePickSea({ ids, rise });
	const [leaving, setLeaving] = useState(false);
	const { pick, index } = items[sea.index];
	const reject = async () => {
		setLeaving(true);
		await sea.sink(String(index));
		onReject(index);
		setLeaving(false);
	};
	const swap = async () => {
		setLeaving(true);
		await Promise.all(ids.map((id, position) => sea.sink(id, position * 50)));
		onSwap?.();
	};
	return (
		<>
			<div
				ref={sea.seaRef}
				role="group"
				aria-label="推荐的东西"
				className="relative -mx-3.5 mt-2.5 h-33 cursor-grab touch-pan-y overflow-hidden select-none contain-layout contain-paint active:cursor-grabbing"
				onKeyDown={(event) => {
					const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
					if (!move) return;
					event.preventDefault();
					const next = Math.min(items.length - 1, Math.max(0, sea.index + move));
					sea.show(next);
					event.currentTarget
						.querySelector<HTMLElement>(`[data-pick="${ids[next]}"]`)
						?.focus({ preventScroll: true });
				}}
				{...sea.pointer}
			>
				{items.map((item, position) => (
					<button
						key={item.index}
						type="button"
						data-pick={item.index}
						aria-label={item.pick.title}
						aria-current={position === sea.index || undefined}
						tabIndex={position === sea.index ? 0 : -1}
						style={{ width: PICK_LOOKS[item.pick.kind].width }}
						onClick={() => sea.choose(position)}
						className="absolute bottom-4 left-0 origin-bottom rounded-2xl will-change-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						<PickThing pick={item.pick} />
						{collected.has(item.index) && (
							<span className="absolute -top-1.5 -right-1.5 grid size-7 animate-in place-items-center rounded-full bg-primary text-primary-foreground zoom-in-50">
								<Check {...iconProps(16)} aria-hidden />
							</span>
						)}
					</button>
				))}
				<svg
					viewBox="0 0 400 40"
					preserveAspectRatio="none"
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 z-20 block h-8 w-full"
				>
					<path
						className="fill-selected opacity-93"
						d="M0 9Q25 3 50 9T100 9T150 9T200 9T250 9T300 9T350 9T400 9V40H0Z"
					/>
				</svg>
			</div>
			{/* 每一样的说明叠在同一格里，高度按最长的那条留好，换的时候气泡不动 */}
			<div
				ref={sea.textRef}
				className={cn("grid pt-2.5 transition-opacity", leaving && "opacity-0!")}
			>
				{items.map((item, position) => (
					<div
						key={item.index}
						inert={position !== sea.index}
						className="[grid-area:1/1]"
					>
						<p className="text-[17px] font-bold">{item.pick.title}</p>
						{item.pick.note && (
							<p className="text-[13px] text-muted-foreground">{item.pick.note}</p>
						)}
						{item.pick.reason && <p className="mt-1.25">{item.pick.reason}</p>}
					</div>
				))}
			</div>
			<div className="mt-3 flex flex-wrap items-center gap-1 sm:gap-2">
				{pick.url && (
					<WaterButton asChild className="px-2.5 sm:px-4.25">
						<a href={pick.url} target="_blank" rel="noopener noreferrer">
							{PICK_LOOKS[pick.kind].action}
						</a>
					</WaterButton>
				)}
				{onCollect && (
					<WaterButton
						variant="soft"
						className="px-2.5 sm:px-4.25"
						disabled={collected.has(index)}
						loading={collecting}
						onClick={() => onCollect(index)}
					>
						{collected.has(index) ? "收下了" : "收下"}
					</WaterButton>
				)}
				<WaterButton
					variant="soft"
					className="px-2.5 sm:px-4.25"
					disabled={leaving}
					onClick={() => void reject()}
				>
					不合适
				</WaterButton>
				<span className="ms-auto flex gap-1 sm:gap-2">
					{onCompare && (
						<WaterButton
							iconOnly
							variant="ghost"
							className="bg-(--chat-quote,var(--secondary)) max-sm:size-10"
							aria-label="放在一起比"
							onClick={onCompare}
						>
							<Columns2 {...iconProps(20)} aria-hidden />
						</WaterButton>
					)}
					{onSwap && (
						<WaterButton
							iconOnly
							variant="ghost"
							className="bg-(--chat-quote,var(--secondary)) max-sm:size-10"
							aria-label="换一批"
							disabled={leaving}
							onClick={() => void swap()}
						>
							<ArrowRightLeft {...iconProps(20)} aria-hidden />
						</WaterButton>
					)}
				</span>
			</div>
		</>
	);
}

export interface AgentPicksProps {
	message: ChatMessage;
	picks: BotPicks;
	/** 刚收到的，东西一样一样浮上来。 */
	rise: boolean;
	/** 回它一句话，省略时不能换一批。 */
	onAnswer?: (text: string) => void;
}

/** 灵伴推荐的几样东西：收下、说不合适、放在一起比，或者换一批。 */
export function AgentPicks({ message, picks, rise, onAnswer }: AgentPicksProps) {
	const [rejected, setRejected] = useState<readonly number[]>([]);
	const [collected, setCollected] = useState<ReadonlySet<number>>(new Set());
	const [comparing, setComparing] = useState(false);
	const [swapped, setSwapped] = useState(false);
	const collect = useCollectBotPick(message);
	const canCollect = useMessageActions() !== null;
	const items = picks.items
		.map((pick, index) => ({ pick, index }))
		.filter(({ index }) => !rejected.includes(index));
	const labels = picks.compare ?? [];
	const swap = onAnswer && {
		onSwap: () => {
			setSwapped(true);
			// 说过不合适的一起告诉它
			const names = rejected.map((index) => `「${picks.items[index].title}」`).join("");
			onAnswer(names ? `换一批，不要${names}这样的` : "换一批");
		},
	};
	if (swapped) {
		return <p className="mt-2 text-sm text-muted-foreground">让它换一批了</p>;
	}
	if (items.length === 0) {
		return (
			<div className="mt-3">
				<p className="text-sm text-muted-foreground">
					都不合适的话，跟我说说想要什么样的。
				</p>
				{swap && (
					<WaterButton variant="soft" className="mt-2.5" onClick={swap.onSwap}>
						再挑一批
					</WaterButton>
				)}
			</div>
		);
	}
	if (comparing) {
		return (
			<>
				<CompareTable labels={labels} items={items} />
				<WaterButton variant="soft" className="mt-2.5" onClick={() => setComparing(false)}>
					一样一样看
				</WaterButton>
			</>
		);
	}
	return (
		<PickSea
			items={items}
			rise={rise}
			collected={collected}
			collecting={collect.isPending}
			onCollect={
				canCollect
					? (index) =>
							collect.mutate(index, {
								onSuccess: () => setCollected((list) => new Set(list).add(index)),
							})
					: undefined
			}
			onReject={(index) => setRejected((list) => [...list, index])}
			onCompare={labels.length > 0 && items.length > 1 ? () => setComparing(true) : undefined}
			{...swap}
		/>
	);
}
