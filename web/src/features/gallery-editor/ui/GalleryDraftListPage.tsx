import type {
	GalleryStatus,
	GallerySummary,
	GalleryVisibility,
} from "@entities/gallery/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import { usePagedQuery } from "@features/admin-shared/ui/data-table";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useCreateGalleryDraft, useDeleteGallery } from "@features/gallery-editor/api/mutations";
import { useAdminGalleries } from "@features/gallery-editor/api/queries";
import { GALLERY_STATUS_LABELS } from "@features/gallery-editor/model/status";
import { formatDate } from "@shared/lib/date";
import { useNavigate } from "@tanstack/react-router";
import {
	Badge,
	type BadgeProps,
	Button,
	ConfirmDialog,
	Empty,
	iconProps,
	Pagination,
	SearchInput,
	Segmented,
	Skeleton,
} from "@violet/ui";
import { ImageIcon, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

/** 图集状态对应的徽章色调：有未发布修改需要关注，已撤回视为停用。 */
const GALLERY_STATUS_TONES: Record<GalleryStatus, NonNullable<BadgeProps["tone"]>> = {
	draft: "neutral",
	published: "ok",
	modified: "warning",
	unpublished: "off",
};

type VisibilityFilter = "all" | GalleryVisibility;

const PAGE_SIZE = 24;

/** 各筛选项的数量：只取总数，limit 1 不拉整页数据。 */
function useVisibilityCount(author: string, visibility?: GalleryVisibility) {
	const { data } = useAdminGalleries({
		author: author || undefined,
		visibility,
		page: 1,
		limit: 1,
	});
	return data?.pagination?.total;
}

function galleryTitle(row: GallerySummary): string {
	return row.title || `未命名图集 ${row.id.slice(0, 8)}`;
}

/**
 * 图集管理：按「全部／公开中／未公开」筛选的相册卡网格。
 *
 * 卡片上方是工作稿首图（空册给空封面），下方名称、工作状态、张数与更新日期；整卡进入编辑。
 * 「公开中」指当前有公开版本，「未公开」指工作稿或已撤回，都不等于私密相册。
 * 页尾的新建卡与右上的「新建图集」走同一个创建流程。保留按作者用户名查找。
 */
export function GalleryDraftListPage() {
	const navigate = useNavigate();
	const canManage = useHasPermission("gallery:manage");
	const { data: me } = useMe();
	const [author, setAuthor] = useState("");
	const [visibility, setVisibility] = useState<VisibilityFilter>("all");
	const [deleting, setDeleting] = useState<GallerySummary | null>(null);

	const createDraft = useCreateGalleryDraft();
	const deleteGallery = useDeleteGallery(deleting?.id ?? "", deleting?.slug ?? null);

	const { data, isLoading, error, refetch, page, pageSize, setPage } = usePagedQuery(
		useAdminGalleries,
		{
			author: author || undefined,
			visibility: visibility === "all" ? undefined : visibility,
		},
		{ initialPageSize: PAGE_SIZE },
	);
	const counts = {
		all: useVisibilityCount(author),
		public: useVisibilityCount(author, "public"),
		private: useVisibilityCount(author, "private"),
	};

	const rows = data?.data ?? [];
	const total = data?.pagination?.total ?? 0;
	const totalPages = Math.max(1, Math.ceil(total / pageSize));
	const totalKnown = data?.pagination?.total !== undefined;
	// 删掉最后一页的最后一项后总页数会变少，页码跟着收回，否则停在空页且分页器消失。
	useEffect(() => {
		if (totalKnown && page > totalPages) setPage(totalPages);
	}, [totalKnown, page, totalPages, setPage]);

	const openDraft = (id: string) => {
		void navigate({ to: "/admin/galleries/$id", params: { id } });
	};

	const handleCreate = async () => {
		try {
			const created = await createDraft.mutateAsync();
			await navigate({ to: "/admin/galleries/$id", params: { id: created.id } });
		} catch (createError) {
			toast.error(createError instanceof Error ? createError.message : "新建图集失败");
		}
	};

	const handleConfirmDelete = async () => {
		if (!deleting) return;
		try {
			await deleteGallery.mutateAsync({ expected_version: deleting.version });
			toast.success("图集已删除");
			setDeleting(null);
		} catch (deleteError) {
			toast.error(deleteError instanceof Error ? deleteError.message : "删除失败");
		}
	};

	const label = (text: string, count: number | undefined) =>
		count === undefined ? text : `${text} ${count}`;

	let body: React.ReactNode;
	if (isLoading) {
		body = (
			<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
				{["a", "b", "c", "d"].map((k) => (
					<Skeleton key={k} className="aspect-[4/5] rounded-xl" />
				))}
			</div>
		);
	} else if (error) {
		body = (
			<Empty
				title="图集加载失败"
				description={error.message}
				action={
					<Button variant="outline" size="sm" onClick={() => void refetch()}>
						重试
					</Button>
				}
			/>
		);
	} else if (rows.length === 0 && !canManage) {
		body = <Empty title="没有匹配的图集" description="换个筛选条件试试。" />;
	} else {
		body = (
			<>
				<ul
					aria-label="图集"
					className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
				>
					{rows.map((row) => (
						<li key={row.id} className="relative">
							<button
								type="button"
								className="group flex w-full flex-col overflow-hidden rounded-xl border text-left transition-colors hover:border-selected-foreground focus-visible:outline-2"
								onClick={() => openDraft(row.id)}
								aria-label={`编辑图集 ${galleryTitle(row)}`}
							>
								{row.cover_thumbnail ? (
									<img
										src={row.cover_thumbnail}
										alt=""
										loading="lazy"
										className="aspect-[4/3] w-full bg-muted object-cover"
									/>
								) : (
									<span className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 bg-muted text-xs text-muted-foreground">
										<ImageIcon {...iconProps(20)} />
										还没有图片
									</span>
								)}
								<span className="flex min-w-0 flex-col gap-1 p-3">
									<span className="flex min-w-0 items-center gap-2">
										<span className="min-w-0 flex-1 truncate font-medium">
											{galleryTitle(row)}
										</span>
										<Badge
											tone={GALLERY_STATUS_TONES[row.status]}
											className="shrink-0"
										>
											{GALLERY_STATUS_LABELS[row.status]}
										</Badge>
									</span>
									<span className="text-xs text-muted-foreground">
										{row.item_count} 张 · 更新于 {formatDate(row.updated_at)}
									</span>
									<span className="truncate text-xs text-muted-foreground">
										{row.author_name || row.author_id.slice(0, 8)}
										{me?.id === row.author_id ? "（我）" : ""}
									</span>
								</span>
							</button>
							{canManage ? (
								<Button
									iconOnly
									variant="ghost"
									size="sm"
									className="absolute right-2 top-2 bg-background/80 text-destructive backdrop-blur-sm hover:text-destructive"
									aria-label={`删除图集 ${galleryTitle(row)}`}
									onClick={() => setDeleting(row)}
								>
									<Trash2 {...iconProps(14)} />
								</Button>
							) : null}
						</li>
					))}
					{canManage ? (
						<li>
							<button
								type="button"
								disabled={createDraft.isPending}
								className="flex h-full min-h-48 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-selected-foreground hover:text-foreground disabled:opacity-60"
								onClick={() => void handleCreate()}
							>
								<Plus {...iconProps(20)} />
								新建图集
							</button>
						</li>
					) : null}
				</ul>
				{rows.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						没有匹配的图集，换个筛选条件试试。
					</p>
				) : null}
				{totalPages > 1 ? (
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				) : null}
			</>
		);
	}

	return (
		<PageShell
			title="图集"
			description="每个图集是一份工作稿：改动先存在后台，发布后公开页才更新。"
			action={
				canManage ? (
					<Button
						size="sm"
						disabled={createDraft.isPending}
						loading={createDraft.isPending}
						leftIcon={<Plus className="size-4" />}
						onClick={() => void handleCreate()}
					>
						新建图集
					</Button>
				) : null
			}
			sticky={
				<div className="flex flex-wrap items-center gap-3 pt-1">
					<Segmented
						value={visibility}
						onValueChange={(value) => {
							setVisibility(value as VisibilityFilter);
							setPage(1);
						}}
						segments={[
							{ value: "all", label: label("全部", counts.all) },
							{
								value: "public",
								label: label("公开中", counts.public),
								title: "有公开版本：已发布，或已发布但有未发布的修改",
							},
							{
								value: "private",
								label: label("未公开", counts.private),
								title: "没有公开版本：从未发布的工作稿，或已撤回",
							},
						]}
					/>
					<div className="min-w-50 max-w-72 flex-1">
						<SearchInput
							aria-label="按作者用户名筛选图集"
							controlSize="sm"
							defaultValue=""
							placeholder="按作者用户名筛选..."
							onSearch={(value) => {
								setAuthor(value.trim());
								setPage(1);
							}}
						/>
					</div>
				</div>
			}
		>
			{body}

			<ConfirmDialog
				open={deleting !== null}
				onOpenChange={(open: boolean) => {
					if (!open) setDeleting(null);
				}}
				onConfirm={() => void handleConfirmDelete()}
				title="确认删除图集"
				description={`确定要删除图集「${deleting ? galleryTitle(deleting) : ""}」吗？工作稿和公开版本都会删除，不可恢复。只想让公开页下线的话，在编辑页撤回就够了。`}
				confirmLabel="删除"
				loading={deleteGallery.isPending}
			/>
		</PageShell>
	);
}
