/** 列表在等数据、没有内容和没加载出来时的样子。 */

import { cn } from "cn";
import type { ReactNode } from "react";

/** 占位的名字与第二行各占多宽，百分比。 */
const BONES = [
	[42, 78],
	[58, 64],
	[36, 84],
	[50, 70],
	[46, 58],
	[62, 74],
] as const;

/** 一排慢慢呼吸的水痕，每行错开一点。 */
export function ListBones({ count, small = false }: { count: number; small?: boolean }) {
	return (
		<div role="status" aria-label="正在加载">
			{Array.from({ length: count }, (_, index) => {
				const [title, detail] = BONES[index % BONES.length];
				return (
					<div
						key={index}
						aria-hidden="true"
						className={cn(
							"flex animate-pulse items-center gap-3 motion-reduce:animate-none",
							small ? "h-16 px-3" : "h-19 px-5",
						)}
						style={{ animationDelay: `${index * -170}ms` }}
					>
						<span
							className={cn(
								"shrink-0 rounded-full bg-selected",
								small ? "size-11.5" : "size-12.5",
							)}
						/>
						<span className="grid flex-1 gap-2.5">
							<span
								className="h-2.75 rounded-full bg-selected"
								style={{ width: `${title}%` }}
							/>
							<span
								className="h-2.75 rounded-full bg-selected/60"
								style={{ width: `${detail}%` }}
							/>
						</span>
					</div>
				);
			})}
		</div>
	);
}

export interface ListNoteProps {
	title: string;
	detail?: string;
	action?: ReactNode;
	/** 整个列表只有这一句时放低一些。 */
	alone?: boolean;
}

/** 列表里没有东西可看时的一句话，可以带一个按钮。 */
export function ListNote({ title, detail, action, alone = false }: ListNoteProps) {
	return (
		<div
			className={cn(
				"grid justify-items-center gap-1.5 px-6 text-center",
				alone ? "pt-[12vh] pb-8" : "py-8.5",
			)}
		>
			<b className={cn("font-semibold", alone && "text-[17px]")}>{title}</b>
			{detail && <span className="text-sm text-muted-foreground">{detail}</span>}
			{action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
		</div>
	);
}
