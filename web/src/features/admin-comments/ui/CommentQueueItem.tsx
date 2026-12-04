import { AIBadge } from "@entities/comment/ui/AIBadge";
import type { AdminComment, CommentStatus } from "@features/admin-comments/model/types";
import { formatRelativeTime } from "@shared/lib/date";
import { Badge, type BadgeProps, Checkbox } from "@violet/ui";
import { cn } from "cn";
import { ShieldAlert } from "lucide-react";
import type { HTMLAttributes } from "react";
import { AdminCommentAvatar, AdminCommentName } from "./CommentAuthor";

const STATUS_BADGE: Record<
	CommentStatus,
	{ label: string; tone: NonNullable<BadgeProps["tone"]> }
> = {
	pending: { label: "待审", tone: "warning" },
	approved: { label: "已通过", tone: "ok" },
	spam: { label: "垃圾", tone: "danger" },
	deleted: { label: "已删", tone: "off" },
};

/** 队列项组件属性（透传根容器属性以兼容 ListHighlightItem Slot 注入）。 */
export interface CommentQueueItemProps extends Omit<HTMLAttributes<HTMLDivElement>, "onSelect"> {
	comment: AdminComment;
	/** 是否为右侧当前展开审阅项。 */
	selected: boolean;
	/** 批量多选状态。 */
	checked: boolean;
	/** 在「全部」页签展示真实审核状态徽标。 */
	showStatusBadge: boolean;
	/** 是否展示多选框（需 comment:approve 权限）。 */
	canSelect: boolean;
	onSelect: () => void;
	onToggleCheck: (checked: boolean) => void;
}

/** 左侧审核队列中的单条评论卡片，仅展示后端真实字段。 */
export function CommentQueueItem({
	comment,
	selected,
	checked,
	showStatusBadge,
	canSelect,
	onSelect,
	onToggleCheck,
	className,
	...props
}: CommentQueueItemProps) {
	const kindLabel = comment.anchor ? "批注" : comment.parent_id ? "回复" : "评论";
	const hitCount = comment.moderation_hits?.length ?? 0;

	return (
		<div
			{...props}
			data-selected={selected ? "true" : undefined}
			className={cn("group relative flex items-start gap-2.5 rounded-xl p-3", className)}
		>
			{canSelect && (
				<div className="pt-1">
					<Checkbox
						checked={checked}
						aria-label={`选择 ${comment.author_name} 的评论`}
						onCheckedChange={(v) => onToggleCheck(v === true)}
					/>
				</div>
			)}

			<button
				type="button"
				onClick={onSelect}
				aria-current={selected ? "true" : undefined}
				className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
			>
				<AdminCommentAvatar row={comment} className="size-9 shrink-0 text-xs" />

				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						<AdminCommentName
							row={comment}
							className="max-w-36 truncate text-sm font-medium text-foreground"
						/>
						<AIBadge show={!!comment.is_ai} name={comment.author_name} />
						<span
							className={cn(
								"shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-none font-medium",
								comment.anchor
									? "bg-primary/12 text-primary"
									: "bg-muted text-muted-foreground",
							)}
						>
							{kindLabel}
						</span>
						{hitCount > 0 && (
							<span
								className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-destructive/10 px-1.5 py-0.5 text-[11px] leading-none font-medium text-destructive"
								title={`命中 ${hitCount} 条风控规则`}
							>
								<ShieldAlert className="size-3" aria-hidden="true" />
								<span>风控</span>
							</span>
						)}
						<span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
							{formatRelativeTime(comment.created_at)}
						</span>
					</div>

					<p className="mt-1 line-clamp-2 text-sm leading-relaxed text-foreground/90">
						{comment.body}
					</p>

					<div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
						<span className="min-w-0 truncate">《{comment.post_title}》</span>
						{showStatusBadge && (
							<Badge tone={STATUS_BADGE[comment.status].tone} className="shrink-0">
								{STATUS_BADGE[comment.status].label}
							</Badge>
						)}
					</div>
				</div>
			</button>
		</div>
	);
}
