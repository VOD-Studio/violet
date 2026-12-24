import { cn } from "cn";
import { FileText, Film, Image as ImageIcon, type LucideIcon } from "lucide-react";
import { DROP_AS_FILE, type FileDrag } from "../hooks/use-file-drop";

const PILE = [
	{ rest: "-rotate-6", open: "-translate-x-11 translate-y-1 -rotate-12" },
	{ rest: "rotate-6", open: "translate-x-11 translate-y-1 rotate-12" },
	{ rest: "rotate-0", open: "-translate-y-2 rotate-0" },
];

/** 三张叠着的小卡片，指针到了就散开。 */
function CardPile({ icons, open }: { icons: readonly LucideIcon[]; open: boolean }) {
	return (
		<span aria-hidden="true" className="relative h-20 w-14">
			{icons.map((Icon, index) => (
				<span
					key={index}
					className={cn(
						"absolute inset-0 grid place-items-center rounded-xl shadow-sm transition-[transform,background-color,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
						open
							? `${PILE[index].open} bg-primary text-primary-foreground`
							: `${PILE[index].rest} bg-card text-muted-foreground`,
					)}
				>
					{index === icons.length - 1 && <Icon className="size-6" />}
					{index < icons.length - 1 && (
						<Icon
							className={cn(
								"size-5 transition-opacity duration-200",
								!open && "opacity-0",
							)}
						/>
					)}
				</span>
			))}
		</span>
	);
}

function DropZone({
	active,
	asFile,
	icons,
	title,
	hint,
}: {
	active: boolean;
	asFile: boolean;
	icons: readonly LucideIcon[];
	title: string;
	hint: string;
}) {
	return (
		<div
			{...(asFile ? { [DROP_AS_FILE]: "" } : {})}
			className={cn(
				"flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl p-4 text-center transition-colors duration-200",
				active ? "bg-primary/14" : "bg-muted",
			)}
		>
			<CardPile icons={icons} open={active} />
			<span>
				<span
					className={cn(
						"block text-base font-semibold transition-colors",
						active ? "text-primary" : "text-foreground",
					)}
				>
					{title}
				</span>
				<span className="mt-1 block text-sm text-muted-foreground">{hint}</span>
			</span>
		</div>
	);
}

/** 拖着文件经过会话时盖住整个会话，松手位置决定怎么发。 */
export function FileDropOverlay({ drag }: { drag: FileDrag }) {
	return (
		<div
			data-testid="chat-drop-overlay"
			className="absolute inset-0 z-30 flex animate-in flex-col gap-3 bg-card p-3 duration-150 fade-in motion-reduce:animate-none md:p-4"
		>
			{drag.media ? (
				<>
					<DropZone
						active={!drag.asFile}
						asFile={false}
						icons={[Film, ImageIcon, ImageIcon]}
						title="发图片和视频"
						hint="在聊天里直接看，大图会缩小"
					/>
					<DropZone
						active={drag.asFile}
						asFile
						icons={[ImageIcon, Film, FileText]}
						title="发原文件"
						hint="不压缩，对方下载后查看"
					/>
				</>
			) : (
				<DropZone
					active
					asFile
					icons={[ImageIcon, Film, FileText]}
					title="松开放进输入框"
					hint="每个文件最大 50MB"
				/>
			)}
		</div>
	);
}
