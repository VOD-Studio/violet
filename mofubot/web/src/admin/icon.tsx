import type { CSSProperties } from "react";
import { FACE } from "../shared/face.ts";
import { ICONS, type IconName } from "./icons.ts";
import { cn } from "./lib/utils.ts";

export type { IconName };

/** 贴纸图标，只作装饰，读屏时跳过 */
export const Icon = ({ name, size, className }: { name: IconName; size: number; className?: string }) => (
	<svg
		aria-hidden="true"
		className={cn("sticker-img block shrink-0 overflow-visible", className)}
		width={size}
		height={size}
		viewBox="-5 -5 74 74"
		strokeLinecap="round"
		strokeLinejoin="round"
		stroke="#43355f"
		strokeWidth={3}
		fill="none"
		dangerouslySetInnerHTML={{ __html: ICONS[name] }}
	/>
);

const DIES = ["#8fcdff", "#ffd968", "#8fe3c6", "#c9b5ff", "#ffbe92", "#ffa6c1"];
/** 由名字得到的序号，同一个名字在各处都是同一种颜色 */
const hash = (text: string) => [...text].reduce((sum, c) => (sum * 31 + (c.codePointAt(0) ?? 0)) >>> 0, 7);

/** 写着首字的小方块，用来区分没有图片的条目。round 时是圆的，用来表示人 */
export const Die = ({
	name,
	size = 44,
	round,
	className,
}: {
	name: string;
	size?: number;
	round?: boolean;
	className?: string;
}) => (
	<span
		aria-hidden="true"
		className={cn(
			"grid shrink-0 place-items-center font-cute text-plum",
			round ? "rounded-full" : "shadow-[0_0_0_3px_#fff,0_5px_9px_1px_var(--shade)]",
			className,
		)}
		style={{
			width: size,
			height: size,
			fontSize: size * 0.48,
			borderRadius: round ? undefined : size * 0.36,
			background: DIES[hash(name) % DIES.length],
		}}
	>
		{[...name.trim()][0]?.toUpperCase() ?? "?"}
	</span>
);

const FURS = ["#c9682f", "#3f7fb5", "#4b8a5f", "#8a66b8", "#c2567f", "#8a6b3f"];

/** 人设头像，没有图片时使用默认形象，毛色由名字决定 */
export function Face({ src, name, className }: { src?: string; name: string; className?: string }) {
	const style = cn("sticker-img size-12 shrink-0 rounded-full border-3 border-white bg-white object-cover", className);
	if (src) return <img className={style} src={src} alt="" />;
	return (
		<svg
			className={style}
			style={{ color: FURS[hash(name) % FURS.length] }}
			viewBox="0 0 64 64"
			aria-hidden="true"
			dangerouslySetInnerHTML={{ __html: FACE }}
		/>
	);
}

/** 粘在卡片上沿的胶带，父元素要有 relative */
export const Tape = ({ left = 34, width = 96, className }: { left?: number | string; width?: number; className?: string }) => (
	<span
		aria-hidden="true"
		className={cn("tape -top-3.25 -rotate-4", className)}
		style={{ left, width } satisfies CSSProperties}
	/>
);
