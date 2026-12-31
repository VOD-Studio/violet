import { LinkPreviews } from "@entities/link-preview/ui/LinkPreviews";
import { useShareTweetStore } from "@entities/tweet/model/share-dialog-store";
import type { Tweet } from "@entities/tweet/model/types";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useDeleteTweet, useToggleLikeTweet } from "@features/tweets/api/mutations";
import { useLoginDialogStore } from "@shared/api/login-dialog-store";
import { tokenizeLinks } from "@shared/lib/linkify";
import { useNavigate } from "@tanstack/react-router";
import { ConfirmDialog, Modal } from "@violet/ui";
import { TweetCard as TweetCardLayout } from "@violetjs/react-tweet";
import { type MouseEvent, useState } from "react";
import { toast } from "sonner";
import { ExternalTweetActions } from "./ExternalTweetActions";
import styles from "./TweetCard.module.css";
import { TweetCardFooter } from "./TweetCardFooter";
import { TweetCardHeader } from "./TweetCardHeader";
import { TweetCardImages } from "./TweetCardImages";
import TweetComposer from "./TweetComposer";
import TweetContent from "./TweetContent";
import { TweetDetailMedia } from "./TweetDetailMedia";
import { TweetDetailSources } from "./TweetDetailSources";
import { TweetMoreMenu } from "./TweetMoreMenu";

/** 本站推文的列表与详情展示形态。 */
export type TweetCardVariant = "timeline" | "detail";

/** 时间线、个人主页与详情共用；来源跳转、图片和互动保持独立操作。 */
export interface TweetCardProps {
	/** 推文数据。 */
	tweet: Tweet;
	/**
	 * 时间线卡片可整体导航，详情卡片不自我跳转。
	 * @default "timeline"
	 */
	variant?: TweetCardVariant;
	/** 删除成功后回调；列表缓存由 mutation 更新。 */
	onDeleted?: (tweet: Tweet) => void;
	/** 发现区深链指向的零基下标；省略时展示配图网格。 */
	initialImageIndex?: number;
}

/** 将本站内容和互动组合到来源无关的推文布局。 */
const TweetCard = ({
	tweet,
	variant = "timeline",
	onDeleted,
	initialImageIndex,
}: TweetCardProps) => {
	const me = useMe();
	const navigate = useNavigate();
	const canDeleteAny = useHasPermission("tweet:delete-any");
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [quoteModalOpen, setQuoteModalOpen] = useState(false);
	const [likeFeedback, setLikeFeedback] = useState(false);
	const deleteTweet = useDeleteTweet(tweet.id);
	const toggleLike = useToggleLikeTweet(tweet);
	const openShareTweet = useShareTweetStore((state) => state.open);
	const isDetail = variant === "detail";
	const canDelete = !!me.data && (me.data.id === tweet.author.id || canDeleteAny);
	const linkUrls = tokenizeLinks(tweet.content).map((link) => link.href);

	const handleLikeClick = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (!me.data) {
			useLoginDialogStore.getState().open();
			return;
		}
		setLikeFeedback(false);
		toggleLike.mutate(undefined, {
			onSuccess: () => {
				if (!tweet.is_liked) setLikeFeedback(true);
			},
		});
	};

	const handleQuoteClick = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (!me.data) {
			useLoginDialogStore.getState().open();
			return;
		}
		setQuoteModalOpen(true);
	};

	const handleShareClick = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		openShareTweet(tweet.id);
	};

	const openDetail = () => {
		navigate({ to: "/tweets/$id", params: { id: tweet.id } });
	};

	const handleConfirmDelete = () => {
		deleteTweet.mutate(undefined, {
			onSuccess: () => {
				toast.success("推文已删除");
				setConfirmOpen(false);
				onDeleted?.(tweet);
			},
			onError: (error) => toast.error(error.message),
		});
	};

	return (
		<>
			<TweetCardLayout
				aria-label={`${tweet.author.username} 的推文`}
				className={isDetail ? styles.card : `${styles.card} ${styles.interactive}`}
				tabIndex={isDetail ? undefined : 0}
				onClick={
					isDetail
						? undefined
						: (event) => {
								const target = event.target;
								if (
									!(target instanceof Element) ||
									!event.currentTarget.contains(target)
								)
									return;
								if (
									target.closest(
										"a, button, input, textarea, select, video, audio, [role='button'], [role='menu'], [role='menuitem'], [contenteditable='true']",
									)
								)
									return;
								if (window.getSelection()?.toString()) return;
								openDetail();
							}
				}
				onKeyDown={
					isDetail
						? undefined
						: (event) => {
								if (
									event.target === event.currentTarget &&
									(event.key === "Enter" || event.key === " ")
								) {
									event.preventDefault();
									openDetail();
								}
							}
				}
				headerSlot={
					<TweetCardHeader
						author={tweet.author}
						tweetId={tweet.id}
						createdAt={tweet.created_at}
						isDetail={isDetail}
						actionsSlot={
							me.data && canDeleteAny && tweet.external_tweet ? (
								<ExternalTweetActions
									tweet={tweet.external_tweet}
									onDelete={canDelete ? () => setConfirmOpen(true) : undefined}
								/>
							) : canDelete ? (
								<TweetMoreMenu onDelete={() => setConfirmOpen(true)} />
							) : undefined
						}
					/>
				}
				contentSlot={
					<>
						{tweet.hidden && (
							<p className="mb-1 text-xs text-muted-foreground">
								已隐藏，只有作者本人和管理员能看到
							</p>
						)}
						<TweetContent
							content={tweet.content}
							emote={tweet.emote}
							collapsible={!isDetail}
							className={
								isDetail ? "text-base sm:text-lg leading-relaxed my-1" : undefined
							}
						/>
					</>
				}
				mediaSlot={
					<>
						{linkUrls.length > 0 && (
							<LinkPreviews urls={linkUrls} snapshots={tweet.link_cards ?? []} />
						)}
						{isDetail && initialImageIndex !== undefined ? (
							<TweetDetailMedia
								key={`${tweet.id}:${initialImageIndex}`}
								images={tweet.images}
								initialIndex={initialImageIndex}
							/>
						) : (
							<TweetCardImages images={tweet.images} />
						)}
					</>
				}
				quoteSlot={
					tweet.external_tweet || tweet.quoted_tweet || tweet.quote_of ? (
						<TweetDetailSources tweet={tweet} />
					) : null
				}
				footerSlot={
					<TweetCardFooter
						tweet={tweet}
						isDetail={isDetail}
						isLikePending={toggleLike.isPending}
						likeFeedback={likeFeedback}
						onLike={handleLikeClick}
						onQuote={handleQuoteClick}
						onShare={handleShareClick}
					/>
				}
			/>
			<ConfirmDialog
				open={confirmOpen}
				onOpenChange={setConfirmOpen}
				title="删除推文"
				description="确定要删除这条推文吗？此操作不可撤销。"
				confirmLabel="删除"
				loading={deleteTweet.isPending}
				onConfirm={handleConfirmDelete}
			/>
			<Modal open={quoteModalOpen} onOpenChange={setQuoteModalOpen} title="引用推文">
				<TweetComposer quotedTweet={tweet} onSuccess={() => setQuoteModalOpen(false)} />
			</Modal>
		</>
	);
};

export default TweetCard;
