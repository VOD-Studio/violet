/**
 * 主题浏览器契约的 mock API 数据与路由表（无 HTTP 监听，供服务端与浏览器契约共用）。
 *
 * 服务端（mock-api.mjs）与浏览器契约（theme-contract.spec.ts 的 page.route）
 * 共用同一份 envelope 路由表，保证 SSR loader 与浏览器侧请求看到相同数据。
 */

import { createHash } from "node:crypto";

const SITE_IDENTITY = {
	site_name: "Violet",
	site_url: "https://contract.local",
	owner_name: "contract",
	bio: "主题契约测试站点。",
	avatar_url: "",
	location: "",
	hero: {
		banner_url: null,
		quote: "We can only see a short distance ahead, but we can see plenty there that needs to be done.",
		quote_translation: "「我们只能看清眼前的一小段路，但已足以看清有无数的事亟待完成。」",
		quote_author: "Alan Turing",
	},
	social_links: [],
	subscription_channels: [{ kind: "rss", label: "RSS", href: "/feed.xml" }],
	home: {
		footprint_enabled: false,
		footprint_aggregation_days: 7,
	},
};

const PUBLICATIONS = [1, 2, 3].map((i) => ({
	id: `00000000-0000-0000-0000-00000000000${i}`,
	kind: "article",
	route_key: `contract-post-${i}`,
	title: `契约样例文章 ${i}`,
	published_at: `2026-08-${String(12 - i).padStart(2, "0")}T10:00:00Z`,
	featured: i === 1,
}));

const CONTRACT_POST = {
	id: "10000000-0000-0000-0000-000000000001",
	slug: "contract-post-1",
	title: "壳层契约文章 1",
	content_html: "<h2>首访缓存</h2><p>首访缓存回归正文始终可读。</p>",
	content_md: "",
	excerpt: "首访缓存回归正文。",
	cover_image: "",
	status: "published",
	author_id: "30000000-0000-0000-0000-000000000001",
	view_count: 7,
	reading_minutes: 6,
	is_featured: true,
	show_signature: false,
	seo_title: "",
	seo_description: "",
	tags: ["契约"],
	published_at: "2026-08-11T10:00:00Z",
	created_at: "2026-08-11T10:00:00Z",
	updated_at: "2026-08-11T10:00:00Z",
};

const RICH_CONTENT_POSTS = ["code", "diagram", "toc", "image", "toc-copy", "worker", "image-hydration", "math", "diagrams"].map((kind, index) => ({
	...CONTRACT_POST,
	id: `10000000-0000-0000-0000-00000000001${index + 1}`,
	slug: `contract-rich-${kind}`,
	title: `富内容故障契约：${kind}`,
	...(kind === "image-hydration" ? { cover_image: "/uploads/contract-cover.png" } : {}),
	content_html: [
		"<h2>富内容局部恢复</h2>",
		"<p>增强加载失败时，这段正文始终保留。</p>",
		kind === "diagram"
			? '<div data-type="diagram-block" data-format="mermaid" data-source="flowchart LR\n  A[开始阅读] --&gt; B[完整图表]"></div>'
			: kind === "math"
				? '<p>质能方程 <span data-type="inline-math" data-latex="E=mc^2"></span> 写在段落里。</p><div data-type="block-math" data-latex="\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}"></div>'
				: '<pre><code class="language-typescript">const recoveryMessage = "正文仍可阅读";</code></pre>',
		"<p>增强恢复后，这段结尾仍是原来的节点。</p>",
		kind === "image"
			? '<p><img src="/uploads/contract-article.png" alt="可预览的正文图片" width="400" height="240"></p>'
			: "",
		kind === "math"
			? `${"<p>首屏之外的长段落，用来把后面的公式推出首屏。</p>".repeat(80)}<div data-type="block-math" data-latex="a^2 + b^2 = c^2"></div>`
			: "",
		kind === "diagrams"
			? Array.from(
				{ length: 5 },
				(_, index) =>
					`${"<p>图表之间的正文段落，让每张图都需要滚动才能看到。</p>".repeat(20)}<div data-type="diagram-block" data-format="mermaid" data-source="flowchart LR\n  A[第${index + 1}张图：开始] --&gt; B{检查条件}\n  B --&gt;|满足| C[继续阅读]\n  B --&gt;|不满足| D[返回修改]"></div>`,
			).join("")
			: "",
		kind === "worker"
			? '<pre><code class="language-python">print("线程结果独立")</code></pre>'
			: "",
		kind === "image-hydration"
			? '<p><img src="/uploads/contract-small.png" alt="水合前小图"></p><p><img src="/uploads/contract-small.gif" alt="水合前动图"></p>'
			: "",
		kind === "toc" || kind === "toc-copy"
			? Array.from(
				{ length: 20 },
				(_, index) =>
					`<h2>目录章节 ${index + 1}</h2><p>键盘焦点保持可见，不被滚动区域裁剪。</p>`,
			).join("")
			: "",
	].join(""),
}));

RICH_CONTENT_POSTS.push(...["html", "markdown"].map((format, index) => ({
	...CONTRACT_POST,
	id: `10000000-0000-0000-0000-00000000002${index + 1}`,
	slug: `contract-code-typography-${format}`,
	title: `代码排版契约：${format}`,
	content_html: format === "html"
		? '<h2>代码排版</h2><p>变量 <code>a</code> 不参与正文装饰。</p><pre><code class="language-javascript">const a = 1;</code></pre><pre data-runnable="true" data-lang="bun" data-source="console.log(&quot;article&quot;);"><code>console.log(&quot;article&quot;);</code></pre>'
		: "",
	content_md: format === "markdown"
		? '## 代码排版\n\n变量 `a` 不参与正文装饰。\n\n```javascript\nconst a = 1;\n```\n\n```bun runnable\nconsole.log("article");\n```'
		: "",
})));

