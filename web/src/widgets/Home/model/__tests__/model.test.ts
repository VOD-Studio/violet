import type { Post } from "@entities/post/model/types";
import type { Tweet } from "@entities/tweet/model/types";
import { describe, expect, it } from "vitest";
import { groupTweets, homeDate, tweetText } from "../display";
import { HERO_COUNT, heroKicker, pickHeroPosts, titleParts } from "../hero-posts";

const post = (id: string, fields: Partial<Post> = {}) =>
	({ id, title: id, tags: [], cover_image: "", is_featured: false, ...fields }) as Post;
const tweet = (id: string, author: string, fields: Partial<Tweet> = {}) =>
	({ id, content: id, author: { id: author, username: author }, ...fields }) as Tweet;

describe("pickHeroPosts", () => {
	it("精选在前，其次有封面，同一档保持从新到旧", () => {
		const posts = [
			post("新"),
			post("封面一", { cover_image: "/a.png" }),
			post("精选一", { is_featured: true }),
			post("封面二", { cover_image: "/b.png" }),
			post("精选二", { is_featured: true, cover_image: "/c.png" }),
			post("旧"),
		];
		expect(pickHeroPosts(posts, []).map(({ id }) => id)).toEqual([
			"精选一",
			"精选二",
			"封面一",
			"封面二",
			"新",
		]);
	});

	it("最近几篇里没有的精选排在最近的精选后面，不重复", () => {
		const recent = [post("新"), post("精选新", { is_featured: true })];
		const featured = [post("精选旧", { is_featured: true }), recent[1]];
		expect(pickHeroPosts(recent, featured).map(({ id }) => id)).toEqual([
			"精选新",
			"精选旧",
			"新",
		]);
	});

	it("最多放固定的篇数，不够时有几篇放几篇", () => {
		const many = Array.from({ length: 12 }, (_, index) => post(`${index}`));
		expect(pickHeroPosts(many, [])).toHaveLength(HERO_COUNT);
		expect(pickHeroPosts(many.slice(0, 2), [])).toHaveLength(2);
		expect(pickHeroPosts([], [])).toEqual([]);
	});
});

describe("heroKicker", () => {
	it("有系列时写系列和第几篇，否则用第一个标签", () => {
		const series = { slug: "s", title: "水面渲染", chapter_no: 3 } as Post["series"];
		expect(heroKicker({ series, tags: ["前端"] })).toBe("水面渲染，第 3 篇");
		expect(heroKicker({ tags: ["前端", "图形"] })).toBe("前端");
		expect(heroKicker({ tags: [] })).toBe("文章");
	});
});

it("titleParts 只在冒号和逗号后面断开，拼起来还是原标题", () => {
	const title = "拆解 Saber：一团火，二十行";
	expect(titleParts(title)).toEqual(["拆解 Saber：", "一团火，", "二十行"]);
	expect(titleParts(title).join("")).toBe(title);
});

it("homeDate 固定按站点时区，不随运行环境变", () => {
	expect(homeDate("2026-12-21T17:30:00Z")).toBe("12月22日");
});

describe("tweetText", () => {
	it("只转发、没写字时显示被转发的内容", () => {
		const quoted_tweet = tweet("原文", "林间");
		expect(tweetText(tweet("", "a", { quoted_tweet }))).toBe("转发 林间：原文");
		expect(tweetText(tweet("自己写的", "a", { quoted_tweet }))).toBe("自己写的");
		expect(tweetText(tweet("", "a"))).toBe("");
	});
});

it("groupTweets 只把相邻的同一个人归在一起，顺序不变", () => {
	const groups = groupTweets([
		tweet("1", "a"),
		tweet("2", "a"),
		tweet("3", "b"),
		tweet("4", "a"),
	]);
	expect(groups.map((group) => group.map(({ id }) => id))).toEqual([["1", "2"], ["3"], ["4"]]);
});
