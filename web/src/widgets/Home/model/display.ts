import type { Tweet } from "@entities/tweet/model/types";
import { formatDate } from "@shared/lib/date";

/** 服务端和浏览器按同一个时区写日期，首帧才对得上。 */
export const homeDate = (value: string) => formatDate(value, "long-month-day", "", "Asia/Shanghai");

/** 推文在首页显示的正文；只转发、没写字的显示被转发的内容。 */
export function tweetText({ content, quoted_tweet, external_tweet }: Tweet): string {
	if (content) return content;
	if (quoted_tweet) return `转发 ${quoted_tweet.author.username}：${quoted_tweet.content}`;
	const source = external_tweet?.snapshot;
	return source ? `转发 ${source.author.name}：${source.text}` : "";
}

/** 相邻同一个人的几条归在一起，像聊天里连着说的几句。 */
export function groupTweets(tweets: readonly Tweet[]): Tweet[][] {
	const groups: Tweet[][] = [];
	for (const tweet of tweets) {
		const group = groups.at(-1);
		if (group?.[0].author.id === tweet.author.id) group.push(tweet);
		else groups.push([tweet]);
	}
	return groups;
}
