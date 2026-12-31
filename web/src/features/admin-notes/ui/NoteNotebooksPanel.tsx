import {
	useCreateNotebook,
	useDeleteNotebook,
	useUpdateNotebook,
} from "@features/admin-notes/api/mutations";
import { useAdminNotebooks } from "@features/admin-notes/api/queries";
import type { AdminNotebook } from "@features/admin-notes/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	Button,
	Card,
	ConfirmDialog,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Field,
	Input,
	iconProps,
	Spinner,
	Textarea,
} from "@violet/ui";
import { BookOpen, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/**
 * 轻量笔记本管理面板：供后台新建、编辑、删除笔记本，不替代文章系列（Series）。
 * 删除笔记本仅解除笔记归属，不会删除其中的笔记。
 */
export function NoteNotebooksPanel() {
	const canManage = useHasPermission("note:manage");
	const { data: notebooks, isLoading, isError, refetch } = useAdminNotebooks();
	const createNotebook = useCreateNotebook();
	const updateNotebook = useUpdateNotebook();
	const deleteNotebook = useDeleteNotebook();

	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<AdminNotebook | null>(null);
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [deleting, setDeleting] = useState<AdminNotebook | null>(null);

	const openCreate = () => {
		setEditing(null);
		setTitle("");
		setDescription("");
		setDialogOpen(true);
	};

	const openEdit = (book: AdminNotebook) => {
		setEditing(book);
		setTitle(book.title);
		setDescription(book.description);
		setDialogOpen(true);
	};

	const saving = createNotebook.isPending || updateNotebook.isPending;

	const handleSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		const trimmedTitle = title.trim();
		if (!trimmedTitle) {
			toast.error("请输入笔记本名称");
			return;
		}
		try {
			if (editing) {
				await updateNotebook.mutateAsync({
					id: editing.id,
					title: trimmedTitle,
					description: description.trim(),
				});
				toast.success("笔记本已更新");
			} else {
				await createNotebook.mutateAsync({
					title: trimmedTitle,
					description: description.trim(),
				});
				toast.success("笔记本已创建");
			}
			setDialogOpen(false);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "保存失败");
		}
	};

	const handleDelete = async () => {
		if (!deleting) return;
		try {
			await deleteNotebook.mutateAsync(deleting.id);
			toast.success("笔记本已删除");
			setDeleting(null);
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "删除失败");
		}
	};

	return (
		<section aria-label="笔记本管理" className="flex min-h-0 flex-1 flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-xs text-muted-foreground">
					用轻量笔记本把同类随记、主题笔记和踩坑串成顺序阅读目录；不承载封面或独立书页。
				</p>
				{canManage ? (
					<Button size="sm" onClick={openCreate}>
						<Plus {...iconProps(14)} />
						新建笔记本
					</Button>
				) : null}
			</div>

			{isLoading ? (
				<div className="flex justify-center py-12">
					<Spinner aria-label="正在加载笔记本" />
				</div>
			) : isError ? (
				<div className="flex flex-col items-center gap-2 py-12 text-sm text-muted-foreground">
					<p>笔记本加载失败</p>
					<Button size="sm" variant="outline" onClick={() => void refetch()}>
						重试
					</Button>
				</div>
			) : !notebooks || notebooks.length === 0 ? (
				<Empty
					variant="plain"
					title="还没有笔记本"
					description="新建一个笔记本，把同一主题的笔记整理在一起"
					action={
						canManage ? (
							<Button size="sm" onClick={openCreate}>
								<Plus {...iconProps(14)} />
								新建笔记本
							</Button>
						) : undefined
					}
				/>
			) : (
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{notebooks.map((book) => (
						<Card key={book.id} className="flex flex-col gap-3 p-4">
							<div className="flex items-start justify-between gap-2">
								<div className="flex min-w-0 items-center gap-2">
									<BookOpen {...iconProps(16)} className="shrink-0 text-accent" />
									<h3 className="truncate text-sm font-semibold">{book.title}</h3>
								</div>
								<Badge tone="neutral" className="shrink-0 tabular-nums">
									{book.published_count}/{book.note_count} 篇
								</Badge>
							</div>
							{book.description ? (
								<p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
									{book.description}
								</p>
							) : (
								<p className="text-xs text-muted-foreground/60">暂无简介</p>
							)}
							<div className="mt-auto flex items-center justify-between gap-2 border-t border-edge-hairline pt-3">
								{book.published_count > 0 ? (
									<Link
										to="/notes/book/$id"
										params={{ id: book.id }}
										target="_blank"
										rel="noreferrer"
										className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
									>
										<ExternalLink {...iconProps(12)} />
										查看目录
									</Link>
								) : (
									<span className="text-xs text-muted-foreground/60">
										暂无公开笔记
									</span>
								)}
								{canManage ? (
									<div className="flex items-center gap-1">
										<Button
											size="sm"
											variant="ghost"
											iconOnly
											aria-label={`编辑笔记本：${book.title}`}
											title="编辑"
											onClick={() => openEdit(book)}
										>
											<Pencil {...iconProps(14)} />
										</Button>
										<Button
											size="sm"
											variant="ghost"
											iconOnly
											className="text-destructive hover:bg-destructive/10 hover:text-destructive"
											aria-label={`删除笔记本：${book.title}`}
											title="删除"
											onClick={() => setDeleting(book)}
										>
											<Trash2 {...iconProps(14)} />
										</Button>
									</div>
								) : null}
							</div>
						</Card>
					))}
				</div>
			)}

			<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
				<DialogContent>
					<form onSubmit={(event) => void handleSubmit(event)}>
						<DialogHeader>
							<DialogTitle>{editing ? "编辑笔记本" : "新建笔记本"}</DialogTitle>
							<DialogDescription>
								笔记本只用于归集与顺序阅读笔记，不替代正式文章系列。
							</DialogDescription>
						</DialogHeader>
						<DialogBody className="space-y-4">
							<Field label="名称">
								<Input
									value={title}
									onChange={(event) => setTitle(event.target.value)}
									placeholder="例如：Rust 学习笔记"
									maxLength={100}
									autoFocus
								/>
							</Field>
							<Field label="简介" optional>
								<Textarea
									rows={3}
									value={description}
									onChange={(event) => setDescription(event.target.value)}
									placeholder="一句话说明这本笔记收集的内容"
									maxLength={500}
								/>
							</Field>
						</DialogBody>
						<DialogFooter>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => setDialogOpen(false)}
							>
								取消
							</Button>
							<Button type="submit" size="sm" loading={saving}>
								{editing ? "保存" : "创建"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={Boolean(deleting)}
				onOpenChange={(open) => {
					if (!open) setDeleting(null);
				}}
				onConfirm={() => void handleDelete()}
				title="删除笔记本"
				description={`确定删除笔记本「${deleting?.title ?? ""}」吗？其中的笔记不会被删除，只会取消归属。`}
				confirmLabel="删除"
				loading={deleteNotebook.isPending}
			/>
		</section>
	);
}
