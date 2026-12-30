import { useLinkPreviews } from "@entities/link-preview/api/queries";
import { contentImageUrl } from "@shared/lib/image-url";
import { iconProps } from "@violet/ui";
import { cn } from "cn";
import { BookOpen, Disc3, type LucideIcon, MapPin, Package, Play, SquarePlay } from "lucide-react";
import type { BotPick } from "../../model/types";
import { agentTone } from "./AgentTile";

interface PickLook {
	icon: LucideIcon;
	/** 漂在水面上时的宽度，像素。 */
	width: number;
	tone: number;
	/** 打开它的按钮怎么写。 */
	action: string;
}

/** 每一种东西的样子。 */
export const PICK_LOOKS: Record<BotPick["kind"], PickLook> = {
	place: { icon: MapPin, width: 86, tone: 1, action: "怎么去" },
	song: { icon: Disc3, width: 92, tone: 2, action: "听一下" },
	video: { icon: SquarePlay, width: 128, tone: 0, action: "看" },
	page: { icon: BookOpen, width: 76, tone: 0, action: "读" },
	thing: { icon: Package, width: 90, tone: 3, action: "看看" },
};

const SHAPES: Record<BotPick["kind"], string> = {
	place: "aspect-square rounded-3xl",
	song: "aspect-square rounded-full",
	video: "h-19 rounded-[14px]",
	page: "h-11 rounded-[5px]",
	thing: "aspect-square rounded-3xl",
};

/** 陆地和水面的颜色与岸线，按名称取一种，同一个地方总是同一张。 */
const MAPS = [
	["fill-(--ag-map-grass)", "fill-(--ag-map-lake)", "M0 0h34q14 34-6 90H0z"],
	["fill-(--ag-map-sand)", "fill-(--ag-map-sea)", "M0 58q40-20 90 2v30H0z"],
	["fill-(--ag-map-field)", "fill-(--ag-map-wood)", "M90 0v90H40Q56 40 90 0z"],
	["fill-(--ag-map-town)", "fill-(--ag-map-brick)", "M0 0h90v30Q40 46 0 26z"],
];

/** 没有封面的地点：一小块示意地图，不代表真实位置。 */
function MapPicture({ name }: { name: string }) {
	const [land, water, shore] = MAPS[[...name].length % MAPS.length];
	return (
		<svg viewBox="0 0 90 90" aria-hidden="true" className="absolute inset-0 size-full">
			<rect width="90" height="90" className={land} />
			<path className={water} d={shore} />
			<path
				d="M-4 70Q30 52 52 66T94 40"
				strokeWidth="5"
				className="fill-none stroke-(--ag-on-image)"
			/>
			<path
				className="fill-(--ag-map-pin)"
				d="M50 22a13 13 0 0 1 13 13c0 9-13 21-13 21S37 44 37 35a13 13 0 0 1 13-13z"
			/>
			<circle cx="50" cy="35" r="5" className="fill-(--ag-on-image)" />
		</svg>
	);
}

/** 没有封面的歌：一张唱片。 */
function Record() {
	return (
		<svg viewBox="0 0 90 90" aria-hidden="true" className="absolute inset-0 size-full">
			<circle cx="45" cy="45" r="45" className="fill-(--ag-record)" />
			{[37, 31, 25].map((r) => (
				<circle
					key={r}
					cx="45"
					cy="45"
					r={r}
					className="fill-none stroke-(--ag-record-groove)"
				/>
			))}
			<circle cx="45" cy="45" r="19" className="fill-(--tone)" />
		</svg>
	);
}

/** 推荐的一样东西的图：有网址时用网页的封面，没有时画一个同类的图标。 */
export function PickThing({ pick }: { pick: BotPick }) {
	const { kind, url } = pick;
	const [preview] = useLinkPreviews(url ? [url] : []);
	const image = preview?.card?.image_url;
	const { icon: Icon, tone } = PICK_LOOKS[kind];
	const picture = (
		<span
			style={agentTone(tone)}
			className={cn(
				"relative grid w-full place-items-center overflow-hidden bg-[color-mix(in_oklab,var(--tone)_24%,var(--lake-bubble))] text-(--tone)",
				SHAPES[kind],
			)}
		>
			{image ? (
				<img
					src={contentImageUrl(image, { width: 320 })}
					alt=""
					draggable={false}
					className="absolute inset-0 size-full object-cover"
				/>
			) : kind === "place" ? (
				<MapPicture name={pick.title} />
			) : kind === "song" ? (
				<Record />
			) : (
				<Icon {...iconProps(20, "size-2/5!")} aria-hidden />
			)}
			{kind === "song" && (
				<span className="absolute size-5 rounded-full bg-(--lake-bubble)" />
			)}
			{kind === "video" && image && (
				<span className="absolute grid size-9 place-items-center rounded-full bg-(--ag-image-shade) text-(--ag-on-image)">
					<Play {...iconProps(18, "fill-current")} aria-hidden />
				</span>
			)}
		</span>
	);
	if (kind !== "page") return picture;
	return (
		<span className="block rounded-[10px] bg-card p-1.5 shadow-[0_1px_6px_var(--lake-shade)]">
			{picture}
			{["w-full", "w-full", "w-3/5"].map((width, index) => (
				<span
					key={`${index}-${width}`}
					className={cn("mt-1.75 block h-1 rounded-xs bg-selected", width)}
				/>
			))}
		</span>
	);
}
