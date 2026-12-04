/**
 * PostEditor - 写文章工作台（新建与编辑共用）
 *
 * 顶栏（返回、当前标题、真实服务端保存态、预览、发布动作）+ 居中写作列（约 700px）
 * + 右侧 340px 三页签面板（设置 / 目录 / 版本；窄屏收进可返回 Sheet 不丢正文）。
 */

import type { MediaFile } from "@entities/media/model/types";
import { MediaPicker } from "@entities/media/ui/MediaPicker";
import type { AdminPostListItem } from "@entities/post/api/admin-list";
import { adminSeriesRootKey } from "@entities/series/api/admin-keys";
import { transferPostChapter } from "@features/admin-posts/api/client";
import { adminPostKeys } from "@features/admin-posts/api/keys";
import {
	importPostUrl,
	slugifyPost,
	useCreatePost,
	useDeletePost,
	useUpdatePost,
	useUpdatePostStatus,
} from "@features/admin-posts/api/mutations";
import { fetchAdminPost, useAdminPost } from "@features/admin-posts/api/queries";
import { type PostForm, postSchema } from "@features/admin-posts/model/schema";
import type { AdminPost, CreatePost, UpdatePostStatus } from "@features/admin-posts/model/types";
import { PostDraftPreviewDialog } from "@features/admin-posts/ui/PostDraftPreviewDialog";
import {
	type EditorSidebarTab,
	PostEditorSidebar,
} from "@features/admin-posts/ui/PostEditorSidebar";
import {
	type EditorPublishMode,
	PostEditorToolbar,
} from "@features/admin-posts/ui/PostEditorToolbar";
import { PostVersionsSheet } from "@features/admin-posts/ui/PostVersionsSheet";
import { usePostEditorStore } from "@features/admin-posts/ui/post-editor-store";
import { attachChapters, detachChapter } from "@features/admin-series/api/client";
import { useAdminSeries } from "@features/admin-series/api/queries";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	type EditorHeading,
	type ImportUrlMeta,
	type ImportUrlOpts,
	type ImportUrlResult,
	RichTextEditor,
	type RichTextEditorHandle,
} from "@features/editor";
import { tagKeys } from "@features/tags/api/keys";
import { createTagRequest } from "@features/tags/api/mutations";
import { zodResolver } from "@hookform/resolvers/zod";
import { formatDateTime, formatRelativeTime } from "@shared/lib/date";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	Button,
	ConfirmDialog,
	DatePicker,
	Field,
	formatPickerValue,
	parsePickerValue,
	Segmented,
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
const CHARS_PER_MINUTE = 300;

function estimateReadingMinutes(wordCount: number): number {
	return Math.max(1, Math.ceil(wordCount / CHARS_PER_MINUTE));
}