const CONTRACT_NOTE = {
	id: "41000000-0000-0000-0000-000000000001",
	title: "缓存接管笔记",
	content_html: "<p>笔记内容在首访接管期间保持可读。</p>",
	tags: ["ssr"],
	published_at: "2026-08-11T10:00:00Z",
	type: "unclassified",
	project: null,
	pitfall: null,
};

const CONTRACT_SERIES = {
	id: "42000000-0000-0000-0000-000000000001",
	slug: "contract-series",
	title: "缓存接管系列",
	description: "系列目录在首访接管期间保持可读。",
	cover_image: "",
	chapter_count: 1,
	latest_chapter_at: CONTRACT_POST.published_at,
	created_at: CONTRACT_POST.created_at,
	sections: [],
	root_chapters: [
		{
			post_id: CONTRACT_POST.id,
			slug: CONTRACT_POST.slug,
			title: CONTRACT_POST.title,
			excerpt: CONTRACT_POST.excerpt,
			cover_image: CONTRACT_POST.cover_image,
			reading_minutes: CONTRACT_POST.reading_minutes,
			chapter_no: 1,
			published_at: CONTRACT_POST.published_at,
		},
	],
};

const RICH_CONTENT_SERIES = {
	...CONTRACT_SERIES,
	id: "42000000-0000-0000-0000-000000000002",
	slug: "contract-rich-series",
	title: "富内容阅读交互",
	chapter_count: 3,
	root_chapters: RICH_CONTENT_POSTS.filter(
		(post) => post.slug === "contract-rich-toc" || post.slug === "contract-rich-toc-copy",
	).concat(RICH_CONTENT_POSTS.filter((post) => post.slug === "contract-rich-image")).map((post, index) => ({
		post_id: post.id,
		slug: post.slug,
		title: post.title,
		excerpt: post.excerpt,
		cover_image: post.cover_image,
		reading_minutes: post.reading_minutes,
		chapter_no: index + 1,
		published_at: post.published_at,
	})),
};

const envelope = (data) => JSON.stringify({ data });

const paged = (data, limit) =>
	JSON.stringify({
		data,
		meta: { pagination: { page: 1, limit, total: data.length, total_pages: 1 } },
	});

const BROWSE_POSTS = Array.from({ length: 26 }, (_, i) => ({
	...CONTRACT_POST,
	id: `10000000-0000-0000-0000-${String(i + 1).padStart(12, "0")}`,
	slug: `contract-post-${i + 1}`,
	title: `${i < 6 ? "壳层" : "分页"}契约文章 ${i + 1}`,
	published_at: `${i < 18 ? "2026" : "2025"}-08-${String(28 - i).padStart(2, "0")}T10:00:00Z`,
	tags: [...(i % 3 === 0 ? ["契约", "Go"] : ["契约"]), ...(i === 1 ? ["1e3"] : i === 2 ? ["null"] : [])],
	canonical_url: i % 2 ? `https://example.test/posts/${i + 1}` : undefined,
	is_featured: i === 0,
}));

function matchesBrowse(post, params) {
	const tag = params.get("tag");
	const source = params.get("source");
	return (!tag || post.tags.includes(tag === "contract" ? "契约" : tag === "go" ? "Go" : tag)) &&
		(source !== "original" || !post.canonical_url) &&
		(source !== "repost" || !!post.canonical_url);
}

function browsePage(items, params) {
	const page = Math.max(1, Number(params.get("page")) || 1);
	const limit = Math.min(100, Math.max(1, Number(params.get("limit")) || 12));
	return JSON.stringify({
		data: items.slice((page - 1) * limit, page * limit),
		meta: { pagination: { page, limit, total: items.length, total_pages: Math.ceil(items.length / limit) } },
	});
}

/** 沉浸方言契约用公开图集：单图集单图，图片本体由契约路由按 /assets 路径应答。 */
const CONTRACT_GALLERY = {
	id: "20000000-0000-0000-0000-000000000001",
	slug: "contract-gallery",
	title: "沉浸契约图集",
	summary: "用于沉浸方言视觉验收的样例图集。",
	location: "",
	published_at: "2026-08-01T10:00:00Z",
	items: [
		{
			file_id: "21000000-0000-0000-0000-000000000001",
			position: 1,
			thumbnail: "/assets/contract-image.png",
			url: "/assets/contract-image.png",
			width: 640,
			height: 420,
			alt_text: "契约样例图",
			caption: "",
		},
	],
};

/** 工具方言契约的后台操作者（permissions 通配，满足 admin:access 门禁）。 */
const ADMIN_USER = {
	id: "30000000-0000-0000-0000-000000000001",
	username: "contract",
	display_name: "Contract",
	email: "contract@local",
	avatar_url: "",
	cover_url: "",
	bio: "",
	role: "root",
	is_root: true,
	email_verified: true,
	is_active: true,
	created_at: "2026-01-01T00:00:00Z",
	has_password: true,
	permissions: ["*"],
};

const CONTRACT_POST_SUMMARY = (i) => ({
	id: `31000000-0000-0000-0000-00000000000${i}`,
	title: `契约文章 ${i}`,
	slug: `contract-post-${i}`,
	status: "published",
	view_count: i * 11,
	published_at: `2026-08-1${i}T10:00:00Z`,
});

