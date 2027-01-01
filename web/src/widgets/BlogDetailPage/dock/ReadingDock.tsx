import { WaterToc } from "@entities/post/ui/water-toc";
import { useCreateComment } from "@features/comments/api/mutations";
import type { SeriesDetail } from "@features/series/model/types";
import { SeriesTocSheet } from "@features/series/ui/SeriesToc";
import type { TocItem } from "@shared/hooks/use-toc";
import { HistoryBack } from "@shared/ui/history-back";
import { useHydrated } from "@tanstack/react-router";
import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerHeader,
	DrawerTitle,
	WaterButton,
} from "@violet/ui";
import { ArrowUp, BookOpen, ListTree, MessageSquare, SendHorizontal } from "lucide-react";
import { type FormEvent, type ReactNode, type RefObject, useRef, useState } from "react";
import { toast } from "sonner";
import styles from "./ReadingDock.module.css";
import { useDock } from "./use-dock";

export interface ReadingDockProps {
	postId: string;
	slug: string;
	isLoggedIn: boolean;
	/** 正文的标题，不到两条时不放目录。 */
	toc: readonly TocItem[];
	contentRef: RefObject<HTMLElement | null>;
	/** 文末的评论区；文章关了评论时是空的，输入框和评论入口都不出现。 */
	commentsRef: RefObject<HTMLElement | null>;
	commentsEnabled: boolean;
	/** 就地打开评论，不离开正在读的地方。 */
	onOpenComments: () => void;
	/** 所属系列，给出后多一个打开全书目录的按钮；目录可以晚一点到。 */
	series?: { title: string; detail?: SeriesDetail };
}

/** 贴在正文底下的一条：说点什么、看评论、翻目录、回到顶上。往下读时沉下去。 */
export function ReadingDock({
	postId,
	slug,
	isLoggedIn,
	toc,
	contentRef,
	commentsRef,
	commentsEnabled,
	onOpenComments,
	series,
}: ReadingDockProps) {
	const dockRef = useRef<HTMLDivElement>(null);
	// 服务端不知道读者是谁，首帧一律按游客画，两种输入框一样大
	const canWrite = useHydrated() && isLoggedIn;
	const [tocOpen, setTocOpen] = useState(false);
	useDock(dockRef, commentsRef);

	const toComments = () =>
		commentsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

	return (
		<div ref={dockRef} data-annotation-occluder className={styles.dock}>
			<div className={styles.bar}>
				<HistoryBack fallbackTo="/blog" className={styles.back}>
					<span className="sr-only">返回博客</span>
				</HistoryBack>
				{commentsEnabled && canWrite && (
					<QuickComment postId={postId} onSent={toComments} />
				)}
				{commentsEnabled && !canWrite && (
					<button type="button" onClick={toComments} className={styles.field}>
						说点什么
					</button>
				)}
				{commentsEnabled && (
					<DockButton label="查看或发表评论" onClick={onOpenComments}>
						<MessageSquare />
					</DockButton>
				)}
				{toc.length > 1 && (
					<Drawer open={tocOpen} onOpenChange={setTocOpen}>
						<DockButton
							label="打开目录"
							className="min-[1081px]:hidden"
							onClick={() => setTocOpen(true)}
						>
							<ListTree />
						</DockButton>
						<TocDrawer
							toc={toc}
							contentRef={contentRef}
							onNavigate={() => setTocOpen(false)}
						/>
					</Drawer>
				)}
				{series && (
					<SeriesTocSheet title={series.title} detail={series.detail} currentSlug={slug}>
						<WaterButton
							variant="ghost"
							iconOnly
							aria-label="打开全书目录"
							title="全书目录"
						>
							<BookOpen />
						</WaterButton>
					</SeriesTocSheet>
				)}
				<DockButton
					label="返回顶部"
					onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
				>
					<ArrowUp />
				</DockButton>
			</div>
		</div>
	);
}

interface DockButtonProps {
	label: string;
	onClick: () => void;
	className?: string;
	children: ReactNode;
}

function DockButton({ label, onClick, className, children }: DockButtonProps) {
	return (
		<WaterButton
			variant="ghost"
			iconOnly
			aria-label={label}
			title={label}
			className={className}
			onClick={onClick}
		>
			{children}
		</WaterButton>
	);
}

/** 登录后直接写一句发出去；要发图、回复别人时用文末的评论区。 */
function QuickComment({ postId, onSent }: { postId: string; onSent: () => void }) {
	const [body, setBody] = useState("");
	const create = useCreateComment(postId);
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const text = body.trim();
		if (!text || create.isPending) return;
		create.mutate(
			{ body: text },
			{
				onSuccess: ({ status }) => {
					setBody("");
					toast.success(status === "pending" ? "已提交，等待审核" : "已发出");
					onSent();
				},
				onError: (error) => toast.error(error.message || "没发出去，再试一次"),
			},
		);
	};
	return (
		<form onSubmit={submit} className="flex min-w-0 grow items-center">
			<input
				value={body}
				onChange={(event) => setBody(event.target.value)}
				aria-label="说点什么"
				placeholder="说点什么"
				autoComplete="off"
				enterKeyHint="send"
				className={styles.field}
			/>
			{body.trim() && (
				<WaterButton type="submit" iconOnly aria-label="发送" loading={create.isPending}>
					<SendHorizontal />
				</WaterButton>
			)}
		</form>
	);
}

interface TocDrawerProps {
	toc: readonly TocItem[];
	contentRef: RefObject<HTMLElement | null>;
	onNavigate: () => void;
}

/** 窄屏的目录，从底下漫上来，全部摊开。 */
function TocDrawer({ toc, contentRef, onNavigate }: TocDrawerProps) {
	const progressRef = useRef<HTMLSpanElement>(null);
	return (
		<DrawerContent aria-describedby={undefined} className={`site-lake ${styles.drawer}`}>
			<DrawerHeader className="items-baseline px-5.5">
				<DrawerTitle className="text-[1.3125rem]">目录</DrawerTitle>
				<span ref={progressRef} className="text-[0.9375rem] text-muted-foreground" />
			</DrawerHeader>
			<DrawerBody className="scrollbar-none px-5.5">
				<WaterToc
					expanded
					items={toc}
					contentRef={contentRef}
					onNavigate={onNavigate}
					onProgress={(percent) => {
						if (progressRef.current) {
							progressRef.current.textContent = `读到 ${percent}%`;
						}
					}}
				/>
			</DrawerBody>
		</DrawerContent>
	);
}
