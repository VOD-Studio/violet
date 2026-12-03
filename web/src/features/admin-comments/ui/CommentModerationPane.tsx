import { AIBadge } from "@entities/comment/ui/AIBadge";
import type { AdminComment, CommentStatus } from "@features/admin-comments/model/types";
import { formatDateTime } from "@shared/lib/date";
import { imageUrl } from "@shared/lib/image-url";
import { EmojiText } from "@shared/ui/emoji-text/EmojiText";
import { ImagePreview, useImagePreview } from "@shared/ui/image-preview";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	type BadgeProps,
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	iconProps,
	Kbd,
	Textarea,
} from "@violet/ui";
import {
	ArrowLeft,
	Ban,
	Check,
	ChevronDown,
	ChevronUp,
	CornerDownRight,
	ExternalLink,
	ShieldAlert,
	ShieldBan,
	Trash2,
} from "lucide-react";
import { useState } from "react";
import { AdminCommentAvatar, AdminCommentName } from "./CommentAuthor";

const STATUS_BADGE: Record<
	CommentStatus,
	{ label: string; tone: NonNullable<BadgeProps["tone"]> }
> = {
	pending: { label: "待审核", tone: "warning" },
	approved: { label: "已通过", tone: "ok" },
	spam: { label: "垃圾评论", tone: "danger" },
	deleted: { label: "已删除", tone: "off" },
};

const PROVIDER_LABELS: Record<"github" | "google", string> = {
	github: "GitHub 登录",
	google: "Google 登录",
};

/** 右侧评论审核与回复详情面板属性。调用方应传 key={comment.id}，确保切项时草稿自动清空。 */
export interface CommentModerationPaneProps {
	comment: AdminComment;
	/** 当前条目在当前页队列中的 1-based 位次。 */
	position: number;
	/** 当前页队列总条数。 */
	total: number;
	canApprove: boolean;
	canDelete: boolean;
	canManageModeration: boolean;
	/** 当前登录审核员的真实用户名，用于回复署名展示。 */
	operatorName: string;
	isModerating: boolean;
	isReplying: boolean;
	isBlacklisting: boolean;
	onPrev: () => void;
	onNext: () => void;
	onApprove: () => void;
	onMarkSpam: () => void;
	onRequestDelete: () => void;
	onReply: (body: string, approveParent: boolean, onSuccess: () => void) => void;
	onBlacklist: (kind: "ip_hash" | "email" | "email_domain") => void;
	/** 移动端详情态返回左侧队列回调。 */
	onBackToList?: () => void;
}