/** 后台总览统计（GET /admin/stats）。 */
const ADMIN_STATS = {
	total_posts: 3,
	total_comments: 5,
	pending_comments: 1,
	pending_friend_links: 0,
	failing_subscriptions: 0,
	total_views: 4200,
	today_views: 32,
	yesterday_views: 28,
	week_comments: 2,
	last_week_comments: 3,
	total_users: 2,
	recent_posts: [1, 2, 3].map(CONTRACT_POST_SUMMARY),
	popular_posts: [3, 1].map(CONTRACT_POST_SUMMARY),
};

/** 浏览量趋势（GET /admin/stats/views）：30 个日聚合点 + 12 个月聚合点。 */
const ADMIN_VIEW_TRENDS = {
	daily: Array.from({ length: 30 }, (_, i) => ({
		label: `2026-08-${String(i + 1).padStart(2, "0")}`,
		count: 10 + ((i * 7) % 23),
	})),
	monthly: Array.from({ length: 12 }, (_, i) => ({
		label: `2026-${String(i + 1).padStart(2, "0")}`,
		count: 200 + i * 15,
	})),
};

/**
 * 项目路线图契约用数据：计划中 3、进行中 2、已完成 12 条（超过默认展开的 10 条）。
 * 条目顺序同后端：计划中与进行中按位置，已完成按完成日期倒序（同日按编号倒序）。
 */
const ROADMAP_PROJECT = {
	id: "40000000-0000-0000-0000-000000000001",
	title: "路线图契约项目",
	slug: "roadmap-contract",
	description: "用于项目详情页验收的样例项目。",
	url: "https://example.com/demo",
	github_url: "https://github.com/example/roadmap-contract",
	image_url: "",
	docs_url: "",
	status: "active",
	tech_stack: ["Go", "React", "PostgreSQL"],
	sort_order: 1,
	created_at: "2026-08-01T00:00:00Z",
};

const PUBLISHED_NOTES = [
	CONTRACT_NOTE,
	{
		id: "41000000-0000-0000-0000-000000000002",
		title: "路线图记录方法",
		content_html: "<p>先记下要解决的问题，再拆分实施步骤。</p>",
		tags: ["roadmap"],
		published_at: "2026-08-10T10:00:00Z",
		type: "idea",
		project: { id: ROADMAP_PROJECT.id, title: ROADMAP_PROJECT.title },
		pitfall: null,
	},
];

const roadmapItem = (number, stage, overrides = {}) => ({
	id: `41000000-0000-0000-0000-${String(number).padStart(12, "0")}`,
	project_id: ROADMAP_PROJECT.id,
	number,
	title: `条目 ${number}`,
	description: "",
	stage,
	position: `a${String(number).padStart(3, "0")}`,
	tags: [],
	links: [],
	checklist: [],
	completion_date: null,
	delivered_version: "",
	blocked: false,
	created_at: "2026-09-01T00:00:00Z",
	updated_at: "2026-09-01T00:00:00Z",
	...overrides,
});

const ROADMAP_ITEMS = [
	roadmapItem(1, "planned", {
		title: "计划中的第一项",
		description: "第一行说明\n第二行说明",
		tags: ["性能", "画布", "文档", "测试", "发布"],
		links: [{ label: "设计稿", url: "https://example.com/design" }],
		checklist: [
			{ text: "梳理现有画布的交互", done: true },
			{ text: "补键盘操作", done: false },
			{ text: "补读屏说明", done: false },
		],
	}),
	// 被进行中的第一项阻塞（见下面的关系）：后端据此派生 blocked
	roadmapItem(2, "planned", { title: "计划中的第二项", blocked: true }),
	roadmapItem(3, "planned", { title: "计划中的第三项" }),
	// 子项很多：卡片只显示进度，弹窗里清单在区域内滚动并可只看未完成的
	roadmapItem(4, "in_progress", {
		title: "进行中的第一项",
		tags: ["后端"],
		checklist: Array.from({ length: 30 }, (_, index) => ({
			text: `第 ${index + 1} 步：${index % 7 === 0 ? "这一步的说明比较长，需要在清单里自然换行而不是撑破弹窗的宽度，也不能把后面的步骤挤到看不见的地方" : "处理一小块"}`,
			done: index < 12,
		})),
	}),
	roadmapItem(5, "in_progress", { title: "进行中的第二项" }),
	...Array.from({ length: 12 }, (_, index) => {
		const number = 17 - index;
		return roadmapItem(number, "completed", {
			title: `已完成的第 ${number} 项`,
			completion_date: `2026-10-${String(20 - index).padStart(2, "0")}`,
			delivered_version: `v2.${number}.0`,
			...(number === 17
				? {
					description: "完成后的复盘说明",
					tags: ["复盘"],
					links: [
						{ label: "发布说明", url: "https://example.com/release" },
						{ label: "", url: "https://example.com/no-label" },
					],
				}
				: {}),
		});
	}),
];

const itemId = (number) => `41000000-0000-0000-0000-${String(number).padStart(12, "0")}`;

const roadmapRelation = (source, target, type) => ({
	id: `42000000-0000-0000-0000-${String(source).padStart(6, "0")}${String(target).padStart(6, "0")}`,
	project_id: ROADMAP_PROJECT.id,
	source_id: itemId(source),
	target_id: itemId(target),
	type,
	created_at: "2026-09-02T00:00:00Z",
});

/**
 * 关系覆盖三种线型与跨列、同列两种走线：#4 阻塞 #2（跨列），#4 扩展 #1（跨列），
 * #3 扩展 #1（同列），#17 修复 #16（同列）。
 */
