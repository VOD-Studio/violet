import type { QuotedTweet, Tweet } from "@entities/tweet/model/types";
import { formatRelativeTime } from "@shared/lib/date";
import { avatarUrl, contentImageUrl } from "@shared/lib/image-url";
import { TWEET_MESSAGES } from "@shared/lib/tweet-messages";
import { iconProps, QuoteCard, WaterButton } from "@violet/ui";
import { CircleAlert, X } from "lucide-react";
import type { TweetComposerImage } from "../hooks/useTweetComposerImages";

/** 发布草稿的附图与本站引用，不拥有上传或提交状态。 */
export interface TweetComposerAttachmentsProps {
	images: TweetComposerImage[];
	quotedTweet?: Tweet | QuotedTweet;
	disabled: boolean;
	onRemoveImage: (id: number) => void;
	onCancelQuote?: () => void;
}

export function TweetComposerAttachments({
	images,
	quotedTweet,
	disabled,
	onRemoveImage,
	onCancelQuote,
}: TweetComposerAttachmentsProps) {
	return (
		<>
			{images.length > 0 && (
				<div className="flex flex-wrap gap-2" role="group" aria-label="已添加图片">
					{images.map((image) => (
						<div key={image.id} className="relative size-24">
							<img
								src={
									image.status === "done"
										? contentImageUrl(image.url, { width: 200 })
										: image.preview
								}
								alt=""
								className="size-full rounded-[18px] object-cover"
							/>
							{image.status === "uploading" && (
								<div
									role="progressbar"
									aria-label="图片上传"
									aria-valuenow={image.progress}
									aria-valuemin={0}
									aria-valuemax={100}
									className="absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-[18px] bg-secondary"
								>
									<div
										className="h-full bg-primary"
										style={{ width: `${image.progress}%` }}
									/>
								</div>
							)}
							{image.status === "error" && (
								<div
									role="alert"
									className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-[18px] bg-destructive text-destructive-foreground"
								>
									<CircleAlert className="size-4" />
									<span className="text-xs">上传失败</span>
								</div>
							)}
							<button
								type="button"
								aria-label="移除图片"
								disabled={disabled}
								onClick={() => onRemoveImage(image.id)}
								className="absolute top-1.25 right-1.25 grid size-7 cursor-pointer place-items-center rounded-full bg-card/85 text-card-foreground focus-visible:outline-2 focus-visible:outline-ring"
							>
								<X {...iconProps(14)} />
							</button>
						</div>
					))}
				</div>
			)}
			{quotedTweet && (
				<section aria-label="引用的推文">
					<QuoteCard
						authorName={quotedTweet.author.username}
						authorAvatar={avatarUrl(
							quotedTweet.author.avatar_url,
							quotedTweet.author.username,
						)}
						time={formatRelativeTime(new Date(quotedTweet.created_at))}
						content={quotedTweet.content}
						imageSrc={
							quotedTweet.images[0]
								? contentImageUrl(quotedTweet.images[0].url, { width: 128 })
								: undefined
						}
						nested={
							quotedTweet.external_tweet ||
							quotedTweet.quote_of ||
							("quoted_tweet" in quotedTweet && quotedTweet.quoted_tweet)
								? TWEET_MESSAGES.quoteNested
								: undefined
						}
						action={
							onCancelQuote && (
								<WaterButton
									iconOnly
									variant="ghost"
									aria-label="取消引用"
									disabled={disabled}
									onClick={onCancelQuote}
								>
									<X />
								</WaterButton>
							)
						}
					/>
				</section>
			)}
		</>
	);
}
