import { z } from "zod";

function isHttpUrl(raw: string): boolean {
	try {
		const parsed = new URL(raw);
		return (
			(parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host.length > 0
		);
	} catch {
		return false;
	}
}

/** 文章编辑器表单校验；slug 仅校验非空，格式由 slugify 保证，且允许中文 slug。 */
export const postSchema = z
	.object({
		/** 标题，必填 */
		title: z.string().min(1, "请填写标题"),
		/** slug，必填，格式由 slugify 保证 */
		slug: z.string().min(1, "请填写 slug"),
		/**
		 * 正文 HTML 字符串。
		 *
		 * 编辑器 value 契约为 HTML，保留颜色/对齐等 inline 样式；后端字段仍称 content_html。
		 */
		content_html: z.string(),
		/** 摘要 */
		excerpt: z.string(),
		/** 封面图 URL */
		cover_image: z.string(),
		/** SEO 标题 */
		seo_title: z.string(),
		/** SEO 描述 */
		seo_description: z.string(),
		/** 标签名列表 */
		tags: z.array(z.string()),
		/** 来源：原创或转载 */
		source: z.enum(["original", "repost"]),
		/** 转载原文地址；仅 source=repost 时生效 */
		canonical_url: z.string(),
		/** 是否精选置顶 */
		is_featured: z.boolean(),
		/** 是否在正文末尾显示作者签名 */
		show_signature: z.boolean(),
		/** 是否允许自由评论 */
		allow_comments: z.boolean(),
		/** 是否允许划线批注 */
		allow_annotations: z.boolean(),
	})
	.superRefine((data, ctx) => {
		if (data.source === "repost") {
			const trimmed = data.canonical_url.trim();
			if (!trimmed || !isHttpUrl(trimmed)) {
				ctx.addIssue({
					code: "custom",
					path: ["canonical_url"],
					message: "请填写有效的 http(s) 原文地址",
				});
			}
		}
	});

/** PostForm - 文章表单类型，由 schema 推导 */
export type PostForm = z.infer<typeof postSchema>;
