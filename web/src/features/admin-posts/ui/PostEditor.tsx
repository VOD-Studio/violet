/**
 * PostEditor - 文章编辑器，新建与编辑共用
 *
 * 全屏沉浸式布局：顶栏 + 主区（标题/slug/RichTextEditor）+ 侧边栏。
 * 表单用 zod 校验 + react-hook-form；草稿自动存 localStorage。
 * 顶栏见 PostEditorToolbar，侧边栏见 PostEditorSidebar。
 */

import type { MediaFile } from "@entities/media/model/types";
import { MediaPicker } from "@entities/media/ui/MediaPicker";
import type { AdminPostListItem } from "@entities/post/api/admin-list";
import { adminPostKeys } from "@features/admin-posts/api/keys";
import {
	importPostUrl,
	slugifyPost,
	useCreatePost,
	useUpdatePost,
	useUpdatePostStatus,
} from "@features/admin-posts/api/mutations";
import { fetchAdminPost, useAdminPost } from "@features/admin-posts/api/queries";
import { type PostForm, postSchema } from "@features/admin-posts/model/schema";
import type { CreatePost, UpdatePostStatus } from "@features/admin-posts/model/types";
import { PostEditorSidebar } from "@features/admin-posts/ui/PostEditorSidebar";
import { PostEditorToolbar } from "@features/admin-posts/ui/PostEditorToolbar";
import { PostScheduleDialog } from "@features/admin-posts/ui/PostScheduleDialog";
import { PostVersionsSheet } from "@features/admin-posts/ui/PostVersionsSheet";
import { usePostEditorStore } from "@features/admin-posts/ui/post-editor-store";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	type ImportUrlMeta,
	type ImportUrlOpts,
	type ImportUrlResult,
	RichTextEditor,
	type RichTextEditorHandle,
} from "@features/editor";
import { zodResolver } from "@hookform/resolvers/zod";
import { formatDateTime } from "@shared/lib/date";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	Button,
	ConfirmDialog,
	Input,
	Sheet,
	SheetBody,
	SheetContent,
	SheetHeader,
	SheetTitle,
	useDebouncedCallback,
} from "@violet/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

export interface PostEditorProps {
	/** 编辑模式时传入文章 ID；新建模式传空 */
	postId?: string;
	/** 编辑模式：从列表页带过来的初始数据，用于骨架屏预填 */
	initialData?: AdminPostListItem;
}

const DRAFT_PREFIX = "post-draft:";

