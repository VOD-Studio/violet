"use client";

import { motion } from "motion/react";
import { EmojiGroupIcon, keepFocus } from "./emoji-tabs";
import type { EmojiPickerGroup } from "./types";

interface EmojiOverviewProps {
	groups: readonly EmojiPickerGroup[];
	still: boolean;
	onPick: (id: string) => void;
}

/** 盖住列表的「全部分组」，一眼看到有哪些组、每组几张。 */
export function EmojiOverview({ groups, still, onPick }: EmojiOverviewProps) {
	const hidden = { opacity: 0, y: still ? 0 : -14 };
	return (
		<motion.div
			role="group"
			aria-label="全部分组"
			className="v-emoji-picker__overview"
			initial={hidden}
			animate={{ opacity: 1, y: 0 }}
			exit={hidden}
			transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
		>
			{groups.map((group) => {
				const count = group.sections.reduce((sum, { items }) => sum + items.length, 0);
				return (
					<button
						key={group.id}
						type="button"
						className="v-emoji-picker__group"
						onMouseDown={keepFocus}
						onClick={() => onPick(group.id)}
					>
						<EmojiGroupIcon group={group} />
						<b>{group.label}</b>
						<small>{group.note ? `${count}，${group.note}` : count}</small>
					</button>
				);
			})}
		</motion.div>
	);
}
