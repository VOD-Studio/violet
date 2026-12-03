import { PostEditor } from "@features/admin-posts/ui/PostEditor";
import { createFileRoute } from "@tanstack/react-router";

/**
 * /admin/posts/new - 新建文章（全屏编辑器）
 *
 * 复用 PostEditor 组件，不传 postId 即新建模式。
 * 贴合后台白底画布边缘，h-full + min-w-0 保持滚动与窄宽约束链。
 */
export const Route = createFileRoute("/admin/posts/new")({
	component: NewPostPage,
});

function NewPostPage() {
	return (
		<div className="h-full min-w-0">
			<PostEditor />
		</div>
	);
}
