import { useConvertNoteToPostDraft } from "@features/admin-notes/api/mutations";
import { useNotePostDraft } from "@features/admin-notes/api/queries";
import type { NotePostDraft } from "@features/admin-notes/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button, iconProps, Label } from "@violet/ui";
import { FileOutput } from "lucide-react";
import { toast } from "sonner";

const POST_STATUS_LABEL: Record<NotePostDraft["status"], string> = {
	draft: "草稿",
	scheduled: "定时发布",
	published: "已发布",
	archived: "已归档",
};

function describe(post: NotePostDraft): string {
	return post.trashed ? "在回收站" : POST_STATUS_LABEL[post.status];
}

/** {@link NotePostDraftCard} 的属性。 */
export interface NotePostDraftCardProps {
	noteId: string;
	/** 编辑器里还有没保存的改动；转换按已保存的内容进行 */
	dirty: boolean;
}

/**
 * 侧栏「转为文章」：一条手记只转出一篇文章。已转出时显示那篇文章的当前状态与入口，
 * 否则按已保存的内容新建草稿并跳到写作工作台。
 */
export function NotePostDraftCard({ noteId, dirty }: NotePostDraftCardProps) {
	const navigate = useNavigate();
	const canCreatePost = useHasPermission("post:create");
	// 文章编辑页要 post:view 才读得到；没有时不跳转、不给链接，只说明草稿已建好。
	const canViewPost = useHasPermission("post:view");
	const { data: existing, isLoading } = useNotePostDraft(noteId);
	const convert = useConvertNoteToPostDraft(noteId);

	const handleConvert = () => {
		convert.mutate(undefined, {
			onSuccess: ({ post, created }) => {
				if (created) {
					if (canViewPost) {
						toast.success("已转为文章草稿");
						void navigate({ to: "/admin/posts/$id", params: { id: post.post_id } });
					} else {
						toast.success("已转为文章草稿，可以请有文章查看权限的人继续编辑");
					}
					return;
				}
				toast.info(`这条手记已转出过「${post.title}」（${describe(post)}），没有重复创建`);
			},
			onError: (error) => toast.error(error instanceof Error ? error.message : "转换失败"),
		});
	};

	if (isLoading || (!existing && !canCreatePost)) return null;

	return (
		<div className="border-edge-hairline bg-background rounded-lg border p-4 shadow-2xs">
			<Label className="mb-2 flex items-center gap-1.5 font-medium">
				<FileOutput {...iconProps(14, "text-muted-foreground")} />
				转为文章
			</Label>
			{existing ? (
				<p className="text-xs text-muted-foreground">
					已转出{" "}
					{canViewPost ? (
						<Link
							to="/admin/posts/$id"
							params={{ id: existing.post_id }}
							className="font-medium text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						>
							{existing.title}
						</Link>
					) : (
						<span className="font-medium text-foreground">{existing.title}</span>
					)}
					，当前{describe(existing)}。原手记保持不变。
				</p>
			) : (
				<>
					<p className="mb-3 text-xs text-muted-foreground">
						正文和标签带到新的文章草稿，踩坑记录按现象、根因、修法、代码排成小节，原手记保持不变。
						{dirty ? "编辑器里还有改动没存，转换会用上次保存的版本。" : null}
					</p>
					<Button
						variant="outline"
						size="sm"
						className="w-full"
						loading={convert.isPending}
						onClick={handleConvert}
					>
						转为文章草稿
					</Button>
				</>
			)}
		</div>
	);
}