const ROADMAP_RELATIONS = [
	roadmapRelation(4, 2, "blocks"),
	roadmapRelation(4, 1, "extends"),
	roadmapRelation(3, 1, "extends"),
	roadmapRelation(17, 16, "fixes"),
];

/** 路线图详情（GET /projects/by-slug/{slug}/roadmap）；可导出供契约 spec 引用条目。 */
export const ROADMAP_FIXTURE = {
	project: ROADMAP_PROJECT,
	items: ROADMAP_ITEMS,
	relations: ROADMAP_RELATIONS,
	progress: { planned: 3, in_progress: 2, completed: 12, total: 17, percent: 71 },
};

const ROADMAP_EMPTY = {
	project: { ...ROADMAP_PROJECT, id: "40000000-0000-0000-0000-000000000002", slug: "roadmap-empty", title: "空路线图项目" },
	items: [],
	relations: [],
	progress: { planned: 0, in_progress: 0, completed: 0, total: 0, percent: 0 },
};

const ROADMAPS = { "roadmap-contract": ROADMAP_FIXTURE, "roadmap-empty": ROADMAP_EMPTY };

const roadmapFence = (config) =>
	`<pre><code class="language-roadmap">${JSON.stringify(config)}</code></pre>`;

/** 文章嵌入契约用文章：条目卡片、项目卡片与不存在的条目各一张。 */
export const ROADMAP_EMBED_POST = {
	id: "32000000-0000-0000-0000-000000000001",
	title: "路线图嵌入契约文章",
	slug: "roadmap-embeds",
	content_md: "",
	content_html: [
		"<p>文章开头的一段话。</p>",
		roadmapFence({ project: "roadmap-contract", item: 2, display: "card" }),
		"<p>中间的一段话。</p>",
		roadmapFence({ project: "roadmap-contract", display: "card" }),
		roadmapFence({ project: "roadmap-contract", item: 99 }),
		"<p>文章结尾的一段话。</p>",
	].join(""),
	excerpt: "",
	cover_image: "",
	status: "published",
	author_id: "30000000-0000-0000-0000-000000000001",
	view_count: 1,
	is_featured: false,
	show_signature: false,
	seo_title: "",
	seo_description: "",
	published_at: "2026-10-18T10:00:00Z",
	created_at: "2026-10-18T10:00:00Z",
	updated_at: "2026-10-18T10:00:00Z",
	tags: [],
};

/** 画布嵌入契约用文章：看板画布、整个项目的关系图与以 #1 为根的关系图。 */
export const ROADMAP_CANVAS_POST = {
	...ROADMAP_EMBED_POST,
	id: "32000000-0000-0000-0000-000000000002",
	title: "路线图画布契约文章",
	slug: "roadmap-canvas-embeds",
	content_html: [
		"<p>画布之前的一段话。</p>",
		roadmapFence({ project: "roadmap-contract", display: "canvas" }),
		roadmapFence({ project: "roadmap-contract", display: "canvas", view: "graph" }),
		roadmapFence({ project: "roadmap-contract", display: "canvas", view: "graph", item: 1 }),
		`<p>${"画布之后的长段落，用来让页面可以滚动。".repeat(60)}</p>`,
	].join(""),
};

const summarize = (progress, inProgress, latestCompleted) => ({
	progress,
	in_progress: inProgress,
	latest_completed: latestCompleted,
});

/**
 * 项目列表契约用数据（GET /projects）。顺序是站主设定的展示顺序，故意既不按标题也不按时间排：
 * 路线图契约项目有完整摘要与可用封面；Zeta 工具封面失效、只有计划中的条目；
 * 空路线图项目没有任何条目；Alpha 没有路线图但有正式发布。
 */
export const PROJECTS_FIXTURE = [
	{
		...ROADMAP_PROJECT,
		docs_url: "/projects/roadmap-empty",
		image_url: "/assets/contract-cover.png",
		created_at: "2026-08-01T00:00:00Z",
		roadmap: summarize(
			ROADMAP_FIXTURE.progress,
			ROADMAP_ITEMS.filter((item) => item.stage === "in_progress").map((item) => ({
				id: item.id,
				number: item.number,
				title: item.title,
				completion_date: null,
			})),
			{
				id: ROADMAP_ITEMS[5].id,
				number: ROADMAP_ITEMS[5].number,
				title: ROADMAP_ITEMS[5].title,
				completion_date: ROADMAP_ITEMS[5].completion_date,
			},
		),
	},
	{
		id: "40000000-0000-0000-0000-000000000003",
		title: "Zeta 工具",
		slug: "zeta-tool",
		description: "封面失效的项目，只有计划中的条目。",
		url: "",
		github_url: "",
		status: "archived",
		docs_url: "",
		image_url: "/uploads/missing-cover.png",
		tech_stack: ["TypeScript"],
		sort_order: 2,
		created_at: "2026-09-01T00:00:00Z",
		roadmap: summarize({ planned: 2, in_progress: 0, completed: 0, total: 2, percent: 0 }, [], null),
	},
	{
		...ROADMAP_EMPTY.project,
		status: "archived",
		image_url: "",
		sort_order: 3,
		created_at: "2026-07-01T00:00:00Z",
		roadmap: summarize({ planned: 0, in_progress: 0, completed: 0, total: 0, percent: 0 }, [], null),
	},
	{
		id: "40000000-0000-0000-0000-000000000004",
		title: "Alpha 无摘要",
		slug: "alpha",
		description: "后端没有附带路线图摘要的项目。",
		url: "",
		github_url: "https://github.com/violet-contract/alpha",
		status: "stable",
		docs_url: "https://example.com/alpha/docs",
		image_url: "",
		tech_stack: [],
		sort_order: 4,
		created_at: "2026-10-01T00:00:00Z",
		release: {
			tag: "v1.4.0",
			published_at: "2026-10-29T08:00:00Z",
			count: 12,
			html_url: "https://github.com/violet-contract/alpha/releases/tag/v1.4.0",
		},
	},
];