export function PostEditor({ postId, initialData }: PostEditorProps) {
	const navigate = useNavigate();
	const isEdit = !!postId;

	const { data: existing, isLoading, error: loadError, refetch } = useAdminPost(postId ?? "");
	const createPost = useCreatePost();
	const updatePost = useUpdatePost(postId ?? "");
	const updateStatus = useUpdatePostStatus();
	const { data: me } = useMe({ enabled: true });
	const canCreate = useHasPermission("post:create");
	const canUpdateOthers = useHasPermission("post:update");
	const canPublishOthers = useHasPermission("post:publish");
	const owner = !!me && existing?.author_id === me.id;
	const canSave = isEdit ? owner || canUpdateOthers : canCreate;
	const canPublish = canSave && (!isEdit || owner || canPublishOthers);
	const [scheduleOpen, setScheduleOpen] = useState(false);
	const scheduleOpener = useRef<HTMLButtonElement | null>(null);
	const invalidAfterSheetClose = useRef<"title" | "slug" | null>(null);
	const queryClient = useQueryClient();

	const editorRef = useRef<RichTextEditorHandle>(null);
	const initialized = useRef(false);
	const slugTouched = useRef(false);
	const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	// 标题输入后 debounce 调后端 slugify 接口预填 slug（中文走无声调全拼，
	// 保证产出符合 [a-z0-9-] 契约）。替代前端本地 slugify（保留 Unicode
	// 中文，与后端契约冲突）。用户手改 slug 后（slugTouched=true）不再跟随。
	const debouncedSlugify = useDebouncedCallback(
		(title: string) => {
			if (!title.trim()) return;
			void slugifyPost(title)
				.then((res) => {
					// 二次校验 slugTouched：防抖窗口内用户可能已手动改过 slug
					if (!slugTouched.current) {
						setValue("slug", res.slug);
					}
				})
				.catch(() => {
					// slugify 失败不打断输入，用户可手动填
				});
		},
		{ delay: 400 },
	);
	const [imagePickerOpen, setImagePickerOpen] = useState(false);
	const [versionsOpen, setVersionsOpen] = useState(false);
	const [resetOpen, setResetOpen] = useState(false);
	const zenMode = usePostEditorStore((s) => s.zenMode);
	const setZen = usePostEditorStore((s) => s.setZen);
	const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
	// 移动端文章设置的侧滑抽屉开关（桌面侧栏并排，不受影响）
	const [settingsOpen, setSettingsOpen] = useState(false);
	// 移动端编辑器可用高度有限，minHeight 调小避免内容区被 grid 行挤压裁剪
	const [editorMinHeight, setEditorMinHeight] = useState(400);
	useEffect(() => {
		if (typeof window === "undefined" || !window.matchMedia) return;
		const mq = window.matchMedia("(max-width: 1023px)");
		const update = () => setEditorMinHeight(mq.matches ? 180 : 400);
		update();
		mq.addEventListener("change", update);
		return () => mq.removeEventListener("change", update);
	}, []);

	const form = useForm<PostForm>({
		resolver: zodResolver(postSchema),
		defaultValues: {
			title: initialData?.title ?? "",
			slug: initialData?.slug ?? "",
			content_html: "",
			excerpt: initialData?.excerpt ?? "",
			cover_image: initialData?.cover_image ?? "",
			seo_title: "",
			seo_description: "",
			tags: initialData?.tags ?? [],
			is_featured: initialData?.is_featured ?? false,
			show_signature: false,
		},
	});
	const {
		register,
		handleSubmit,
		reset,
		control,
		setValue,
		getValues,
		formState: { errors },
	} = form;

	const slugValue = useWatch({ control, name: "slug" });
	// 新建模式固定用一个 key，避免随 slug 变化留下旧草稿；编辑模式按 postId 隔离
	const draftKey = isEdit ? `${DRAFT_PREFIX}edit:${postId}` : `${DRAFT_PREFIX}new`;

	const toggleZen = useCallback(() => {
		const next = !zenMode;
		if (next) setSidebarCollapsed(true);
		setZen(next);
	}, [zenMode, setZen]);

	useEffect(() => {
		if (!zenMode) return;
		const onKey = (e: KeyboardEvent) => {
			const tag = (e.target as HTMLElement)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA") return;
			if (e.key === "Escape") toggleZen();
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [zenMode, toggleZen]);

	// 编辑模式：数据到达后预填，仅初始化一次
	useEffect(() => {
		if (isEdit && existing && !initialized.current) {
			reset({
				title: existing.title,
				slug: existing.slug,
				content_html: existing.content_html,
				excerpt: existing.excerpt,
				cover_image: existing.cover_image,
				seo_title: existing.seo_title,
				seo_description: existing.seo_description,
				tags: existing.tags,
				is_featured: existing.is_featured,
				show_signature: existing.show_signature ?? false,
			});
			initialized.current = true;
		}
	}, [isEdit, existing, reset]);

	// 新建模式：尝试恢复本地草稿，仅初始化一次
	useEffect(() => {
		if (!isEdit && !initialized.current) {
			const draft = localStorage.getItem(`${DRAFT_PREFIX}new`);
			if (draft) {
				try {
					const d = JSON.parse(draft) as Partial<PostForm>;
					reset({
						title: d.title ?? "",
						slug: d.slug ?? "",
						content_html: d.content_html ?? "",
						excerpt: d.excerpt ?? "",
						cover_image: d.cover_image ?? "",
						seo_title: d.seo_title ?? "",
						seo_description: d.seo_description ?? "",
						tags: d.tags ?? [],
						is_featured: false,
						show_signature: d.show_signature ?? false,
					});
				} catch {
					/* 忽略损坏的草稿 */
				}
			}
			initialized.current = true;
		}
	}, [isEdit, reset]);

	// 草稿自动保存，debounce 3s
	const values = useWatch({ control });
	useEffect(() => {
		if (!initialized.current) return;
		if (saveTimer.current) clearTimeout(saveTimer.current);
		saveTimer.current = setTimeout(() => {
			localStorage.setItem(
				draftKey,
				JSON.stringify({
					title: values.title,
					slug: values.slug,
					content_html: values.content_html,
					excerpt: values.excerpt,
					cover_image: values.cover_image,
					seo_title: values.seo_title,
					seo_description: values.seo_description,
					tags: values.tags,
					show_signature: values.show_signature,
				}),
			);
		}, 3000);
		return () => {
			if (saveTimer.current) clearTimeout(saveTimer.current);
		};
	}, [values, draftKey]);

	const buildPayload = (data: PostForm): CreatePost => ({
		title: data.title.trim(),
		slug: data.slug.trim(),
		excerpt: data.excerpt.trim() || undefined,
		cover_image: data.cover_image || undefined,
		seo_title: data.seo_title.trim() || undefined,
		seo_description: data.seo_description.trim() || undefined,
		tags: data.tags.length > 0 ? data.tags : undefined,
		is_featured: data.is_featured,
		show_signature: data.show_signature,
	});

	const save = async (data: PostForm, target?: UpdatePostStatus) => {
		// 编辑器同时产出两种格式：content_html 保颜色/对齐作为展示权威源；
		// content_md 为 lossy Markdown，供前台降级显示与搜索/导出。
		const payload: CreatePost = {
			...buildPayload(data),
			content_html: editorRef.current?.getHTML() ?? "",
			content_md: editorRef.current?.getMarkdown() ?? "",
		};
		let id = postId;
		if (id) {
			await updatePost.mutateAsync(payload);
		} else {
			id = (await createPost.mutateAsync(payload)).id;
		}
		if (target) {
			try {
				await updateStatus.mutateAsync({ id, ...target });
			} catch (error) {
				// 创建和切状态是两次请求。第二步失败后继续编辑已保存的草稿，不重复创建。
				const message = error instanceof Error ? error.message : "未能更新发布状态";
				if (postId) throw new Error(`文章内容已保存，${message}`, { cause: error });
				toast.error(`草稿已保存，${message}`);
				localStorage.removeItem(draftKey);
				await navigate({ to: "/admin/posts/$id", params: { id }, replace: true });
				return;
			}
		}
		const messages = {
			scheduled: "定时发布计划已保存",
			published: "已发布",
			draft: "已取消定时",
			archived: "已归档",
		};
		toast.success(target ? messages[target.status] : "已保存");
		localStorage.removeItem(draftKey);
		const nextStatus = target?.status ?? existing?.status;
		await navigate({
			to: "/admin/posts",
			search:
				nextStatus === "scheduled" || target?.status === "draft"
					? { status: nextStatus }
					: {},
		});
	};

	const handleInvalid = (invalid: typeof errors) => {
		if (!settingsOpen) return;
		invalidAfterSheetClose.current = invalid.title ? "title" : "slug";
		setSettingsOpen(false);
	};
	const submit = (target?: UpdatePostStatus) =>
		handleSubmit(async (data) => {
			try {
				await save(data, target);
			} catch (error) {
				toast.error(error instanceof Error ? error.message : "保存失败");
			}
		}, handleInvalid);

	// 插入素材库图片：通过 ref 调编辑器命令，在光标处插入，非字符串拼接避免光标重置
	const handleInsertImages = (files: MediaFile[]) => {
		editorRef.current?.insertImages(
			files.map((f) => ({ src: f.url, alt: f.alt_text || f.original_name })),
		);
	};

	// 导入远程链接：调后端代理解析，成功回填编辑器并透传元信息；失败 toast 并返回 null
	const handleImportUrl = async (
		url: string,
		opts: ImportUrlOpts,
	): Promise<ImportUrlResult | null> => {
		const toastId = toast.loading("正在解析远程文档…");
		try {
			const result = await importPostUrl(url, {
				ai_restore_formula: opts.aiRestoreFormula,
			});
			toast.success("已导入远程文档", { id: toastId });
			return {
				html: result.html,
				meta: {
					title: result.title,
					excerpt: result.excerpt,
					seo_title: result.seo_title,
					seo_description: result.seo_description,
				},
				warnings: result.warnings,
			};
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "导入失败", { id: toastId });
			return null;
		}
	};

	// 导入的 warnings（如 AI 还原失败的公式数）走 info toast 提示用户
	const handleImportUrlWarnings = (warnings: string[]) => {
		for (const msg of warnings) {
			toast(msg, { icon: "⚠️" });
		}
	};

	// 导入成功后回填表单空字段：title/excerpt/seo_title/seo_description 仅当当前为空时填入，
	// 已填字段不覆盖。title 回填后顺带触发 slugify 预填 slug（复用标题输入的 debounce 链路）。
	const handleImportUrlMeta = (meta: ImportUrlMeta) => {
		const fillIfEmpty = (
			field: "title" | "excerpt" | "seo_title" | "seo_description",
			value?: string,
		) => {
			if (!value?.trim()) return;
			if ((getValues(field) || "").trim()) return;
			setValue(field, value, { shouldDirty: true });
		};
		fillIfEmpty("excerpt", meta.excerpt);
		fillIfEmpty("seo_title", meta.seo_title);
		fillIfEmpty("seo_description", meta.seo_description);
		// title 单独处理：回填后触发 slugify
		if (meta.title?.trim() && !(getValues("title") || "").trim()) {
			setValue("title", meta.title, { shouldDirty: true });
			if (!isEdit && !slugTouched.current) {
				debouncedSlugify.run(meta.title);
			}
		}
	};

	const saving = createPost.isPending || updatePost.isPending || updateStatus.isPending;
	const scheduled = existing?.status === "scheduled";
	const publication = (scheduled ||
		(canPublish && (!isEdit || existing?.status === "draft"))) && (
		<section aria-label="发布方式" className="space-y-2">
			<h2 className="text-sm font-medium">发布方式</h2>
			{scheduled && (
				<p className="text-sm text-muted-foreground">
					计划发布时间：
					<time dateTime={existing.scheduled_at}>
						{formatDateTime(existing.scheduled_at)}
					</time>
					。保存修改不会更改计划。
				</p>
			)}
			{!scheduled && (
				<p className="text-sm text-muted-foreground">
					设置定时会先保存文章内容，到点后再公开。
				</p>
			)}
			{canPublish && (
				<div className="flex flex-wrap gap-2">
					<Button
						size="sm"
						variant="outline"
						disabled={saving}
						onClick={(event) => {
							scheduleOpener.current = event.currentTarget;
							void handleSubmit(() => setScheduleOpen(true), handleInvalid)();
						}}
					>
						{scheduled ? "修改定时时间" : "定时发布"}
					</Button>
					{scheduled && (
						<Button
							size="sm"
							variant="ghost"
							disabled={saving}
							onClick={submit({ status: "draft" })}
						>
							取消定时（回到草稿）
						</Button>
					)}
				</div>
			)}
		</section>
	);

	const handleRestored = async () => {
		if (!postId) return;
		const freshData = await queryClient.fetchQuery({
			queryKey: adminPostKeys.detail(postId),
			queryFn: () => fetchAdminPost(postId),
		});
		reset({
			title: freshData.title,
			slug: freshData.slug,
			content_html: freshData.content_html,
			excerpt: freshData.excerpt,
			cover_image: freshData.cover_image,
			seo_title: freshData.seo_title,
			seo_description: freshData.seo_description,
			tags: freshData.tags,
			is_featured: freshData.is_featured,
			show_signature: freshData.show_signature ?? false,
		});
	};

	// 清空（新建模式）/ 重置（编辑模式）：丢弃当前编辑内容。
	// 新建清空全部字段并删除本地草稿；编辑恢复到服务器原始数据。
	const handleResetConfirm = () => {
		setResetOpen(false);
		slugTouched.current = false;
		if (isEdit) {
			reset({
				title: existing?.title ?? "",
				slug: existing?.slug ?? "",
				content_html: existing?.content_html ?? "",
				excerpt: existing?.excerpt ?? "",
				cover_image: existing?.cover_image ?? "",
				seo_title: existing?.seo_title ?? "",
				seo_description: existing?.seo_description ?? "",
				tags: existing?.tags ?? [],
				is_featured: existing?.is_featured ?? false,
				show_signature: existing?.show_signature ?? false,
			});
		} else {
			reset({
				title: "",
				slug: "",
				content_html: "",
				excerpt: "",
				cover_image: "",
				seo_title: "",
				seo_description: "",
				tags: [],
				is_featured: false,
				show_signature: false,
			});
			localStorage.removeItem(draftKey);
		}
	};

	if (isEdit && !existing && loadError) {
		return (
			<div role="alert" className="space-y-3">
				<p>{loadError.message}</p>
				<Button variant="outline" onClick={() => navigate({ to: "/admin/posts" })}>
					返回列表
				</Button>
				<Button onClick={() => void refetch()}>重新加载</Button>
			</div>
		);
	}
	// 仅看 isLoading 不够：isLoading→false 后 reset() 在 useEffect 中才执行，
	// 会有 2-3 帧编辑器空白闪现。等 initialized.current=true 后再渲染编辑器。
	if (isEdit && (isLoading || !initialized.current)) {
		return (
			<div className="flex h-full flex-col gap-4">
				<PostEditorToolbar
					isEdit={isEdit}
					saving={false}
					disabled
					onBack={() => navigate({ to: "/admin/posts" })}
					onOpenVersions={() => setVersionsOpen(true)}
				/>

				<div className="-m-1 grid flex-1 grid-cols-1 gap-4 overflow-hidden p-1 lg:grid-cols-[1fr_320px]">
					<div className="flex min-h-0 flex-col gap-2">
						<Input
							value={initialData?.title ?? ""}
							readOnly
							placeholder="文章标题…"
							variant="plain"
							controlSize="lg"
							className="text-2xl font-bold"
							classNames={{ control: "px-4" }}
						/>
						<div className="mx-4 flex items-center gap-1.5 text-sm text-muted-foreground">
							<span className="shrink-0 select-none font-mono">/blog/</span>
							<Input
								value={initialData?.slug ?? ""}
								readOnly
								placeholder="url-slug"
								variant="plain"
								controlSize="sm"
								className="font-mono text-sm"
								classNames={{ control: "min-w-0 flex-1 px-0" }}
							/>
						</div>
						<div className="min-h-0 flex-1">
							<div className="flex h-full flex-col overflow-hidden rounded-lg border border-edge-hairline bg-background">
								<div className="flex h-10 items-center gap-1 border-b border-edge-hairline bg-muted/30 px-2">
									<div className="h-6 w-6 animate-pulse rounded bg-muted" />
									<div className="h-6 w-6 animate-pulse rounded bg-muted" />
									<div className="h-6 w-6 animate-pulse rounded bg-muted" />
									<div className="ml-auto h-6 w-20 animate-pulse rounded bg-muted" />
								</div>
								<div className="flex-1 space-y-3 p-4">
									<div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
									<div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
									<div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
									<div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
									<div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
								</div>
							</div>
						</div>
					</div>

					<div className="overflow-y-auto">
						<PostEditorSidebar control={control} register={register} />
					</div>
				</div>
			</div>
		);
	}

	return (
		<div
			className={
				zenMode
					? "fixed inset-0 z-40 flex flex-col gap-4 bg-background p-4 md:p-6"
					: "flex h-full flex-col gap-4"
			}
		>
			<PostEditorToolbar
				isEdit={isEdit}
				saving={saving}
				onBack={() => navigate({ to: "/admin/posts" })}
				status={existing?.status}
				onSave={canSave ? submit() : undefined}
				onPublish={canPublish ? submit({ status: "published" }) : undefined}
				onOpenVersions={() => setVersionsOpen(true)}
				onReset={() => setResetOpen(true)}
				onToggleZen={toggleZen}
				zenMode={zenMode}
				sidebarCollapsed={sidebarCollapsed}
				onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
				onOpenSettings={() => setSettingsOpen(true)}
			/>

			<div
				className={
					zenMode && sidebarCollapsed
						? "-m-1 grid flex-1 grid-cols-1 gap-4 overflow-hidden p-1"
						: "-m-1 grid flex-1 grid-cols-1 gap-4 overflow-hidden p-1 lg:grid-cols-[1fr_320px]"
				}
			>
				{/* 左：编辑器（移动端整页占满，桌面与侧栏并排） */}
				<div data-testid="editor-workspace" className="flex min-h-0 min-w-0 flex-col gap-2">
					<Input
						{...register("title", {
							onChange: (e) => {
								if (!isEdit && !slugTouched.current) {
									debouncedSlugify.run(e.target.value);
								}
							},
						})}
						placeholder="文章标题…"
						aria-label="文章标题"
						aria-invalid={errors.title ? true : undefined}
						aria-describedby={errors.title ? "post-title-error" : undefined}
						variant="plain"
						controlSize="lg"
						className="text-2xl font-bold"
						classNames={{ control: "px-4" }}
					/>
					{errors.title ? (
						<p id="post-title-error" className="px-4 text-sm text-destructive">
							{errors.title.message}
						</p>
					) : null}
					<div className="mx-4 flex items-center gap-1.5 text-sm text-muted-foreground">
						<span className="shrink-0 select-none font-mono">/blog/</span>
						<Controller
							control={control}
							name="slug"
							render={({ field }) => (
								<Input
									ref={field.ref}
									value={field.value}
									onChange={(e) => {
										slugTouched.current = true;
										field.onChange(e.target.value);
									}}
									placeholder="url-slug"
									aria-label="文章 slug"
									aria-invalid={errors.slug ? true : undefined}
									aria-describedby={errors.slug ? "post-slug-error" : undefined}
									variant="plain"
									controlSize="sm"
									className="font-mono text-sm"
									classNames={{ control: "min-w-0 flex-1 px-0" }}
								/>
							)}
						/>
					</div>
					{errors.slug ? (
						<p id="post-slug-error" className="px-4 text-sm text-destructive">
							{errors.slug.message}
						</p>
					) : null}
					<div className="min-h-0 flex-1">
						<Controller
							control={control}
							name="content_html"
							render={({ field }) => (
								<RichTextEditor
									ref={editorRef}
									value={field.value}
									onChange={field.onChange}
									exportName={slugValue || "article"}
									onPickImage={() => setImagePickerOpen(true)}
									onImportUrl={handleImportUrl}
									onImportUrlMeta={handleImportUrlMeta}
									onImportUrlWarnings={handleImportUrlWarnings}
									className="h-full"
									minHeight={editorMinHeight}
								/>
							)}
						/>
					</div>
				</div>

				{/* 右侧栏：桌面 grid 并排；移动端通过工具栏「设置」侧滑抽屉打开 */}
				{!(zenMode && sidebarCollapsed) && (
					<div className="hidden overflow-y-auto lg:block">
						<PostEditorSidebar
							control={control}
							register={register}
							publication={publication}
						/>
					</div>
				)}
				<Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
					<SheetContent
						className="lg:hidden"
						aria-describedby={undefined}
						onCloseAutoFocus={(event) => {
							const invalid = invalidAfterSheetClose.current;
							if (!invalid) return;
							event.preventDefault();
							invalidAfterSheetClose.current = null;
							form.setFocus(invalid);
						}}
					>
						<SheetHeader>
							<SheetTitle>文章设置</SheetTitle>
						</SheetHeader>
						<SheetBody>
							<PostEditorSidebar
								control={control}
								register={register}
								publication={publication}
							/>
						</SheetBody>
					</SheetContent>
				</Sheet>
			</div>

			{scheduleOpen && (
				<PostScheduleDialog
					scheduledAt={existing?.scheduled_at}
					onClose={() => setScheduleOpen(false)}
					restoreFocus={() => scheduleOpener.current?.focus()}
					onConfirm={(instant) =>
						save(getValues(), { status: "scheduled", scheduled_at: instant })
					}
				/>
			)}
			{/* 插入正文图片选择器 */}
			<MediaPicker
				open={imagePickerOpen}
				onOpenChange={setImagePickerOpen}
				onConfirm={handleInsertImages}
				mediaType="image"
				multiple
				title="选择图片插入正文"
			/>
			<PostVersionsSheet
				postId={postId ?? ""}
				open={versionsOpen}
				onOpenChange={setVersionsOpen}
				onRestored={handleRestored}
			/>
			<ConfirmDialog
				open={resetOpen}
				onOpenChange={setResetOpen}
				title={isEdit ? "放弃当前改动？" : "清空所有内容？"}
				description={
					isEdit
						? "将丢弃所有未保存的修改，恢复到服务器上的原始数据。"
						: "将清除标题、正文及所有字段，并删除本地草稿，此操作不可撤销。"
				}
				confirmLabel={isEdit ? "重置" : "清空"}
				onConfirm={handleResetConfirm}
			/>
		</div>
	);
}
