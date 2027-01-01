/**
 * buildArticleCommentConfig - 文章评论的 shared 展示层适配配置
 *
 * 把后端 Comment 归一化为 CommentDisplayItem，注入文章专属插槽：
 *   - renderMetaBadges：AI 身份徽章（feature 专属，不进 shared）
 *   - renderBody：EmojiText 表情 + 图片网格（ImageGrid）
 *   - renderActions：CommentReactions（评论回应）
 *   - renderReplyForm：CommentForm（匿名两步流 / 富文本在表单内部）
 *   - renderExpandedReplies：包装 useReplies（展开时才挂载 → 懒加载）
 */
import { getCommentAuthorPresentation } from "@entities/comment/lib/ai-personas";
import type { Comment } from "@entities/comment/model/types";
import { AIBadge } from "@entities/comment/ui/AIBadge";
import { CommentAuthorAvatar } from "@entities/comment/ui/CommentAuthorAvatar";
import { useReplies } from "@features/comments/api/queries";
import { contentImageUrl, imageUrl } from "@shared/lib/image-url";
import {
	type CommentDisplayItem,
	type CommentSectionConfig,
	ExpandedReplies,
} from "@shared/ui/comment-section";
import { EmojiText } from "@shared/ui/emoji-text";
import { ImageGrid } from "@shared/ui/image-grid";
import { Pond } from "@shared/ui/pond";
import { useMemo } from "react";
import { AnnotationAuthorProfile } from "./AnnotationAuthorProfile";
import { CommentForm } from "./CommentForm";
import { CommentReactions } from "./CommentReactions";

type CommentPictures = NonNullable<Comment["pictures"]>;

/**
 * 评论图片 → ImageGrid 入参:格子用缩略图(点开预览才加载原图)。
 * 单图 w=800 保比例(GIF 由 contentImageUrl 剥参数保动画);
 * 多图 w=400 保比例——网格用 object-fit 裁切，且预览占位/比例探测
 * 要求缩略图与原图同比例(旧 thumb=400x400 裁方会导致占位拉伸)。
 */
export function toGridImages(pictures: CommentPictures) {
	return pictures.map((p) => ({
		url: p.url,
		width: p.width > 0 ? p.width : undefined,
		height: p.height > 0 ? p.height : undefined,
		thumbnail:
			pictures.length === 1
				? contentImageUrl(p.url, { width: 800 })
				: imageUrl(p.url, { w: 400, format: "webp" }),
	}));
}

export interface BuildArticleCommentConfigArgs {
	/** 文章 id（回复表单提交用） */
	postId: string;
	/** 是否登录（决定反应条可用性与回复表单形态） */
	isLoggedIn: boolean;
	/** 当前登录者的用户名，自己发的评论靠右显示 */
	username?: string;
}

export function buildArticleCommentConfig({
	postId,
	isLoggedIn,
	username,
}: BuildArticleCommentConfigArgs): CommentSectionConfig<Comment> {
	const config: CommentSectionConfig<Comment> = {
		map: (c) => {
			const author = getCommentAuthorPresentation(c);
			return {
				id: c.id,
				depth: c.depth,
				parentId: c.parent_id,
				replyToName: c.reply_to_name,
				authorName: author.displayName,
				authorAvatarUrl: author.avatarUrl,
				authorProvider: c.is_ai ? undefined : c.author_provider,
				authorProfileUrl: c.is_ai ? undefined : c.author_profile_url,
				authorHref:
					!c.is_ai && c.author_username ? `/users/${c.author_username}` : undefined,
				isAuthor: !c.is_ai && c.is_author,
				isSelf: !c.is_ai && username !== undefined && c.author_username === username,
				isPending: c.status === "pending",
				isDeleted: c.status === "deleted",
				body: c.body,
				createdAt: c.created_at,
				repliesTotal: c.replies_total,
				repliesPreview: c.replies,
				raw: c,
			};
		},
		repliesMode: "preview",
		renderAuthorName: (item) =>
			item.raw.is_ai ? (
				<AnnotationAuthorProfile name={item.raw.author_name}>
					{item.authorName}
				</AnnotationAuthorProfile>
			) : undefined,
		renderAvatar: (item, { size }) =>
			item.raw.is_ai ? (
				<AnnotationAuthorProfile
					name={item.raw.author_name}
					className="shrink-0 self-start rounded-full"
				>
					<Pond size={size === "md" ? 36 : 28}>
						<CommentAuthorAvatar
							name={item.raw.author_name}
							isAI
							className={size === "md" ? "size-9 text-sm" : "size-7 text-xs"}
						/>
					</Pond>
				</AnnotationAuthorProfile>
			) : undefined,
		renderMetaBadges: (item) => <AIBadge show={!!item.raw.is_ai} />,
		renderBody: (item) => (
			<>
				<p className="whitespace-pre-wrap wrap-break-word">
					<EmojiText text={item.body} emote={item.raw.emote} />
				</p>
				{item.raw.pictures && item.raw.pictures.length > 0 && (
					<div className="mt-2">
						<ImageGrid images={toGridImages(item.raw.pictures)} />
					</div>
				)}
			</>
		),
		renderActions: (item) => (
			<CommentReactions postId={postId} commentId={item.id} isLoggedIn={isLoggedIn} />
		),
		renderReplyForm: (item, { onSuccess }) => (
			<CommentForm
				postId={postId}
				parentId={item.id}
				compact
				isLoggedIn={isLoggedIn}
				onSuccess={onSuccess}
			/>
		),
		renderExpandedReplies: ({
			topLevelId,
			excludeIds,
			knownReplies,
			isLoggedIn: li,
			onReplyAdded,
		}) => (
			<ArticleExpandedReplies
				config={config}
				topLevelId={topLevelId}
				excludeIds={excludeIds}
				knownReplies={knownReplies}
				isLoggedIn={li}
				onReplyAdded={onReplyAdded}
			/>
		),
	};
	return config;
}

/**
 * ArticleExpandedReplies - 展开后的回复加载器（文章：GET /comments/{id}/replies）
 *
 * 仅展开时挂载（懒加载），把 useReplies 结果拍平传给 shared ExpandedReplies 渲染。
 */
function ArticleExpandedReplies({
	config,
	topLevelId,
	excludeIds,
	knownReplies,
	isLoggedIn,
	onReplyAdded,
}: {
	config: CommentSectionConfig<Comment>;
	topLevelId: string;
	excludeIds: Set<string>;
	knownReplies: CommentDisplayItem<Comment>[];
	isLoggedIn: boolean;
	onReplyAdded: (reply: CommentDisplayItem<Comment>) => void;
}) {
	const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } =
		useReplies(topLevelId, { limit: 10 });
	const replies = useMemo(() => data?.pages.flatMap((page) => page.data) ?? [], [data]);
	const newBatchStart = replies.length - (data?.pages.at(-1)?.data.length ?? 0);
	return (
		<ExpandedReplies
			topLevelId={topLevelId}
			replies={replies}
			newBatchStart={newBatchStart}
			error={error}
			onRetry={() => void refetch()}
			hasNextPage={!!hasNextPage}
			fetchNextPage={fetchNextPage}
			isFetchingNextPage={isFetchingNextPage}
			isLoading={isLoading}
			excludeIds={excludeIds}
			knownReplies={knownReplies}
			config={config}
			isLoggedIn={isLoggedIn}
			onReplyAdded={onReplyAdded}
		/>
	);
}
