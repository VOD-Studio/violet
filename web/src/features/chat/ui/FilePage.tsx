import { type FileKind, getExtension, getFileKind } from "@shared/ui/file-preview/utils/mime-utils";
import { cn } from "cn";
import { useId } from "react";

/** 纸的颜色按类型分四种，和消息里名字用的颜色相同。 */
const TINT: Partial<Record<FileKind, string>> = {
	pdf: "var(--lake-name-2)",
	presentation: "var(--lake-name-2)",
	video: "var(--lake-name-2)",
	spreadsheet: "var(--lake-name-1)",
	image: "var(--lake-name-1)",
	archive: "var(--lake-name-3)",
	code: "var(--lake-name-3)",
};

const PAPER = "M8 1h18l15 15v27a8 8 0 0 1-8 8H8a7 7 0 0 1-7-7V8a7 7 0 0 1 7-7z";
const WATER = "M0 0q5.25-3 10.5 0t10.5 0 10.5 0 10.5 0V60H0z";

export interface FilePageProps {
	name: string;
	mimeType: string;
	/** 传到了几成，像往纸里灌水一样涨上去；省略时是灌满的。 */
	level?: number;
	/** 放在自己的深色气泡里，换成白纸。 */
	mine?: boolean;
	className?: string;
}

/** 一张折了角的纸，下半写着文件类型。 */
export function FilePage({ name, mimeType, level, mine = false, className }: FilePageProps) {
	const clip = useId();
	const type = getExtension(name).slice(0, 4).toUpperCase() || "?";
	const paper = mine
		? "var(--lake-mine-ink)"
		: (TINT[getFileKind(mimeType, name)] ?? "var(--lake-name-0)");
	const ink = mine ? "var(--lake-mine-to)" : "var(--lake-on-deep)";
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 42 52"
			className={cn("h-13 w-10.5 shrink-0", className)}
		>
			<clipPath id={clip}>
				<path d={PAPER} />
			</clipPath>
			<g clipPath={`url(#${clip})`}>
				<rect width="42" height="52" fill={paper} opacity={level === undefined ? 1 : 0.2} />
				{level !== undefined && (
					<path
						d={WATER}
						fill={paper}
						className="transition-transform duration-150 ease-linear motion-reduce:transition-none"
						style={{ transform: `translateY(${50 - 48 * level}px)` }}
					/>
				)}
			</g>
			<path d="M26 1v9a6 6 0 0 0 6 6h9z" fill={ink} opacity={mine ? 0.25 : 0.5} />
			<text
				x="21"
				y="38"
				textAnchor="middle"
				fontSize={type.length > 3 ? 10.5 : 12.5}
				fontWeight="700"
				fill={level !== undefined && level < 0.5 ? paper : ink}
			>
				{type}
			</text>
		</svg>
	);
}
