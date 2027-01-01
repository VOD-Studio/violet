import type { SeriesDetail } from "@features/series/model/types";
import { Link } from "@tanstack/react-router";
import {
	Sheet,
	SheetBody,
	SheetContent,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
	Skeleton,
} from "@violet/ui";
import { type ReactNode, useState } from "react";

function ChapterList({
	detail,
	currentSlug,
	onNavigate,
}: {
	detail: SeriesDetail;
	/** 当前章 slug（高亮定位） */
	currentSlug?: string;
	onNavigate?: () => void;
}) {
	const renderItem = (slug: string, chapterNo: number, title: string) => (
		<Link
			key={slug}
			to="/blog/$slug"
			params={{ slug }}
			onClick={onNavigate}
			aria-current={slug === currentSlug ? "page" : undefined}
			className="flex items-baseline gap-2.5 rounded-xl px-3 py-2 text-[0.9375rem] leading-normal text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-primary"
		>
			<span className="w-5 shrink-0 tabular-nums">{chapterNo}</span>
			<span className="min-w-0 flex-1 truncate">{title}</span>
		</Link>
	);
	return (
		<nav aria-label="全书目录" className="space-y-1.5">
			{detail.root_chapters.map((c) => renderItem(c.slug, c.chapter_no, c.title))}
			{detail.sections.map((sec) => (
				<div key={sec.section.id} className="space-y-1">
					{sec.chapters.length > 0 && (
						<p className="px-3 pt-3 font-semibold text-primary text-sm">
							{sec.section.title}
						</p>
					)}
					{sec.chapters.map((c) => renderItem(c.slug, c.chapter_no, c.title))}
				</div>
			))}
		</nav>
	);
}

export interface SeriesTocSheetProps {
	title: string;
	/** 还没取到时面板里先放占位。 */
	detail?: SeriesDetail;
	currentSlug: string;
	/** 打开面板的按钮，只放一个元素。 */
	children: ReactNode;
}

/** 从右侧打开的全书目录，与章内目录分列两个入口。 */
export function SeriesTocSheet({ title, detail, currentSlug, children }: SeriesTocSheetProps) {
	const [open, setOpen] = useState(false);
	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetTrigger asChild>{children}</SheetTrigger>
			<SheetContent size="sm" aria-describedby={undefined} className="site-lake">
				<SheetHeader>
					<SheetTitle>《{title}》目录</SheetTitle>
				</SheetHeader>
				<SheetBody className="scrollbar-none">
					{detail ? (
						<ChapterList
							detail={detail}
							currentSlug={currentSlug}
							onNavigate={() => setOpen(false)}
						/>
					) : (
						<div className="space-y-2" aria-busy="true">
							<Skeleton className="h-10" />
							<Skeleton className="h-10" />
							<Skeleton className="h-10" />
						</div>
					)}
				</SheetBody>
			</SheetContent>
		</Sheet>
	);
}