const JOURNAL_COMMITS = Array.from({ length: 8 }, (_, index) => {
	const sha = (index + 1).toString(16).padStart(40, "0");
	return {
		sha,
		title: `feat: 第 ${index + 1} 条契约提交`,
		url: `https://github.com/VOD-Studio/violet/commit/${sha}`,
		occurred_at: "2026-08-11T09:00:00Z",
	};
});
const JOURNAL_DAY = {
	day: "2026-08-11",
	project: { id: ROADMAP_PROJECT.id, title: ROADMAP_PROJECT.title, slug: ROADMAP_PROJECT.slug },
	first_at: "2026-08-11T08:00:00Z",
	last_at: "2026-08-11T09:00:00Z",
	commit_count: JOURNAL_COMMITS.length,
	release_count: 1,
	summary: "进展契约版本",
	commits: JOURNAL_COMMITS.slice(0, 6),
	releases: [{
		tag: "v2.0.0",
		title: "进展契约版本",
		url: "https://github.com/VOD-Studio/violet/releases/tag/v2.0.0",
		occurred_at: "2026-08-11T08:00:00Z",
	}],
};

/** 实时状态未公开或无人在线时的应答：顶栏不显示活动。 */
const NO_PRESENCE = { generated_at: "2026-10-01T00:00:00Z", devices: [] };

/** 批注契约：contract-rich-code 首段带一条划线批注，可回复、可再发段评。 */
const ANNOTATION_TEXT = "增强加载失败时，这段正文始终保留。";
const ANNOTATION_BLOCK_ID = createHash("sha256").update(ANNOTATION_TEXT).digest("hex").slice(0, 8);
const CODE_POST_ID = "10000000-0000-0000-0000-000000000011";
const ANNOTATION_COMMENT = {
	id: "51000000-0000-0000-0000-000000000001",
	post_id: CODE_POST_ID,
	depth: 0,
	author_name: "契约读者",
	avatar_url: "",
	body: "这段原文被划线批注。",
	pictures: [],
	is_author: false,
	anchor: {
		block_id: ANNOTATION_BLOCK_ID,
		start_offset: 0,
		end_offset: 6,
		selected_text: ANNOTATION_TEXT.slice(0, 6),
		block_text_hash: ANNOTATION_BLOCK_ID,
	},
	status: "approved",
	created_at: "2026-11-01T10:00:00Z",
	replies: [],
	replies_total: 0,
};
/** 批注摘要按块聚合；提交新的顶层批注后计数增加，划线（划线节点）会被整体重建。 */
const annotationSummary = () => [
	{
		block_id: ANNOTATION_BLOCK_ID,
		count: 1 + postedAnnotations,
		authors: [
			{ name: "契约读者", is_ai: false, count: 1 },
			...(postedAnnotations > 0
				? [{ name: "契约管理员", is_ai: false, count: postedAnnotations }]
				: []),
		],
		ranges: [
			{ start: 0, end: 6, is_ai: false, author_name: "契约读者", is_author: false },
			...(postedAnnotations > 0
				? [
					{
						start: 8,
						end: 12,
						is_ai: false,
						author_name: "契约管理员",
						is_author: false,
					},
				]
				: []),
		],
	},
];

/** 本进程内提交过的顶层批注数；批注摘要随之变化，模拟后端聚合更新。 */
let postedAnnotations = 0;

export const SCROLL_TWEET_ID = "60000000-0000-4000-8000-000000000001";
const scrollAuthor = { id: "tweet-author", username: "scroll-reader", avatar_url: "", display_name: "" };
const scrollDate = "2026-11-01T08:00:00Z";
const scrollComments = Array.from({ length: 8 }, (_, i) => ({
	id: `scroll-comment-${i + 1}`,
	tweet_id: SCROLL_TWEET_ID,
	author: scrollAuthor,
	body: `滚动验收评论 ${i + 1}`,
	pictures: [],
	depth: 0,
	replies_count: 0,
	created_at: scrollDate,
}));
const scrollTweet = {
	id: SCROLL_TWEET_ID,
	author: scrollAuthor,
	content: "一条有长图和评论的推文",
	images: [{ url: "/assets/contract-image.png", width: 360, height: 960 }],
	like_count: 0,
	is_liked: false,
	comment_count: scrollComments.length,
	quote_count: 6,
	view_count: 1,
	created_at: scrollDate,
	link_cards: [],
};
const scrollTweetContext = {
	author: {
		...scrollAuthor,
		bio: "记录散步路上遇见的树影、光线、天气，也拍下走过的地方。".repeat(5),
		tweet_count: 7,
		received_like_count: 0,
	},
	quotes: Array.from({ length: 6 }, (_, i) => ({
		id: `scroll-quote-${i + 1}`,
		author: scrollAuthor,
		content: `引用 ${i + 1}：`.concat("沿着河边向下走，读到最后一段时仍想看到写下这条推文的人。".repeat(2)),
		created_at: scrollDate,
	})),
};
const scrollTweetPath = `/api/v1/tweets/${SCROLL_TWEET_ID}`;

