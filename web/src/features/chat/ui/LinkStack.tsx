import { cn } from "cn";
import { animate, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ChatLink } from "../lib/chat-links";
import { LinkDeck } from "./LinkDeck";
import { LINK_SURFACE, LINK_WIDTH, LinkRow } from "./LinkRow";

/** 铺开时先显示这么多，其余再点一次。 */
const FIRST_ROWS = 6;
const ROW_HEIGHT = 60;

const ACTION_CLASS =
	"rounded-md py-1.75 text-[13px] font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current";

/** 三个以上的链接：叠成一摞翻看，或铺开成列表。 */
export function LinkStack({ links }: { links: readonly ChatLink[] }) {
	const reduced = useReducedMotion();
	const [top, setTop] = useState(0);
	const [open, setOpen] = useState(false);
	const [all, setAll] = useState(false);
	const bodyRef = useRef<HTMLDivElement>(null);
	const heightRef = useRef<number>(undefined);
	const rows = all ? links : links.slice(0, FIRST_ROWS);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 铺开、收起和显示其余时高度才变
	useLayoutEffect(() => {
		const body = bodyRef.current;
		if (!body) return;
		const from = heightRef.current;
		const to = body.offsetHeight;
		heightRef.current = to;
		if (reduced || from === undefined || from === to) return;
		body.style.height = `${from}px`;
		const animation = animate(from, to, {
			type: "spring",
			stiffness: 340,
			damping: 34,
			onUpdate: (height) => {
				body.style.height = `${height}px`;
			},
			onComplete: () => {
				body.style.height = "";
			},
		});
		return () => {
			animation.stop();
			body.style.height = "";
		};
	}, [open, all]);

	return (
		<div className={LINK_WIDTH}>
			<div ref={bodyRef} className="overflow-hidden rounded-[14px]">
				{open ? (
					<ul className={cn(LINK_SURFACE, "relative")}>
						{rows.map((link, index) => (
							<motion.li
								key={link.key}
								initial={reduced ? false : { y: -index * ROW_HEIGHT, opacity: 0 }}
								animate={{ y: 0, opacity: 1 }}
								transition={{
									type: "spring",
									stiffness: 300,
									damping: 28,
									delay: Math.min(index, FIRST_ROWS) * 0.018,
								}}
							>
								<LinkRow link={link} />
							</motion.li>
						))}
					</ul>
				) : (
					<LinkDeck links={links} top={top} onTopChange={setTop} />
				)}
			</div>
			<div className="flex items-center gap-3.5 px-2">
				{open && rows.length < links.length && (
					<button type="button" className={ACTION_CLASS} onClick={() => setAll(true)}>
						还有 {links.length - rows.length} 个
					</button>
				)}
				<button
					type="button"
					aria-expanded={open}
					className={ACTION_CLASS}
					onClick={() => {
						setOpen(!open);
						setAll(false);
						setTop(0);
					}}
				>
					{open ? "收成一摞" : `铺开 ${links.length} 个`}
				</button>
				{!open && (
					<span
						aria-live="polite"
						className="ms-auto text-[13px] tabular-nums opacity-75"
					>
						{top + 1} / {links.length}
					</span>
				)}
			</div>
		</div>
	);
}
