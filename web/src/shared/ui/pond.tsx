import { clamp, round, type Streak, taper } from "@shared/lib/water-line";
import type { ReactNode } from "react";

/** 倒影切成几条。 */
const SLICES = 7;
/** 头像小于这个尺寸时水面收窄，不碰到旁边的字。 */
const SMALL = 50;

/** 不动的一条水面，中间厚两头尖。 */
function stillSurface(width: number) {
	return taper(
		Array.from({ length: 31 }, (_, index): Streak[number] => {
			const part = index / 30;
			return [
				part * width,
				4 + Math.sin(part * 9) * 0.5,
				0.95 * clamp(Math.sin(Math.PI * part)) ** 0.8,
			];
		}),
	);
}

export interface PondProps {
	/** 头像的边长，像素。 */
	size: number;
	/** 头像，倒影里会再画几遍，不要放有状态或能聚焦的内容。 */
	children: ReactNode;
}

/** 让头像站在水上：底下一条静水映着它。用在湖面配色的页面里，表示这是灵伴或 AI。 */
export function Pond({ size, children }: PondProps) {
	const slice = size / 18;
	const width = round(size * (size < SMALL ? 1.36 : 2.1));
	return (
		<span
			className="relative block shrink-0"
			style={{ width: size, height: size + SLICES * slice }}
		>
			{children}
			<span aria-hidden="true" inert>
				{Array.from({ length: SLICES }, (_, index) => (
					<span
						key={index}
						className="absolute left-0 w-full overflow-hidden"
						style={{
							top: size + index * slice,
							height: slice + 0.3,
							opacity: 0.72 * (1 - index / SLICES),
						}}
					>
						<span
							className="absolute top-0 left-0 block origin-top-left"
							style={{
								width: size,
								height: size,
								transform: `translate(${round((Math.sin(index * 1.3) * size) / 60)}px, ${round(size - index * slice)}px) scaleY(-1)`,
							}}
						>
							{children}
						</span>
					</span>
				))}
				<svg
					aria-hidden="true"
					viewBox={`0 0 ${width} 8`}
					className="absolute h-2 max-w-none"
					style={{ top: size - 4, left: (size - width) / 2, width }}
				>
					<path d={stillSurface(width)} className="fill-(--brook-surface)" />
				</svg>
			</span>
		</span>
	);
}