export function PostEditor({ postId, initialData }: PostEditorProps) {
	const navigate = useNavigate();
	const isEdit = !!postId;

	const { data: existing, isLoading, error: loadError, refetch } = useAdminPost(postId ?? "");
	const createPost = useCreatePost();
	const updatePost = useUpdatePost(postId ?? "");
	const updateStatus = useUpdatePostStatus();
	const deletePost = useDeletePost(postId ?? "");
	const { data: me } = useMe({ enabled: true });
	const canCreate = useHasPermission("post:create");
	const canUpdateOthers = useHasPermission("post:update");
	const canPublishOthers = useHasPermission("post:publish");
	const canDeleteOthers = useHasPermission("post:delete");
	const canViewSeries = useHasPermission("series:view");
	const canUpdateSeries = useHasPermission("series:update");
	const canCreateTag = useHasPermission("tag:create");
	const { data: seriesPage } = useAdminSeries(
		{ page: 1, limit: 100 },
		{ enabled: canViewSeries },
	);

	const owner = !!me && existing?.author_id === me.id;
	const canSave = isEdit ? owner || canUpdateOthers : canCreate;
	const canPublish = canSave && (!isEdit || owner || canPublishOthers);
	const canDelete = isEdit && (owner || canDeleteOthers);

	const [publishMode, setPublishMode] = useState<EditorPublishMode>("draft");
	const [scheduleInput, setScheduleInput] = useState("");
	const [scheduleError, setScheduleError] = useState("");
	const [creatingTagCount, setCreatingTagCount] = useState(0);
	const [previewOpen, setPreviewOpen] = useState(false);
	const [trashOpen, setTrashOpen] = useState(false);
	const [sidebarTab, setSidebarTab] = useState<EditorSidebarTab>("settings");
	const [formatBarOpen, setFormatBarOpen] = useState(false);
	const [sourceMode, setSourceMode] = useState(false);
	const [workspaceEl, setWorkspaceEl] = useState<HTMLDivElement | null>(null);
	const [headings, setHeadings] = useState<EditorHeading[]>([]);
	const [wordCount, setWordCount] = useState(0);
	const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
	const [hasLocalBackup, setHasLocalBackup] = useState(false);
	const [draftSeriesId, setDraftSeriesId] = useState("");
	const selectedSeriesId = isEdit ? (existing?.series?.id ?? "") : draftSeriesId;
	const [seriesPending, setSeriesPending] = useState(false);

	const schedulePickerRef = useRef<HTMLInputElement | null>(null);
	const invalidAfterSheetClose = useRef<"title" | "slug" | null>(null);
	const queryClient = useQueryClient();

	const editorRef = useRef<RichTextEditorHandle>(null);
	const initialized = useRef(false);
	const slugTouched = useRef(false);
	const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	// 标题输入后 debounce 调后端 slugify 接口预填 slug（中文走无声调全拼，
	// 保证产出符合 [a-z0-9-] 契约）。用户手改 slug 后（slugTouched=true）不再跟随。
	const debouncedSlugify = useDebouncedCallback(
		(title: string) => {
			if (!title.trim()) return;
			void slugifyPost(title)
				.then((res) => {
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
	const [editorMinHeight, setEditorMinHeight] = useState(400);
	useEffect(() => {
		if (typeof window === "undefined" || !window.matchMedia) return;
		const mq = window.matchMedia("(max-width: 1023px)");
		const update = () => setEditorMinHeight(mq.matches ? 220 : 420);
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
			source: initialData?.canonical_url ? "repost" : "original",
			canonical_url: initialData?.canonical_url ?? "",
			is_featured: initialData?.is_featured ?? false,
			show_signature: false,
			allow_comments: true,
			allow_annotations: true,
		},
	});
	const {
		register,
		handleSubmit,
		reset,
		control,
		setValue,
		getValues,
		formState: { errors, isDirty },
	} = form;

	const titleValue = useWatch({ control, name: "title" });
	const slugValue = useWatch({ control, name: "slug" });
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
				source: existing.canonical_url ? "repost" : "original",
				canonical_url: existing.canonical_url ?? "",
				is_featured: existing.is_featured,
				show_signature: existing.show_signature ?? false,
				allow_comments: existing.allow_comments ?? true,
				allow_annotations: existing.allow_annotations ?? true,
			});
			setLastSavedAt(existing.updated_at || null);
			setPublishMode(
				existing.status === "published"
					? "published"
					: existing.status === "scheduled"
						? "scheduled"
						: "draft",
			);
			setScheduleInput(
				existing.scheduled_at
					? formatPickerValue(new Date(existing.scheduled_at), "datetime")
					: "",
			);
			setScheduleError("");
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
						source: d.source === "repost" || d.canonical_url ? "repost" : "original",
						canonical_url: d.canonical_url ?? "",
						is_featured: false,
						show_signature: d.show_signature ?? false,
						allow_comments: d.allow_comments ?? true,
						allow_annotations: d.allow_annotations ?? true,
					});
					setHasLocalBackup(true);
				} catch {
					/* 忽略损坏的草稿 */
				}
			}
			initialized.current = true;
		}
	}, [isEdit, reset]);

	// 本地草稿备份，debounce 3s；只写 localStorage，绝不标「已保存」
	const values = useWatch({ control });
	useEffect(() => {
		if (!initialized.current || !isDirty) return;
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
					source: values.source,
					canonical_url: values.canonical_url,
					show_signature: values.show_signature,
					allow_comments: values.allow_comments,
					allow_annotations: values.allow_annotations,
				}),
			);
			setHasLocalBackup(true);
		}, 3000);
		return () => {
			if (saveTimer.current) clearTimeout(saveTimer.current);
		};
	}, [values, draftKey, isDirty]);

	const buildPayload = (data: PostForm): CreatePost => ({
		title: data.title.trim(),
		slug: data.slug.trim(),
		excerpt: data.excerpt.trim() || undefined,
		cover_image: data.cover_image || undefined,
		seo_title: data.seo_title.trim() || undefined,
		seo_description: data.seo_description.trim() || undefined,
		canonical_url: data.source === "repost" ? data.canonical_url.trim() : null,
		tags: data.tags.length > 0 ? data.tags : undefined,
		is_featured: data.is_featured,
		show_signature: data.show_signature,
		allow_comments: data.allow_comments,
		allow_annotations: data.allow_annotations,
	});

	const save = async (data: PostForm, target?: UpdatePostStatus, opts?: { stay?: boolean }) => {
		const payload: CreatePost = {
			...buildPayload(data),
			content_html: editorRef.current?.getHTML() ?? data.content_html,
			content_md: editorRef.current?.getMarkdown() ?? "",
		};
		let id = postId;
		let savedAt = new Date().toISOString();
		if (id) {
			await updatePost.mutateAsync(payload);
		} else {
			const created = await createPost.mutateAsync(payload);
			id = created.id;
			savedAt = created.updated_at || savedAt;
			if (selectedSeriesId && canUpdateSeries) {
				try {
					await attachChapters(selectedSeriesId, { post_ids: [id] });
					void queryClient.invalidateQueries({ queryKey: adminSeriesRootKey });
				} catch (err) {
					toast.error(
						`草稿已创建，但挂入系列失败：${err instanceof Error ? err.message : "未知错误"}`,
					);
				}
			}
		}
		if (target) {
			try {
				const updated = await updateStatus.mutateAsync({ id, ...target });
				savedAt = updated?.updated_at || savedAt;
			} catch (error) {
				const message = error instanceof Error ? error.message : "未能更新发布状态";
				if (postId) throw new Error(`文章内容已保存，${message}`, { cause: error });
				toast.error(`草稿已保存，${message}`);
				localStorage.removeItem(draftKey);
				setHasLocalBackup(false);
				setLastSavedAt(savedAt);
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
		setHasLocalBackup(false);
		setLastSavedAt(savedAt);
		reset(
			{
				...data,
				content_html: payload.content_html ?? data.content_html,
			},
			{ keepErrors: false },
		);

		if (opts?.stay) {
			if (!postId && id) {
				await navigate({ to: "/admin/posts/$id", params: { id }, replace: true });
			}
			return;
		}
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
		if (invalid.title) {
			if (!settingsOpen) return;
			invalidAfterSheetClose.current = "title";
			setSettingsOpen(false);
			return;
		}
		if (invalid.slug || invalid.canonical_url) {
			setSidebarTab("settings");
			setSidebarCollapsed(false);
			if (typeof window !== "undefined" && window.innerWidth < 1024) {
				setSettingsOpen(true);
			}
		}
	};

	const submit = (target?: UpdatePostStatus, opts?: { stay?: boolean }) =>
		handleSubmit(async (data) => {
			try {
				await save(data, target, opts);
			} catch (error) {
				toast.error(error instanceof Error ? error.message : "保存失败");
			}
		}, handleInvalid);

	// ⌘S / Ctrl+S 在编辑工作台内原位保存到服务端，不离开编辑器。
	useEffect(() => {
		if (!canSave) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
				e.preventDefault();
				void submit(undefined, { stay: true })();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	});

	const handleSeriesChange = async (nextSeriesId: string) => {
		if (!postId) {
			setDraftSeriesId(nextSeriesId);
			return;
		}
		const prevSeriesId = selectedSeriesId;
		if (nextSeriesId === prevSeriesId) return;
		setSeriesPending(true);
		try {
			if (prevSeriesId && nextSeriesId) {
				await transferPostChapter(postId, prevSeriesId, nextSeriesId);
			} else if (prevSeriesId) {
				await detachChapter(prevSeriesId, postId);
			} else {
				await attachChapters(nextSeriesId, { post_ids: [postId] });
			}
			const target = seriesPage?.data?.find((series) => series.id === nextSeriesId);
			const series = target && { id: target.id, title: target.title, slug: target.slug };
			queryClient.setQueryData<AdminPost>(adminPostKeys.detail(postId), (post) =>
				post ? { ...post, series } : post,
			);
			toast.success(nextSeriesId ? "已更新所属系列" : "已移出系列");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "更新所属系列失败");
		} finally {
			// 响应丢失时写入也可能已提交；以重新读取的详情校准选择器与章序。
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: adminPostKeys.all }),
				queryClient.invalidateQueries({ queryKey: adminSeriesRootKey }),
			]);
			setSeriesPending(false);
		}
	};

	const handleMoveToTrash = () => {
		if (!postId) return;
		deletePost.mutate(undefined, {
			onSuccess: () => {
				toast.success("文章已移至回收站");
				localStorage.removeItem(draftKey);
				setTrashOpen(false);
				void navigate({ to: "/admin/posts" });
			},
			onError: (err) => toast.error(err.message),
		});
	};

	const handleCopyLink = async () => {
		const slug = (getValues("slug") || "").trim();
		if (!slug) return;
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}/blog/${encodeURIComponent(slug)}`,
			);
			toast.success("已复制文章链接");
		} catch {
			toast.error("复制链接失败");
		}
	};

	const handleInsertImages = (files: MediaFile[]) => {
		editorRef.current?.insertImages(
			files.map((f) => ({ src: f.url, alt: f.alt_text || f.original_name })),
		);
	};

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

	const handleImportUrlWarnings = (warnings: string[]) => {
		for (const msg of warnings) {
			toast(msg, { icon: "⚠️" });
		}
	};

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
		if (meta.title?.trim() && !(getValues("title") || "").trim()) {
			setValue("title", meta.title, { shouldDirty: true });
			if (!isEdit && !slugTouched.current) {
				debouncedSlugify.run(meta.title);
			}
		}
	};

	const saving = createPost.isPending || updatePost.isPending || updateStatus.isPending;
	const scheduled = existing?.status === "scheduled";
	const currentStatus = existing?.status ?? "draft";
	const readingMinutes = estimateReadingMinutes(wordCount);
	const seriesOptions = canViewSeries ? (seriesPage?.data ?? []) : undefined;
	const seriesLabel =
		existing?.series && existing.series.id === selectedSeriesId
			? existing.series.chapter_no
				? `${existing.series.title} · 第 ${existing.series.chapter_no} 章`
				: existing.series.title
			: seriesOptions?.find((s) => s.id === selectedSeriesId)?.title;

	const revealSidebarSettings = (focusSchedule = false) => {
		setSidebarTab("settings");
		setSidebarCollapsed(false);
		if (typeof window !== "undefined" && window.innerWidth < 1024) {
			setSettingsOpen(true);
		}
		if (focusSchedule) {
			requestAnimationFrame(() => schedulePickerRef.current?.focus());
		}
	};

	const resolveScheduleInstant = (): string | null => {
		const original = existing?.scheduled_at ? new Date(existing.scheduled_at) : null;
		const originalText = original ? formatPickerValue(original, "datetime") : "";
		const date =
			original && scheduleInput === originalText
				? original
				: parsePickerValue(scheduleInput, "datetime");
		if (
			!date ||
			date.getTime() <= Date.now() ||
			schedulePickerRef.current?.getAttribute("aria-invalid") === "true"
		) {
			return null;
		}
		return date.toISOString();
	};

	const originalScheduleText = existing?.scheduled_at
		? formatPickerValue(new Date(existing.scheduled_at), "datetime")
		: "";
	const scheduleUnchanged =
		scheduled && publishMode === "scheduled" && scheduleInput === originalScheduleText;

	const handlePrimaryAction = () => {
		if (!canPublish) {
			void submit(undefined)();
			return;
		}
		if (publishMode === "draft") {
			void submit(isEdit && currentStatus !== "draft" ? { status: "draft" } : undefined)();
			return;
		}
		if (publishMode === "published") {
			void submit(
				isEdit && currentStatus === "published" ? undefined : { status: "published" },
			)();
			return;
		}
		if (scheduleUnchanged) {
			// 编辑已排期文章且未改计划时间：仅保存正文与设置，不动原排期
			void submit(undefined)();
			return;
		}
		// publishMode === "scheduled"：先校验文章表单（标题/slug），再校验内联定时时间并提交
		void handleSubmit(async (data) => {
			const instant = resolveScheduleInstant();
			if (!instant) {
				setScheduleError("请选择有效的未来时间");
				revealSidebarSettings(true);
				return;
			}
			setScheduleError("");
			try {
				await save(data, { status: "scheduled", scheduled_at: instant });
			} catch (error) {
				toast.error(error instanceof Error ? error.message : "未能保存定时发布计划");
			}
		}, handleInvalid)();
	};

	const parsedScheduleDate = (() => {
		if (!scheduleInput) return null;
		const parsed = parsePickerValue(scheduleInput, "datetime");
		return parsed && parsed.getTime() > Date.now() ? parsed : null;
	})();

	const publication = (
		<section aria-label="发布方式" className="space-y-3">
			<div className="flex items-center justify-between">
				<h2 className="text-[13px] font-semibold tracking-tight text-foreground">发布</h2>
				<span className="text-xs text-muted-foreground">
					{currentStatus === "published"
						? "已发布"
						: currentStatus === "scheduled"
							? "已排期"
							: currentStatus === "archived"
								? "已归档"
								: "草稿"}
				</span>
			</div>
			{canPublish ? (
				<Segmented<EditorPublishMode>
					value={publishMode}
					onValueChange={(next) => {
						setPublishMode(next);
						setScheduleError("");
					}}
					aria-label="发布方式切换"
					variant="soft"
					size="sm"
					rounded="full"
					block
					disabled={saving}
					segments={[
						{ value: "draft", label: "草稿" },
						{ value: "published", label: "发布" },
						{
							value: "scheduled",
							label: "定时",
							disabled: isEdit && currentStatus === "published",
						},
					]}
				/>
			) : null}
			{canPublish && publishMode === "scheduled" ? (
				<div className="space-y-2 pt-0.5">
					<Field label="计划发布时间" error={scheduleError || undefined}>
						<DatePicker
							mode="datetime"
							ref={schedulePickerRef}
							value={scheduleInput}
							disabled={saving}
							onInput={() => setScheduleError("")}
							onChange={(next) => {
								setScheduleInput(next);
								setScheduleError("");
							}}
						/>
					</Field>
					<p className="text-xs text-muted-foreground">
						{parsedScheduleDate
							? `${formatRelativeTime(parsedScheduleDate.toISOString())}自动公开${scheduled ? "；保存修改不会更改计划" : ""}`
							: "按本地时间设置，点击右上角「定时发布」生效。"}
					</p>
					{scheduled ? (
						<Button
							size="sm"
							variant="ghost"
							disabled={saving}
							onClick={submit({ status: "draft" })}
							className="-ml-2"
						>
							取消定时（回到草稿）
						</Button>
					) : null}
				</div>
			) : !canPublish && scheduled && existing?.scheduled_at ? (
				<div className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-xs">
					<div className="flex items-center justify-between gap-2">
						<span className="text-muted-foreground">计划时间</span>
						<time
							dateTime={existing.scheduled_at}
							className="font-mono font-medium text-foreground tabular-nums"
						>
							{formatDateTime(existing.scheduled_at)}
						</time>
					</div>
					<p className="text-muted-foreground">
						{formatRelativeTime(existing.scheduled_at)}自动公开；保存修改不会更改计划。
					</p>
				</div>
			) : null}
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
			source: freshData.canonical_url ? "repost" : "original",
			canonical_url: freshData.canonical_url ?? "",
			is_featured: freshData.is_featured,
			show_signature: freshData.show_signature ?? false,
			allow_comments: freshData.allow_comments ?? true,
			allow_annotations: freshData.allow_annotations ?? true,
		});
		setLastSavedAt(freshData.updated_at || new Date().toISOString());
		setHasLocalBackup(false);
	};

	const handleResetConfirm = () => {
		setResetOpen(false);
		slugTouched.current = false;
		setHasLocalBackup(false);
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
				source: existing?.canonical_url ? "repost" : "original",
				canonical_url: existing?.canonical_url ?? "",
				is_featured: existing?.is_featured ?? false,
				show_signature: existing?.show_signature ?? false,
				allow_comments: existing?.allow_comments ?? true,
				allow_annotations: existing?.allow_annotations ?? true,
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
				source: "original",
				canonical_url: "",
				is_featured: false,
				show_signature: false,
				allow_comments: true,
				allow_annotations: true,
			});
			localStorage.removeItem(draftKey);
		}
	};

	const handleSelectHeading = (index: number) => {
		editorRef.current?.scrollToHeading(index);
		if (settingsOpen) setSettingsOpen(false);
	};

	const handleCreateTag = async (name: string): Promise<string | null> => {
		setCreatingTagCount((count) => count + 1);
		try {
			const created = await createTagRequest({ name });
			await queryClient.invalidateQueries({ queryKey: tagKeys.lists() });
			toast.success(`已创建标签「${created.name}」`);
			return created.name;
		} catch (error) {
			toast.error(error instanceof Error ? error.message : `创建标签「${name}」失败`);
			return null;
		} finally {
			setCreatingTagCount((count) => Math.max(0, count - 1));
		}
	};

	const sidebarProps = {
		control,
		register,
		errors,
		publication,
		activeTab: sidebarTab,
		onTabChange: setSidebarTab,
		onSlugManualChange: () => {
			slugTouched.current = true;
		},
		headings,
		onSelectHeading: handleSelectHeading,
		postId: postId ?? "",
		onVersionRestored: () => void handleRestored(),
		seriesOptions,
		selectedSeriesId,
		currentSeries: existing?.series,
		canEditSeries: canUpdateSeries,
		seriesPending,
		onSeriesChange: (sid: string) => void handleSeriesChange(sid),
		onCreateTag: canCreateTag ? handleCreateTag : undefined,
		creatingTag: creatingTagCount > 0,
		onMoveToTrash: canDelete ? () => setTrashOpen(true) : undefined,
		deleting: deletePost.isPending,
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

	if (isEdit && (isLoading || !initialized.current)) {
		return (
			<div className="flex h-full min-h-0 flex-col bg-card">
				<PostEditorToolbar
					isEdit={isEdit}
					saving={false}
					disabled
					breadcrumb={initialData?.title}
					onBack={() => navigate({ to: "/admin/posts" })}
					onOpenVersions={() => setVersionsOpen(true)}
				/>

				<div className="flex min-h-0 flex-1 overflow-hidden">
					<div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 py-8 md:px-16 md:py-12">
						<div className="mx-auto flex w-full max-w-175 flex-col gap-3">
							<input
								type="text"
								value={initialData?.title ?? ""}
								readOnly
								placeholder="文章标题…"
								aria-label="文章标题"
								className="w-full border-0 bg-transparent px-2 text-3xl font-semibold tracking-tight text-foreground placeholder:text-muted-foreground/60 focus:outline-none md:text-[34px]"
							/>
							<div className="space-y-3 px-2 pt-6">
								<div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
								<div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
								<div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
							</div>
						</div>
					</div>

					<div className="hidden min-h-0 w-85 shrink-0 border-l border-edge-hairline lg:block">
						<PostEditorSidebar control={control} register={register} />
					</div>
				</div>
			</div>
		);
	}

	const liveValues = getValues();

	return (
		<div
			className={
				zenMode
					? "fixed inset-0 z-40 flex min-w-0 flex-col bg-card"
					: "flex h-full min-h-0 min-w-0 flex-col bg-card"
			}
		>
			<PostEditorToolbar
				isEdit={isEdit}
				saving={saving}
				breadcrumb={seriesLabel || titleValue?.trim() || undefined}
				lastSavedAt={lastSavedAt}
				isDirty={isDirty}
				hasLocalBackup={hasLocalBackup}
				status={existing?.status}
				publishMode={publishMode}
				primaryLabel={
					(!canPublish && isEdit && currentStatus !== "draft") || scheduleUnchanged
						? "保存修改"
						: undefined
				}
				slug={slugValue}
				formatBarOpen={formatBarOpen}
				onToggleFormatBar={() => setFormatBarOpen((v) => !v)}
				sourceMode={sourceMode}
				onToggleSourceMode={() => editorRef.current?.toggleSourceMode()}
				onExportMarkdown={() => editorRef.current?.exportMarkdown()}
				onBack={() => navigate({ to: "/admin/posts" })}
				onPrimaryAction={canSave ? handlePrimaryAction : undefined}
				onSaveInPlace={canSave ? submit(undefined, { stay: true }) : undefined}
				onPublishNow={canPublish ? submit({ status: "published" }) : undefined}
				onSelectSchedule={
					canPublish
						? () => {
								setPublishMode("scheduled");
								revealSidebarSettings(true);
							}
						: undefined
				}
				onRevertDraft={canPublish ? submit({ status: "draft" }) : undefined}
				onArchive={canPublish ? submit({ status: "archived" }) : undefined}
				onCopyLink={() => void handleCopyLink()}
				onPreview={() => setPreviewOpen(true)}
				onOpenVersions={() => setVersionsOpen(true)}
				onReset={() => setResetOpen(true)}
				onToggleZen={toggleZen}
				zenMode={zenMode}
				sidebarCollapsed={sidebarCollapsed}
				onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
				onOpenSettings={() => setSettingsOpen(true)}
			/>

			<div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
				{/* 中间写作画布：纯净无框白纸，居中约 700px，标题与正文同容器平滑滚动；禁止横向溢出，由表/代码块内部自滚动 */}
				<div
					ref={setWorkspaceEl}
					data-testid="editor-workspace"
					className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-6 py-8 md:px-16 md:py-12"
				>
					<div className="mx-auto flex w-full max-w-175 min-w-0 flex-col">
						{seriesLabel ? (
							<p className="mb-1 px-2 text-xs font-medium text-primary">
								{seriesLabel}
							</p>
						) : null}
						<input
							type="text"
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
							className="w-full border-0 bg-transparent px-2 py-1 text-3xl font-semibold tracking-tight text-foreground placeholder:text-muted-foreground/55 focus:outline-none md:text-[34px]"
						/>
						{errors.title ? (
							<p id="post-title-error" className="mt-1 px-2 text-xs text-destructive">
								{errors.title.message}
							</p>
						) : null}

						<div className="mt-2 mb-8 flex flex-wrap items-center gap-x-2 gap-y-1 px-2 text-xs text-muted-foreground">
							<span className="shrink-0 tabular-nums">{wordCount} 字</span>
							<span aria-hidden="true">·</span>
							<span className="shrink-0 tabular-nums">约 {readingMinutes} 分钟</span>
							<span aria-hidden="true">·</span>
							<span className="truncate font-mono">
								/blog/{slugValue?.trim() || "url-slug"}
							</span>
						</div>

						<Controller
							control={control}
							name="content_html"
							render={({ field }) => (
								<RichTextEditor
									ref={editorRef}
									value={field.value}
									onChange={field.onChange}
									appearance="canvas"
									autoGrow
									scrollTarget={workspaceEl}
									toolbarVisible={formatBarOpen}
									onSourceModeChange={setSourceMode}
									placeholder="输入 / 插入内容…"
									exportName={slugValue || "article"}
									onPickImage={() => setImagePickerOpen(true)}
									onImportUrl={handleImportUrl}
									onImportUrlMeta={handleImportUrlMeta}
									onImportUrlWarnings={handleImportUrlWarnings}
									onHeadingsChange={setHeadings}
									onWordCountChange={setWordCount}
									minHeight={editorMinHeight}
								/>
							)}
						/>
					</div>
				</div>

				{/* 右侧 340px 贴边面板（设置 / 目录 / 版本）；桌面平滑折叠保状态，窄屏收进 Sheet 不丢正文 */}
				<div
					inert={sidebarCollapsed}
					className={`hidden min-h-0 shrink-0 overflow-hidden border-edge-hairline transition-[width,opacity] duration-300 ease-out lg:block ${
						sidebarCollapsed ? "w-0 border-l-0 opacity-0" : "w-85 border-l opacity-100"
					}`}
				>
					<div className="h-full w-85">
						<PostEditorSidebar {...sidebarProps} />
					</div>
				</div>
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
						<SheetBody className="flex min-h-0 flex-1 flex-col p-0">
							<PostEditorSidebar {...sidebarProps} />
						</SheetBody>
					</SheetContent>
				</Sheet>
			</div>

			{previewOpen ? (
				<PostDraftPreviewDialog
					open={previewOpen}
					onOpenChange={setPreviewOpen}
					title={liveValues.title}
					slug={liveValues.slug}
					contentHtml={editorRef.current?.getHTML() ?? liveValues.content_html}
					contentMd={editorRef.current?.getMarkdown() ?? ""}
					coverImage={liveValues.cover_image}
					tags={liveValues.tags}
					seriesLabel={seriesLabel}
					canonicalUrl={
						liveValues.source === "repost"
							? liveValues.canonical_url.trim() || undefined
							: undefined
					}
					wordCount={wordCount}
					readingMinutes={readingMinutes}
				/>
			) : null}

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
			<ConfirmDialog
				open={trashOpen}
				onOpenChange={setTrashOpen}
				title="移到回收站"
				description={`确定要将文章「${titleValue || existing?.title || ""}」移至回收站吗？后续可从回收站恢复。`}
				confirmLabel="移到回收站"
				loading={deletePost.isPending}
				onConfirm={handleMoveToTrash}
			/>
		</div>
	);
}