function handleScrollTweet(method, pathname) {
	switch (`${method} ${pathname.slice(scrollTweetPath.length)}`) {
		case "GET ":
			return { status: 200, body: envelope(scrollTweet) };
		case "GET /context":
			return { status: 200, body: envelope(scrollTweetContext) };
		case "GET /comments":
			return { status: 200, body: paged(scrollComments, 10) };
		case "POST /comments/reactions/batch":
			return { status: 200, body: envelope([]) };
		case "POST /views":
			return { status: 200, body: envelope({ view_count: scrollTweet.view_count }) };
		default:
			return { status: 404, body: JSON.stringify({ error: "NOT_FOUND" }) };
	}
}


/** 与后端 envelope 语义一致的路由表；浏览器侧 page.route 复用同一份数据。
 * cookie 含 contract_admin=1 时按已登录 root 应答会话与后台数据（工具方言契约用）。 */
export function handle(method, pathname, search, cookie = "", rawBody = "") {
	const params = new URLSearchParams(search || "");
	const isAdminActor = /(?:^|;\s*)contract_admin=1(?:;|$)/.test(cookie);
	if (pathname === scrollTweetPath || pathname.startsWith(`${scrollTweetPath}/`)) {
		return handleScrollTweet(method, pathname);
	}
	if (
		method === "POST" &&
		pathname === `/api/v1/posts/${CODE_POST_ID}/comments`
	) {
		// 回执按已登录直发处理：approved 立即可见，回复带线程信息供乐观更新
		const body = JSON.parse(rawBody || "{}");
		if (!body.parent_id) postedAnnotations += 1;
		return {
			status: 200,
			body: envelope({
				id: `52000000-0000-0000-0000-${String(Math.floor(Math.random() * 1e12)).padStart(12, "0")}`,
				post_id: CODE_POST_ID,
				parent_id: body.parent_id,
				thread_root_id: body.parent_id,
				depth: body.parent_id ? 1 : 0,
				author_name: "契约管理员",
				avatar_url: "",
				body: body.body,
				pictures: [],
				is_author: false,
				anchor: body.anchor,
				status: "approved",
				created_at: new Date().toISOString(),
				replies: [],
				replies_total: 0,
			}),
		};
	}
	if (
		method === "POST" &&
		RICH_CONTENT_POSTS.some((post) => pathname === `/api/v1/posts/${post.id}/view`)
	) {
		return { status: 200, body: envelope(null) };
	}
	if (method !== "GET") return { status: 405, body: JSON.stringify({ error: "METHOD_NOT_ALLOWED" }) };
	if (pathname === "/api/v1/emojis") return { status: 200, body: envelope([]) };
	if (pathname === "/api/v1/site-identity") return { status: 200, body: envelope(SITE_IDENTITY) };
	if (pathname === "/api/v1/music/playback") return { status: 200, body: envelope({ mode: "anonymous" }) };
	if (pathname === "/api/v1/music/playlists") return { status: 200, body: envelope([]) };
	if (pathname === "/api/v1/publications") {
		const limit = Number(params.get("limit") || 5);
		const kind = params.get("kind");
		const items = PUBLICATIONS.filter((item) => !kind || item.kind === kind);
		return { status: 200, body: paged(items.slice(0, limit), limit) };
	}
	if (pathname === "/api/v1/posts/search") {
		const posts = BROWSE_POSTS.filter((post) => post.title.includes(params.get("q") ?? ""));
		return { status: 200, body: browsePage(posts, params) };
	}
	if (pathname === "/api/v1/tweets/search") {
		const tweets = [scrollTweet].filter((tweet) => tweet.content.includes(params.get("q") ?? ""));
		return { status: 200, body: browsePage(tweets, params) };
	}
	if (pathname === "/api/v1/galleries/search") {
		const galleries = [CONTRACT_GALLERY].filter((gallery) => gallery.title.includes(params.get("q") ?? ""));
		return { status: 200, body: envelope(galleries) };
	}
	if (pathname === "/api/v1/posts") {
		return { status: 200, body: browsePage(BROWSE_POSTS.filter((post) => matchesBrowse(post, params)), params) };
	}
	if (pathname === "/api/v1/posts/filters/tags") {
		const source = new URLSearchParams(params);
		source.delete("tag");
		const posts = BROWSE_POSTS.filter((post) => matchesBrowse(post, source));
		return {
			status: 200, body: envelope([{ slug: "contract", name: "契约" }, { slug: "go", name: "Go" }, { slug: "1e3", name: "1e3" }, { slug: "null", name: "null" }].map((tag) => ({
				...tag, count: posts.filter((post) => post.tags.includes(tag.name)).length,
			})).filter((tag) => tag.count > 0))
		};
	}
	if (pathname === "/api/v1/posts/archive") {
		const counts = new Map();
		for (const post of BROWSE_POSTS.filter((post) => matchesBrowse(post, params))) {
			const month = post.published_at.slice(0, 7);
			counts.set(month, (counts.get(month) ?? 0) + 1);
		}
		const months = [...counts].map(([month, count]) => ({
			year: Number(month.slice(0, 4)), month: Number(month.slice(5)), count,
		}));
		return { status: 200, body: envelope({ years: [...new Set(months.map(({ year }) => year))], months }) };
	}
	if (/^\/api\/v1\/posts\/archive\/\d{4}$/.test(pathname)) {
		const year = Number(pathname.split("/").at(-1));
		const items = BROWSE_POSTS
			.filter((post) => Number(post.published_at.slice(0, 4)) === year && matchesBrowse(post, params))
			.map(({ id, slug, title, excerpt, cover_image, tags, published_at }) => ({
				id, slug, title, excerpt, cover_image, tags, published_at,
			}));
		return { status: 200, body: envelope({ year, count: items.length, items }) };
	}
	if (pathname === "/api/v1/series") {
		const books = [CONTRACT_SERIES, RICH_CONTENT_SERIES].filter((book) => book.root_chapters.some((chapter) => {
			const post = [...BROWSE_POSTS, ...RICH_CONTENT_POSTS].find((candidate) => candidate.slug === chapter.slug);
			return post && matchesBrowse(post, params);
		}));
		return { status: 200, body: browsePage(books, params) };
	}
	if (pathname === "/api/v1/posts/contract-post-1") {
		return { status: 200, body: envelope(CONTRACT_POST) };
	}
	const browsePost = BROWSE_POSTS.find((post) => pathname === `/api/v1/posts/${post.slug}`);
	if (browsePost) return { status: 200, body: envelope(browsePost) };
	const richContentPost = RICH_CONTENT_POSTS.find(
		(post) => pathname === `/api/v1/posts/${post.slug}`,
	);
	if (richContentPost) return { status: 200, body: envelope(richContentPost) };
	if (pathname === `/api/v1/posts/${CODE_POST_ID}/annotations/summary`) {
		return { status: 200, body: envelope(annotationSummary()) };
	}
	if (
		RICH_CONTENT_POSTS.some(
			(post) => pathname === `/api/v1/posts/${post.id}/annotations/summary`,
		)
	) {
		return { status: 200, body: envelope([]) };
	}
	if (
		pathname === `/api/v1/posts/${CODE_POST_ID}/comments` &&
		params.get("type") === "annotation" &&
		params.get("block_id") === ANNOTATION_BLOCK_ID
	) {
		return { status: 200, body: paged([ANNOTATION_COMMENT], Number(params.get("limit") || 20)) };
	}
	if (
		RICH_CONTENT_POSTS.some((post) => pathname === `/api/v1/posts/${post.id}/comments`)
	) {
		return { status: 200, body: paged([], Number(params.get("limit") || 20)) };
	}
	const richChapterIndex = RICH_CONTENT_SERIES.root_chapters.findIndex(
		(chapter) => pathname === `/api/v1/series/context/${chapter.slug}`,
	);
	if (richChapterIndex >= 0) {
		const navigation = (chapter) =>
			chapter ? { slug: chapter.slug, title: chapter.title } : null;
		return {
			status: 200,
			body: envelope({
				series: { slug: RICH_CONTENT_SERIES.slug, title: RICH_CONTENT_SERIES.title },
				chapter_no: richChapterIndex + 1,
				total_chapters: RICH_CONTENT_SERIES.chapter_count,
				prev_chapter: navigation(RICH_CONTENT_SERIES.root_chapters[richChapterIndex - 1]),
				next_chapter: navigation(RICH_CONTENT_SERIES.root_chapters[richChapterIndex + 1]),
			}),
		};
	}
	if (
		RICH_CONTENT_POSTS.some(
			(post) => pathname === `/api/v1/series/context/${post.slug}`,
		)
	) {
		return { status: 200, body: envelope(null) };
	}
	if (
		pathname === `/api/v1/posts/${CONTRACT_POST.id}/annotations/summary` ||
		pathname === `/api/v1/posts/${ROADMAP_EMBED_POST.id}/annotations/summary` ||
		pathname === `/api/v1/posts/${ROADMAP_CANVAS_POST.id}/annotations/summary`
	) {
		return { status: 200, body: envelope([]) };
	}
	if (pathname === "/api/v1/series/context/contract-post-1") {
		return { status: 200, body: envelope(null) };
	}
	if (pathname === "/api/v1/journal") {
		const tag = params.get("tag");
		const type = params.get("type");
		const project = params.get("project_id");
		const showProgress = !tag && (!type || type === "progress");
		const entries = [];
		if (showProgress && (!project || project === JOURNAL_DAY.project.id)) {
			entries.push({ kind: "progress", progress: JOURNAL_DAY });
		}
		if ((!type || type === CONTRACT_NOTE.type) && !project && (!tag || CONTRACT_NOTE.tags.includes(tag))) {
			entries.push({ kind: "note", note: CONTRACT_NOTE });
		}
		return {
			status: 200,
			body: envelope({
				entries,
				next_cursor: null,
				progress: showProgress
					? { state: "stale", reason: "failed", last_synced_at: JOURNAL_DAY.last_at }
					: null,
			}),
		};
	}
	if (pathname === "/api/v1/journal/growth") {
		return {
			status: 200,
			body: envelope({
				today: "2026-08-19",
				elapsed_days: 1326,
				history_complete: true,
				first_commit: {
					sha: "1234567",
					title: "种下花园",
					url: "https://github.com/VOD-Studio/violet/commit/1234567",
					occurred_at: "2022-12-31T16:00:00Z",
				},
				weeks: [
					{ start: "2022-12-26", commit_count: 1 },
					{ start: "2026-08-03", commit_count: 17 },
					{ start: "2026-08-10", commit_count: 8 },
				],
				releases: JOURNAL_DAY.releases,
				health: { state: "ready", reason: null, last_synced_at: JOURNAL_DAY.last_at },
			}),
		};
	}
	if (pathname === `/api/v1/journal/progress/${JOURNAL_DAY.project.id}/${JOURNAL_DAY.day}`) {
		return { status: 200, body: envelope({ ...JOURNAL_DAY, commits: JOURNAL_COMMITS }) };
	}
	if (pathname === "/api/v1/notes") {
		const tag = params.get("tag");
		const type = params.get("type");
		const project = params.get("project_id");
		const limit = Number(params.get("limit") || 24);
		const notes = PUBLISHED_NOTES.filter(
			(note) =>
				(!tag || note.tags.includes(tag)) &&
				(!type || note.type === type) &&
				(!project || note.project?.id === project),
		);
		return { status: 200, body: paged(notes.slice(0, limit), limit) };
	}
	if (pathname.startsWith("/api/v1/notes/")) {
		const note = PUBLISHED_NOTES.find((note) => pathname === `/api/v1/notes/${note.id}`);
		if (note) {
			return { status: 200, body: envelope(note) };
		}
	}
	if (pathname === "/api/v1/series/contract-rich-series") {
		return { status: 200, body: envelope(RICH_CONTENT_SERIES) };
	}
	if (pathname === "/api/v1/series/contract-series") {
		return { status: 200, body: envelope(CONTRACT_SERIES) };
	}
	if (pathname === "/api/v1/auth/session") {
		if (!isAdminActor) {
			return { status: 401, body: JSON.stringify({ error: "UNAUTHORIZED", message: "未登录" }) };
		}
		return {
			status: 200,
			body: envelope({
				user_id: "30000000-0000-0000-0000-000000000001",
				role: "root",
				email: "contract@local",
				is_root: true,
			}),
		};
	}
	if (pathname === "/api/v1/auth/me") {
		if (!isAdminActor) {
			return { status: 401, body: JSON.stringify({ error: "UNAUTHORIZED", message: "未登录" }) };
		}
		return { status: 200, body: envelope(ADMIN_USER) };
	}
	if (pathname === "/api/v1/admin/stats") {
		return { status: 200, body: envelope(ADMIN_STATS) };
	}
	if (pathname === "/api/v1/admin/stats/navigation") {
		return { status: 200, body: envelope({ counts: {}, pending: {} }) };
	}
	if (pathname === "/api/v1/admin/stats/views") {
		return { status: 200, body: envelope(ADMIN_VIEW_TRENDS) };
	}
	if (pathname === "/api/v1/admin/logs") {
		return { status: 200, body: paged([], 20) };
	}
	if (pathname === "/api/v1/persona") return { status: 200, body: envelope(null) };
	if (pathname === "/api/v1/tweets") {
		const limit = Number(params.get("limit") || 20);
		return { status: 200, body: paged([scrollTweet], limit) };
	}
	if (pathname === "/api/v1/settings") {
		return {
			status: 200,
			body: envelope({
				site_name: "Violet",
				github_username: "contract",
				profile_role: "缓存接管契约作者",
				avatar_url: "",
				google_login_enabled: true,
				github_login_enabled: true,
				google_client_id: "contract-google-client",
				github_client_id: "contract-github-client",
				tagline: "",
				about_config: {
					sections: [{ id: "bio", enabled: true }, { id: "changelog", enabled: true }],
				},
			}),
		};
	}
	if (pathname === "/api/v1/announcements") return { status: 200, body: envelope([]) };
	if (pathname === "/api/v1/projects") return { status: 200, body: envelope(PROJECTS_FIXTURE) };
	if (pathname === `/api/v1/posts/${ROADMAP_CANVAS_POST.slug}`)
		return { status: 200, body: envelope(ROADMAP_CANVAS_POST) };
	if (pathname === `/api/v1/posts/${ROADMAP_EMBED_POST.slug}`)
		return { status: 200, body: envelope(ROADMAP_EMBED_POST) };
	const roadmap = /^\/api\/v1\/projects\/by-slug\/([^/]+)\/roadmap$/.exec(pathname);
	if (roadmap) {
		const detail = ROADMAPS[decodeURIComponent(roadmap[1])];
		return detail
			? { status: 200, body: envelope(detail) }
			: { status: 404, body: JSON.stringify({ error: "NOT_FOUND", message: "项目不存在" }) };
	}
	if (pathname === "/api/v1/gallery-summary") {
		return {
			status: 200,
			body: envelope({ album_count: 1, image_count: CONTRACT_GALLERY.items.length }),
		};
	}
	if (pathname === "/api/v1/galleries") {
		const limit = Number(params.get("limit") || 12);
		return { status: 200, body: paged([CONTRACT_GALLERY], limit) };
	}
	if (pathname === "/api/v1/galleries/contract-gallery") {
		return { status: 200, body: envelope(CONTRACT_GALLERY) };
	}
	if (pathname === "/api/v1/window")
		return {
			status: 200,
			body: envelope({
				enabled: false,
				city: "",
				timezone: "",
				condition: "",
				is_day: true,
				temperature_c: null,
				observed_at: "",
				photo_slot: "clear",
				photo: "",
			}),
		};
	// 没有启用 MofuBot 的站点
	if (pathname === "/api/v1/mofubot") return { status: 200, body: envelope(null) };
	if (pathname === "/api/v1/presence") return { status: 200, body: envelope(NO_PRESENCE) };
	if (pathname === "/api/v1/presence/stream") {
		// route.fetch 要等响应结束，所以推一条快照就收尾；retry 拉长，用例期间不重连。
		return {
			status: 200,
			contentType: "text/event-stream",
			body: `retry: 3600000\nevent: presence\ndata: ${JSON.stringify(NO_PRESENCE)}\n\n`,
		};
	}
	return { status: 404, body: JSON.stringify({ error: "NOT_FOUND", message: pathname }) };
}