/** 右侧评论审核与实名回复工作台面板，仅展示真实后端上下文与风控命中。 */
export function CommentModerationPane({
	comment,
	position,
	total,
	canApprove,
	canDelete,
	canManageModeration,
	operatorName,
	isModerating,
	isReplying,
	isBlacklisting,
	onPrev,
	onNext,
	onApprove,
	onMarkSpam,
	onRequestDelete,
	onReply,
	onBlacklist,
	onBackToList,
}: CommentModerationPaneProps) {
	const [draft, setDraft] = useState("");
	const preview = useImagePreview();

	const contextVerb = comment.anchor ? "批注于" : comment.parent_id ? "回复于" : "评论于";
	const hits = comment.moderation_hits ?? [];
	const canBlacklistAny = canManageModeration && (!!comment.has_ip_hash || !!comment.has_email);
	const trimmedDraft = draft.trim();
	const canSubmitReply = trimmedDraft.length > 0 && !isReplying && !isModerating;

	const submitReply = (approveParent: boolean) => {
		if (!trimmedDraft) return;
		onReply(trimmedDraft, approveParent, () => setDraft(""));
	};

	return (
		<div className="flex flex-col gap-5 lg:pl-8">
			{onBackToList && (
				<div className="flex items-center lg:hidden">
					<Button variant="ghost" size="sm" onClick={onBackToList}>
						<ArrowLeft {...iconProps(14)} />
						<span>返回队列</span>
					</Button>
				</div>
			)}

			<div className="max-w-160 space-y-5">
				{/* 原文上下文头部 */}
				<div className="flex flex-wrap items-baseline gap-1.5 text-sm">
					<span className="text-muted-foreground">{contextVerb}</span>
					{comment.post_slug ? (
						<Link
							to="/blog/$slug"
							params={{ slug: comment.post_slug }}
							className="inline-flex items-center gap-1 font-semibold text-foreground underline-offset-4 hover:underline"
						>
							<span>《{comment.post_title}》</span>
							<ExternalLink
								className="size-3.5 text-muted-foreground"
								aria-hidden="true"
							/>
						</Link>
					) : (
						<span className="font-semibold text-foreground">
							《{comment.post_title}》
						</span>
					)}
				</div>

				{/* 批注保存的原文选区（真实 anchor.selected_text） */}
				{comment.anchor?.selected_text && (
					<blockquote className="rounded-xl bg-muted/60 px-4 py-3.5 text-sm leading-relaxed text-foreground/85">
						<mark className="rounded-xs bg-primary/15 px-1 py-0.5 text-inherit">
							{comment.anchor.selected_text}
						</mark>
					</blockquote>
				)}

				{/* 跨页补齐的父评论上下文（仅回复评论存在时展示） */}
				{comment.parent_id && (comment.reply_to_name || comment.parent_body) && (
					<div className="rounded-xl border border-border/80 bg-muted/35 px-4 py-3 text-sm">
						<div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<CornerDownRight className="size-3.5" aria-hidden="true" />
							<span>
								回复{" "}
								{comment.reply_to_name ? `@${comment.reply_to_name}` : "上级评论"}
							</span>
						</div>
						{comment.parent_body && (
							<p className="mt-1.5 line-clamp-3 whitespace-pre-wrap wrap-break-word text-muted-foreground">
								{comment.parent_body}
							</p>
						)}
					</div>
				)}

				{/* 作者信息与正文气泡 */}
				<section className="space-y-3.5">
					<div className="flex flex-wrap items-center gap-3">
						<AdminCommentAvatar row={comment} className="size-10 text-sm" />
						<div className="min-w-0 flex-1">
							<div className="flex flex-wrap items-center gap-2">
								<AdminCommentName
									row={comment}
									className="text-sm font-semibold text-foreground"
								/>
								<AIBadge show={!!comment.is_ai} name={comment.author_name} />
								{comment.author_provider && (
									<Badge tone="neutral">
										{PROVIDER_LABELS[comment.author_provider]}
									</Badge>
								)}
								<Badge tone={STATUS_BADGE[comment.status].tone}>
									{STATUS_BADGE[comment.status].label}
								</Badge>
							</div>
							<p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
								{formatDateTime(comment.created_at, "short-minute")}
							</p>
						</div>
					</div>

					<div className="rounded-2xl rounded-tl-md bg-muted/55 px-4 py-3.5 text-sm leading-7 text-foreground">
						<p className="whitespace-pre-wrap wrap-break-word">
							<EmojiText text={comment.body} emote={comment.emote} />
						</p>
					</div>

					{comment.pictures.length > 0 && (
						<div className="flex flex-wrap gap-2">
							{comment.pictures.map((pic, i) => (
								<button
									type="button"
									key={pic.url}
									onClick={(e) =>
										preview.openPreview(
											comment.pictures.map((p) => p.url),
											i,
											e.currentTarget,
										)
									}
									className="size-20 shrink-0 overflow-hidden rounded-lg border border-border transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<img
										src={imageUrl(pic.url, {
											thumb: "200x200",
											format: "webp",
										})}
										alt={`评论附图 ${i + 1}`}
										className="size-full object-cover"
										loading="lazy"
									/>
								</button>
							))}
						</div>
					)}

					{/* 真实风控命中提示（仅后端实际命中时展示，不伪造标签） */}
					{hits.length > 0 && (
						<div className="rounded-xl border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive">
							<div className="flex items-center gap-1.5 font-medium">
								<ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
								<span>提交时命中 {hits.length} 条内容风控规则</span>
							</div>
							<ul className="mt-1.5 space-y-1 pl-5 list-disc">
								{hits.map((hit, idx) => (
									<li key={`${hit.rule_type}-${hit.label}-${idx}`}>
										{hit.label}
									</li>
								))}
							</ul>
						</div>
					)}
				</section>

				{/* 审核操作条 + 队列步进 */}
				<div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
					{canApprove && comment.status !== "approved" && (
						<Button
							variant="primary"
							size="sm"
							onClick={onApprove}
							disabled={isModerating || isReplying}
						>
							<Check {...iconProps(14)} />
							<span>通过</span>
							<Kbd
								size="sm"
								variant="light"
								className="ml-0.5 hidden bg-background/20 text-current sm:inline-flex"
							>
								A
							</Kbd>
						</Button>
					)}

					{canApprove && comment.status !== "spam" && (
						<Button
							size="sm"
							variant="secondary"
							onClick={onMarkSpam}
							disabled={isModerating || isReplying}
						>
							<Ban {...iconProps(14)} />
							<span>标垃圾</span>
							<Kbd size="sm" className="ml-0.5 hidden sm:inline-flex">
								S
							</Kbd>
						</Button>
					)}

					{canDelete && comment.status !== "deleted" && (
						<Button
							size="sm"
							variant="ghost"
							className="text-destructive hover:bg-destructive/10 hover:text-destructive"
							onClick={onRequestDelete}
							disabled={isModerating || isReplying}
						>
							<Trash2 {...iconProps(14)} />
							<span>删除</span>
						</Button>
					)}

					{canBlacklistAny && (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button
									size="sm"
									variant="ghost"
									disabled={isBlacklisting}
									aria-label="拉黑作者"
								>
									<ShieldBan {...iconProps(14)} />
									<span>拉黑</span>
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start">
								{comment.has_ip_hash && (
									<DropdownMenuItem onSelect={() => onBlacklist("ip_hash")}>
										拉黑该评论 IP
									</DropdownMenuItem>
								)}
								{comment.has_email && (
									<DropdownMenuItem onSelect={() => onBlacklist("email")}>
										拉黑该作者邮箱
									</DropdownMenuItem>
								)}
								{comment.has_email && (
									<DropdownMenuItem onSelect={() => onBlacklist("email_domain")}>
										拉黑该邮箱域名
									</DropdownMenuItem>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					)}

					<div className="ml-auto flex items-center gap-1">
						<span className="mr-1 text-xs text-muted-foreground tabular-nums">
							{position} / {total}
						</span>
						<Button
							iconOnly
							size="sm"
							variant="ghost"
							aria-label="上一条"
							title="上一条 (K)"
							disabled={position <= 1}
							onClick={onPrev}
						>
							<ChevronUp {...iconProps(16)} />
						</Button>
						<Button
							iconOnly
							size="sm"
							variant="ghost"
							aria-label="下一条"
							title="下一条 (J)"
							disabled={position >= total}
							onClick={onNext}
						>
							<ChevronDown {...iconProps(16)} />
						</Button>
					</div>
				</div>

				{/* 公开实名回复区 */}
				{canApprove && comment.status !== "deleted" && (
					<section className="space-y-3 border-t border-border pt-4">
						<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
							<span>
								以{" "}
								<strong className="font-medium text-foreground">
									@{operatorName}
								</strong>{" "}
								身份公开回复
							</span>
						</div>

						<Textarea
							aria-label="回复内容"
							rows={3}
							value={draft}
							disabled={isReplying}
							onChange={(e) => setDraft(e.target.value)}
							placeholder="写下公开回复..."
						/>

						{comment.status === "pending" && (
							<p className="text-xs leading-relaxed text-muted-foreground">
								仅点击「只回复」时，父评论仍保持待审，其他读者需待父评论通过后才会看到这条回复；点击「回复并通过」会同步公开父评论与回复。
							</p>
						)}

						<div className="flex flex-wrap items-center justify-end gap-2">
							{comment.status !== "approved" ? (
								<>
									<Button
										size="sm"
										variant="secondary"
										disabled={!canSubmitReply}
										onClick={() => submitReply(false)}
									>
										只回复
									</Button>
									<Button
										variant="primary"
										size="sm"
										disabled={!canSubmitReply}
										onClick={() => submitReply(true)}
									>
										{isReplying ? "提交中..." : "回复并通过"}
									</Button>
								</>
							) : (
								<Button
									variant="primary"
									size="sm"
									disabled={!canSubmitReply}
									onClick={() => submitReply(false)}
								>
									{isReplying ? "提交中..." : "发表回复"}
								</Button>
							)}
						</div>
					</section>
				)}
			</div>

			<ImagePreview
				open={preview.open}
				wheelAction="close"
				images={preview.images}
				currentIndex={preview.currentIndex}
				triggerElement={preview.triggerElement}
				onClose={preview.closePreview}
				onIndexChange={preview.setCurrentIndex}
			/>
		</div>
	);
}
