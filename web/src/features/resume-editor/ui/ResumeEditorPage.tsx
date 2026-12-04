import { downloadResumePDF, exportMyResumeJSON } from "@entities/resume/api/client";
import {
	useMyResume,
	usePublishMyResume,
	useSaveMyResume,
	useSetPrimaryMyResume,
} from "@entities/resume/api/queries";
import {
	applyResumePrivacyMask,
	createDefaultPrivacyMask,
	createDefaultThemeConfig,
	createEmptySection,
	getResumeTemplateName,
	RESUME_ACCENT_SWATCHES,
	RESUME_TEMPLATES,
	resumeErrorMessage,
} from "@entities/resume/model/helpers";
import type {
	ResumeDocument,
	ResumeExportJSONDTO,
	ResumePrivacyMask,
	ResumeRevisionDTO,
	ResumeSectionItem,
	ResumeTemplateId,
	ResumeThemeConfig,
} from "@entities/resume/model/types";
import { type ResumePaginationInfo, ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import { useMe } from "@features/auth/api/queries";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { ApiError } from "@shared/api/error";
import { Link } from "@tanstack/react-router";
import {
	Button,
	Empty,
	PageShell,
	Popover,
	PopoverContent,
	PopoverTrigger,
	Skeleton,
} from "@violet/ui";
import {
	AlertTriangle,
	ArrowLeft,
	ChevronDown,
	Download,
	FileJson,
	History,
	Link2,
	Palette,
	Printer,
	Redo2,
	Save,
	Undo2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DocumentEditorCanvas } from "./DocumentEditorCanvas";
import { ProjectImportDialog } from "./ProjectImportDialog";
import { PublishDialog } from "./PublishDialog";
import { RevisionsDrawer } from "./RevisionsDrawer";
import { SharePanel } from "./SharePanel";

export interface ResumeEditorPageProps {
	resumeId: string;
	/** 初始面板模式：edit（默认文档编辑）或 share（分享与公开） */
	initialMode?: "edit" | "share";
}

const MAX_RESUME_SECTIONS = 16;
const MAX_SECTION_ITEMS = 30;

function downloadJSONFile(filename: string, data: ResumeExportJSONDTO) {
	const blob = new Blob([JSON.stringify(data, null, 2)], {
		type: "application/json;charset=utf-8",
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(url);
}

/**
 * 文档式简历编辑器工作台（/resumes/$id，对齐 UED `ResumeEditorB`）。
 *
 * - 顶栏：返回、内联标题、保存状态点、撤销/重做、历史、分享、导出、发布；
 * - 409 版本冲突时展示冲突提示条，支持拉取最新版本或覆盖保存；
 * - 左侧为「像写文档」编辑画布或「分享与公开」面板；右侧为多页实时 A4 预览与七套模板缩略图网格，支持左右双向滚动与点击联动。
 */
export function ResumeEditorPage({ resumeId, initialMode = "edit" }: ResumeEditorPageProps) {
	const { data: me } = useMe({ enabled: true });
	const canManageSelf = useHasPermission("resume:self");
	const detailQuery = useMyResume(resumeId, canManageSelf);
	const saveMutation = useSaveMyResume(resumeId);
	const publishMutation = usePublishMyResume(resumeId);
	const setPrimaryMutation = useSetPrimaryMyResume();

	const [mode, setMode] = useState<"edit" | "share">(initialMode);
	const [title, setTitle] = useState("");
	const [locale, setLocale] = useState("zh-CN");
	const [templateId, setTemplateId] = useState<ResumeTemplateId>("classic-mono");
	const [themeConfig, setThemeConfig] = useState<ResumeThemeConfig>(createDefaultThemeConfig);
	const [doc, setDoc] = useState<ResumeDocument | null>(null);
	const [version, setVersion] = useState(1);
	const [dirty, setDirty] = useState(false);
	const editRevision = useRef(0);
	const markDraftChanged = useCallback(() => {
		editRevision.current++;
		setDirty(true);
	}, []);
	const [conflictOpen, setConflictOpen] = useState(false);

	// 撤销/重做历史栈（最多保留 40 步）
	const [undoStack, setUndoStack] = useState<ResumeDocument[]>([]);
	const [redoStack, setRedoStack] = useState<ResumeDocument[]>([]);

	// 分享面板本地编辑状态（右侧预览实时联动）
	const [shareEnabled, setShareEnabled] = useState(false);
	const [shareAllowPDF, setShareAllowPDF] = useState(true);
	const [shareMask, setShareMask] = useState<ResumePrivacyMask>(createDefaultPrivacyMask);
	const [shareDirty, setShareDirty] = useState(false);

	// 浮层与抽屉状态
	const [publishOpen, setPublishOpen] = useState(false);
	const [historyOpen, setHistoryOpen] = useState(false);
	const [previewRevision, setPreviewRevision] = useState<ResumeRevisionDTO | null>(null);
	const [importOpen, setImportOpen] = useState(false);
	const [importTargetSectionId, setImportTargetSectionId] = useState<string | undefined>();
	const [templatePopoverOpen, setTemplatePopoverOpen] = useState(false);

	// 预览区缩放与左右联动状态
	const [selectedBlockId, setSelectedBlockId] = useState("");
	const [hoveredBlockId, setHoveredBlockId] = useState("");
	const [zoomMode, setZoomMode] = useState<"fit" | "full">("fit");
	const [fitZoom, setFitZoom] = useState(0.6);
	const [pagination, setPagination] = useState<ResumePaginationInfo>({ count: 1, fill: 0.6 });

	const docScrollRef = useRef<HTMLDivElement>(null);
	const pvScrollRef = useRef<HTMLDivElement>(null);
	const pvHoverRef = useRef(false);
	const lockSyncUntilRef = useRef(0);
	const rafSyncRef = useRef(0);
	const hydratedRef = useRef<string | null>(null);

	const hydrateFromServer = useCallback((d: NonNullable<typeof detailQuery.data>) => {
		setTitle(d.title);
		setLocale(d.locale);
		setTemplateId(d.template_id);
		setThemeConfig(d.theme_config);
		setDoc(d.draft_doc);
		setVersion(d.version);
		setDirty(false);
		setConflictOpen(false);
		setUndoStack([]);
		setRedoStack([]);
		setShareEnabled(d.is_primary_public);
		setShareAllowPDF(d.public_allow_pdf);
		setShareMask({
			...createDefaultPrivacyMask(),
			...d.public_privacy_mask,
		});
		setShareDirty(false);
	}, []);

	useEffect(() => {
		if (!detailQuery.data) return;
		if (
			hydratedRef.current === `${detailQuery.data.id}:${detailQuery.data.version}` &&
			!dirty
		) {
			return;
		}
		if (hydratedRef.current === null || !dirty) {
			hydratedRef.current = `${detailQuery.data.id}:${detailQuery.data.version}`;
			hydrateFromServer(detailQuery.data);
		}
	}, [detailQuery.data, dirty, hydrateFromServer]);

	// 右侧预览栏自适应宽度缩放
	const hasDoc = doc !== null;
	useEffect(() => {
		if (!hasDoc) return;
		const el = pvScrollRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const update = () => {
			const w = el.clientWidth;
			if (!w) return;
			const z = Math.round(Math.max(0.42, Math.min(1, (w - 36) / 794)) * 1000) / 1000;
			setFitZoom(z);
		};
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, [hasDoc]);

	const handleDocChange = useCallback(
		(updater: (prev: ResumeDocument) => ResumeDocument) => {
			setDoc((prev) => {
				if (!prev) return prev;
				const next = updater(prev);
				if (next === prev) return prev;
				setUndoStack((stack) => [...stack.slice(-39), prev]);
				setRedoStack([]);
				markDraftChanged();
				return next;
			});
		},
		[markDraftChanged],
	);

	const handleUndo = useCallback(() => {
		setUndoStack((stack) => {
			if (stack.length === 0 || !doc) return stack;
			const prev = stack[stack.length - 1];
			if (!prev) return stack;
			setRedoStack((r) => [...r.slice(-39), doc]);
			setDoc(prev);
			markDraftChanged();
			return stack.slice(0, -1);
		});
	}, [doc, markDraftChanged]);

	const handleRedo = useCallback(() => {
		setRedoStack((stack) => {
			if (stack.length === 0 || !doc) return stack;
			const next = stack[stack.length - 1];
			if (!next) return stack;
			setUndoStack((u) => [...u.slice(-39), doc]);
			setDoc(next);
			markDraftChanged();
			return stack.slice(0, -1);
		});
	}, [doc, markDraftChanged]);

	// 保存工作稿（支持冲突覆盖传自定义版本号）
	const saveDraft = useCallback(
		async (overrideVersion?: number) => {
			if (!doc) return null;
			const submittedRevision = editRevision.current;
			try {
				const updated = await saveMutation.mutateAsync({
					expected_version: overrideVersion ?? version,
					title: title.trim() || "未命名简历",
					locale,
					template_id: templateId,
					theme_config: themeConfig,
					draft_doc: doc,
				});
				hydratedRef.current = `${updated.id}:${updated.version}`;
				setVersion(updated.version);
				setConflictOpen(false);
				// 服务器确认的是提交时的草稿，不可把在途时的新输入标为已保存或继续发布。
				if (editRevision.current !== submittedRevision) return null;
				setDirty(false);
				return updated;
			} catch (err) {
				if (err instanceof ApiError && err.status === 409) {
					setConflictOpen(true);
					toast.error("工作稿已在别处更新（409 版本冲突），请先处理冲突");
					return null;
				}
				toast.error(resumeErrorMessage(err, "保存工作稿失败"));
				return null;
			}
		},
		[doc, version, title, locale, templateId, themeConfig, saveMutation],
	);

	// 快捷键：⌘S / Ctrl+S 保存，⌘Z / ⇧⌘Z 撤销重做
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			const meta = e.metaKey || e.ctrlKey;
			if (!meta) return;
			if (e.key.toLowerCase() === "s") {
				e.preventDefault();
				if (dirty && !saveMutation.isPending) {
					void saveDraft().then((res) => {
						if (res) toast.success("工作稿已保存");
					});
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [dirty, saveMutation.isPending, saveDraft]);

	// 左侧滚动同步右侧预览位置
	const syncPreviewScroll = useCallback(() => {
		const sc = docScrollRef.current;
		const pv = pvScrollRef.current;
		if (!sc || !pv || pvHoverRef.current || Date.now() < lockSyncUntilRef.current) return;
		const st = sc.getBoundingClientRect();
		const anchorLine = st.top + Math.min(160, sc.clientHeight * 0.22);
		const els = Array.from(sc.querySelectorAll<HTMLElement>("[data-pv]"));
		let cur = els[0];
		for (const el of els) {
			const rect = el.getBoundingClientRect();
			if (rect.height > 0 && rect.top <= anchorLine) cur = el;
		}
		if (!cur) return;
		const id = cur.getAttribute("data-pv");
		if (!id) return;
		const blk = pv.querySelector<HTMLElement>(`[data-b="${CSS.escape(id)}"]`);
		if (!blk) return;
		const r = cur.getBoundingClientRect();
		const frac = Math.min(1, Math.max(0, (anchorLine - r.top) / Math.max(1, r.height)));
		const br = blk.getBoundingClientRect();
		const pr = pv.getBoundingClientRect();
		const target =
			pv.scrollTop +
			(br.top - pr.top) +
			frac * br.height -
			pv.clientHeight * ((anchorLine - st.top) / Math.max(1, sc.clientHeight));
		pv.scrollTop = sc.scrollTop < 4 ? 0 : Math.max(0, target);
	}, []);

	const handleDocScroll = () => {
		if (rafSyncRef.current) return;
		rafSyncRef.current = window.requestAnimationFrame(() => {
			rafSyncRef.current = 0;
			syncPreviewScroll();
		});
	};

	// 右侧点击纸面某块 → 左侧平滑滚动并选中对应条目
	const handlePickPaperBlock = useCallback((sectionId: string, blockId: string) => {
		const pid = blockId || sectionId;
		setSelectedBlockId(pid);
		const sc = docScrollRef.current;
		if (!sc) return;
		const escaped = CSS.escape(pid);
		const el =
			sc.querySelector<HTMLElement>(`[data-pv="${escaped}"]`) ??
			sc.querySelector<HTMLElement>(`[data-item="${escaped}"]`) ??
			sc.querySelector<HTMLElement>(`[data-section="${CSS.escape(sectionId)}"]`);
		if (!el) return;
		lockSyncUntilRef.current = Date.now() + 900;
		const top =
			sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 110;
		const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		sc.scrollTo({ top: Math.max(0, top), behavior: reduced ? "auto" : "smooth" });
	}, []);

	const handlePublishConfirm = async (note: string) => {
		let curVer = version;
		if (dirty) {
			const saved = await saveDraft();
			if (!saved) return;
			curVer = saved.version;
		}
		try {
			const published = await publishMutation.mutateAsync({
				expected_version: curVer,
				note,
			});
			hydratedRef.current = `${published.id}:${published.version}`;
			setVersion(published.version);
			setPublishOpen(false);
			toast.success("已发布新版本并生成历史快照");
		} catch (err) {
			if (err instanceof ApiError && err.status === 409) {
				setConflictOpen(true);
			}
			toast.error(resumeErrorMessage(err, "发布失败"));
		}
	};

	const handleSaveShareSettings = async () => {
		if (!detailQuery.data) return;
		let curVer = version;
		if (dirty) {
			const saved = await saveDraft();
			if (!saved) return;
			curVer = saved.version;
		}
		try {
			const updated = await setPrimaryMutation.mutateAsync({
				id: resumeId,
				payload: {
					expected_version: curVer,
					enabled: shareEnabled,
					public_privacy_mask: shareMask,
					public_allow_pdf: shareAllowPDF,
				},
			});
			hydratedRef.current = `${updated.id}:${updated.version}`;
			setVersion(updated.version);
			setShareDirty(false);
			toast.success(shareEnabled ? "公开主简历与脱敏设置已生效" : "已取消公开主简历");
		} catch (err) {
			if (err instanceof ApiError && err.status === 409) {
				setConflictOpen(true);
			}
			toast.error(resumeErrorMessage(err, "保存公开设置失败"));
		}
	};

	const [exportingPDF, setExportingPDF] = useState(false);

	const handleExportPDF = async (target: "draft" | "published") => {
		if (target === "draft" && dirty && detailQuery.data) {
			const saved = await saveDraft(detailQuery.data.version);
			if (!saved) return;
		}
		setExportingPDF(true);
		try {
			const safe = (title || "resume").replace(/[\\/:*?"<>|]/g, "-");
			const res = await downloadResumePDF(
				`/me/resumes/${encodeURIComponent(resumeId)}/pdf?target=${target}`,
				`${safe}-${target}.pdf`,
			);
			toast.success(`已导出 PDF（${res.pageCount} 页${res.cacheHit ? " · 命中缓存" : ""}）`);
		} catch (err) {
			if (err instanceof ApiError && err.status === 503) {
				toast.error("服务端 PDF 渲染服务暂未启用或繁忙，可使用「浏览器打印」兜底");
			} else {
				toast.error(resumeErrorMessage(err, "导出 PDF 失败"));
			}
		} finally {
			setExportingPDF(false);
		}
	};
	const handleExportJSON = async (target: "draft" | "published") => {
		try {
			const data = await exportMyResumeJSON(resumeId, target);
			const safe = (data.title || "resume").replace(/[\\/:*?"<>|]/g, "-");
			downloadJSONFile(`${safe}-${target}.json`, data);
			toast.success("已导出 Schema v1 JSON 备份");
		} catch (err) {
			toast.error(resumeErrorMessage(err, "导出 JSON 失败"));
		}
	};

	const handleConflictReload = async () => {
		const res = await detailQuery.refetch();
		if (res.data) {
			hydratedRef.current = `${res.data.id}:${res.data.version}`;
			hydrateFromServer(res.data);
			toast.success("已载入最新工作稿");
		}
	};

	const handleConflictOverwrite = async () => {
		const res = await detailQuery.refetch();
		if (!res.data) return;
		const saved = await saveDraft(res.data.version);
		if (saved) toast.success("已用你的修改覆盖最新工作稿");
	};

	// 计算右侧预览纸面的文档、模板、主题与说明条（编辑 / 分享 / 历史只读三态统一）
	const previewState = useMemo(() => {
		const server = detailQuery.data;
		if (!doc || !server) return null;

		if (historyOpen && previewRevision) {
			return {
				doc: previewRevision.doc_snapshot,
				locale: previewRevision.locale,
				tpl: previewRevision.template_id,
				theme: previewRevision.theme_config,
				locked: true,
				captionTitle: `第 ${previewRevision.revision_no} 版 · 只读`,
				captionDetail: `${new Date(previewRevision.created_at).toLocaleDateString("zh-CN")} · ${previewRevision.note || "常规发布"}`,
				canBackToDraft: true,
			};
		}

		if (mode === "share") {
			const baseDoc = server.published_doc ?? doc;
			const maskedDoc = applyResumePrivacyMask(baseDoc, shareMask);
			const hiddenLabels: string[] = [];
			if (shareMask.hide_phone) hiddenLabels.push("手机号");
			if (shareMask.hide_wechat) hiddenLabels.push("微信");
			if (shareMask.hide_email) hiddenLabels.push("邮箱");
			if (shareMask.hide_location) hiddenLabels.push("所在地");
			if (shareMask.hide_avatar) hiddenLabels.push("头像");
			if (shareMask.hide_salary) hiddenLabels.push("期望薪资");
			if (!shareMask.show_personal_info) hiddenLabels.push("个人信息");
			if (shareMask.alias_org) hiddenLabels.push("真实公司名");
			const hiddenSecCount = shareMask.hidden_section_ids?.length ?? 0;
			if (hiddenSecCount > 0) hiddenLabels.push(`${hiddenSecCount} 个区块`);
			const hiddenBulletCount = shareMask.hidden_bullet_ids?.length ?? 0;
			if (hiddenBulletCount > 0) hiddenLabels.push(`${hiddenBulletCount} 条要点`);

			return {
				doc: maskedDoc,
				locale: server.published_presentation?.locale ?? locale,
				tpl: server.published_presentation?.template_id ?? templateId,
				theme: server.published_presentation?.theme_config ?? themeConfig,
				locked: true,
				captionTitle: server.is_published
					? "公开访客看到的发布版"
					: "尚未发布（暂以当前工作稿预览脱敏效果）",
				captionDetail:
					hiddenLabels.length > 0
						? `不显示：${hiddenLabels.join("、")}`
						: "没有隐藏任何内容",
				canBackToDraft: false,
			};
		}

		return {
			doc,
			locale,
			tpl: templateId,
			theme: themeConfig,
			locked: false,
			captionTitle: "",
			captionDetail: "",
			canBackToDraft: false,
		};
	}, [
		doc,
		locale,
		detailQuery.data,
		historyOpen,
		previewRevision,
		mode,
		shareMask,
		templateId,
		themeConfig,
	]);

	if (!canManageSelf) {
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty title="暂无简历编辑权限" description="当前账号缺少 resume:self 权限。" />
			</PageShell>
		);
	}

	if (detailQuery.isLoading || !doc || !previewState) {
		return (
			<PageShell className="max-w-6xl space-y-4 py-8">
				<Skeleton className="h-12 w-full" />
				<div className="grid gap-6 lg:grid-cols-2">
					<Skeleton className="h-170 w-full" />
					<Skeleton className="h-170 w-full" />
				</div>
			</PageShell>
		);
	}

	if (detailQuery.isError || !detailQuery.data) {
		return (
			<PageShell className="max-w-3xl py-16">
				<Empty
					title="无法加载该简历"
					description={resumeErrorMessage(detailQuery.error, "简历不存在或无权访问。")}
					action={
						<Button variant="secondary" asChild>
							<Link to="/resumes">返回我的简历</Link>
						</Button>
					}
				/>
			</PageShell>
		);
	}

	const detail = detailQuery.data;
	const importTarget = importOpen
		? doc.sections.find((s) =>
				importTargetSectionId ? s.id === importTargetSectionId : s.type === "projects",
			)
		: undefined;
	const cannotCreateSection = !importTarget && doc.sections.length >= MAX_RESUME_SECTIONS;
	const importCapacity = cannotCreateSection
		? 0
		: Math.max(0, MAX_SECTION_ITEMS - (importTarget?.items.length ?? 0));
	const importLimitMessage = cannotCreateSection
		? `已有 ${MAX_RESUME_SECTIONS} 个区块，无法再创建项目区块。请先移除一个区块。`
		: `此区块已有 ${MAX_SECTION_ITEMS} 个项目，请先移除条目再导入。`;

	const handleImportProjects = (items: ResumeSectionItem[]) => {
		if (items.length > importCapacity) {
			toast.error(
				importCapacity === 0
					? importLimitMessage
					: `此区块还可导入 ${importCapacity} 个项目，请重新选择。`,
			);
			return false;
		}
		handleDocChange((prev) => {
			if (importTarget) {
				return {
					...prev,
					sections: prev.sections.map((s) =>
						s.id === importTarget.id ? { ...s, items: [...items, ...s.items] } : s,
					),
				};
			}
			return {
				...prev,
				sections: [...prev.sections, { ...createEmptySection("projects"), items }],
			};
		});
		return true;
	};
	const hasUnpublished = dirty || detail.has_unpublished_changes;
	const fillPct = Math.round(pagination.fill * 100);
	const canSqueeze =
		!previewState.locked &&
		pagination.count > 1 &&
		pagination.fill > 0 &&
		pagination.fill < 0.45;
	const fillText =
		pagination.count <= 1
			? fillPct >= 95
				? "1 页已基本排满"
				: `第 1 页用了 ${fillPct}%`
			: fillPct >= 95
				? `${pagination.count} 页都排满了`
				: `共 ${pagination.count} 页 · 最后一页用了 ${fillPct}%`;

	return (
		<div className="flex h-[calc(100vh-4rem)] min-h-170 flex-col overflow-hidden bg-background print:h-auto print:overflow-visible">
			{/* 顶栏（对齐 UED `eb-top`） */}
			<header className="mx-auto flex h-14 w-full max-w-440 shrink-0 items-center gap-3 px-4 print:hidden">
				<Link
					to="/resumes"
					aria-label="返回我的简历"
					className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
				>
					<ArrowLeft className="size-4" />
				</Link>

				<input
					aria-label="简历管理标题"
					value={title}
					onChange={(e) => {
						setTitle(e.target.value);
						markDraftChanged();
					}}
					className="min-w-28 max-w-64 rounded-lg bg-transparent px-2 py-1 font-semibold text-base outline-none transition-colors hover:bg-muted/70 focus:bg-card focus:ring-1 focus:ring-foreground"
				/>

				<span
					role="status"
					className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex"
				>
					<span
						className={`size-1.5 rounded-full ${
							saveMutation.isPending
								? "animate-pulse bg-muted-foreground"
								: dirty
									? "bg-warning"
									: "bg-success"
						}`}
					/>
					{saveMutation.isPending
						? "保存中…"
						: dirty
							? "有未保存修改"
							: `已保存 · v${version}`}
				</span>

				<div className="ml-auto flex items-center gap-1">
					<span className="mr-1 hidden items-center sm:inline-flex">
						<button
							type="button"
							aria-label="撤销"
							title="撤销"
							disabled={undoStack.length === 0}
							onClick={handleUndo}
							className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35"
						>
							<Undo2 className="size-4" />
						</button>
						<button
							type="button"
							aria-label="重做"
							title="重做"
							disabled={redoStack.length === 0}
							onClick={handleRedo}
							className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-35"
						>
							<Redo2 className="size-4" />
						</button>
					</span>

					{dirty && (
						<Button
							size="sm"
							variant="ghost"
							disabled={saveMutation.isPending}
							onClick={() => {
								void saveDraft().then((res) => {
									if (res) toast.success("工作稿已保存");
								});
							}}
						>
							<Save className="size-3.5" />
							保存
						</Button>
					)}

					<button
						type="button"
						aria-pressed={historyOpen}
						onClick={() => setHistoryOpen((v) => !v)}
						className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all ${
							historyOpen
								? "bg-card text-foreground shadow-sm ring-1 ring-border"
								: "text-muted-foreground hover:bg-muted hover:text-foreground"
						}`}
					>
						<History className="size-3.5" />
						历史
					</button>

					<button
						type="button"
						aria-pressed={mode === "share"}
						onClick={() => setMode((m) => (m === "share" ? "edit" : "share"))}
						className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all ${
							mode === "share"
								? "bg-card text-foreground shadow-sm ring-1 ring-border"
								: "text-muted-foreground hover:bg-muted hover:text-foreground"
						}`}
					>
						<Link2 className="size-3.5" />
						分享
					</button>

					{/* 导出 Popover */}
					<Popover>
						<PopoverTrigger asChild>
							<button
								type="button"
								className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
							>
								<Download className="size-3.5" />
								导出
							</button>
						</PopoverTrigger>
						<PopoverContent align="end" className="w-72 space-y-2 p-3">
							<div className="flex items-baseline justify-between px-1">
								<span className="font-semibold text-sm">导出简历</span>
								<span className="font-mono text-[11px] text-muted-foreground">
									{themeConfig.paper_size} · {pagination.count} 页
								</span>
							</div>
							<button
								type="button"
								disabled={exportingPDF}
								onClick={() => void handleExportPDF("draft")}
								className="flex w-full items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:opacity-50"
							>
								<Download className="size-4 shrink-0 text-muted-foreground" />
								<div>
									<p className="font-medium text-sm">
										{exportingPDF ? "正在生成 PDF..." : "导出工作稿 PDF"}
									</p>
									<p className="text-xs text-muted-foreground">
										服务端 Chromium 渲染矢量 A4 PDF（自动先保存草稿）
									</p>
								</div>
							</button>
							{detail.is_published && (
								<button
									type="button"
									disabled={exportingPDF}
									onClick={() => void handleExportPDF("published")}
									className="flex w-full items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:opacity-50"
								>
									<Download className="size-4 shrink-0 text-muted-foreground" />
									<div>
										<p className="font-medium text-sm">导出发布版 PDF</p>
										<p className="text-xs text-muted-foreground">
											与已发布快照一致，支持内容寻址缓存秒下
										</p>
									</div>
								</button>
							)}
							<button
								type="button"
								onClick={() => window.print()}
								className="flex w-full items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted"
							>
								<Printer className="size-4 shrink-0 text-muted-foreground" />
								<div>
									<p className="font-medium text-sm">浏览器打印 / 另存为 PDF</p>
									<p className="text-xs text-muted-foreground">
										轻量本地兜底打印当前白纸 A4 排版
									</p>
								</div>
							</button>
							<button
								type="button"
								onClick={() => void handleExportJSON("draft")}
								className="flex w-full items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted"
							>
								<FileJson className="size-4 shrink-0 text-muted-foreground" />
								<div>
									<p className="font-medium text-sm">导出工作稿 JSON</p>
									<p className="text-xs text-muted-foreground">
										标准 Schema v1 备份，可重新导入
									</p>
								</div>
							</button>
							{detail.is_published && (
								<button
									type="button"
									onClick={() => void handleExportJSON("published")}
									className="flex w-full items-center gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left transition-colors hover:bg-muted"
								>
									<FileJson className="size-4 shrink-0 text-muted-foreground" />
									<div>
										<p className="font-medium text-sm">导出发布版 JSON</p>
										<p className="text-xs text-muted-foreground">
											与公开页内容一致
										</p>
									</div>
								</button>
							)}
						</PopoverContent>
					</Popover>

					<Button size="sm" className="ml-1" onClick={() => setPublishOpen(true)}>
						<span>发布</span>
						{hasUnpublished && (
							<span
								aria-hidden="true"
								title="有未发布改动"
								className="ml-1 inline-block size-1.5 rounded-full bg-warning"
							/>
						)}
					</Button>
				</div>
			</header>

			{/* 409 版本冲突提示条 */}
			{conflictOpen && (
				<div
					role="alert"
					className="mx-auto mb-3 flex w-full max-w-432 shrink-0 flex-wrap items-center gap-3 rounded-2xl bg-warning/15 px-4 py-3 text-sm ring-1 ring-warning/30 print:hidden"
				>
					<AlertTriangle className="size-5 shrink-0 text-warning" />
					<div className="min-w-0 flex-1">
						<p className="font-semibold">工作稿已在别处更新</p>
						<p className="text-xs text-muted-foreground">
							另一个窗口或 MCP 工具已写入更新版本（409
							乐观锁冲突）。你可以载入最新版本，或用当前页面修改覆盖保存。
						</p>
					</div>
					<div className="flex gap-2">
						<Button size="sm" variant="secondary" onClick={handleConflictOverwrite}>
							用我的修改覆盖
						</Button>
						<Button size="sm" onClick={handleConflictReload}>
							载入最新版本
						</Button>
					</div>
				</div>
			)}

			{/* 主工作区：左文档 / 分享面板 + 右实时 A4 预览 */}
			<div className="mx-auto grid min-h-0 w-full max-w-440 flex-1 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_clamp(460px,42vw,820px)] print:block">
				{/* 左侧滚动区 */}
				<div
					ref={docScrollRef}
					onScroll={mode === "edit" ? handleDocScroll : undefined}
					className="overflow-y-auto overflow-x-hidden px-4 pt-2 pb-24 sm:px-6 print:hidden"
				>
					{mode === "share" ? (
						<SharePanel
							resume={detail}
							username={me?.username}
							enabled={shareEnabled}
							allowPDF={shareAllowPDF}
							mask={shareMask}
							isDirty={shareDirty}
							isSaving={setPrimaryMutation.isPending}
							onChangeEnabled={(v) => {
								setShareEnabled(v);
								setShareDirty(true);
							}}
							onChangeAllowPDF={(v) => {
								setShareAllowPDF(v);
								setShareDirty(true);
							}}
							onChangeMask={(m) => {
								setShareMask(m);
								setShareDirty(true);
							}}
							onSave={handleSaveShareSettings}
							onBackToEdit={() => setMode("edit")}
						/>
					) : (
						<DocumentEditorCanvas
							doc={doc}
							locale={locale}
							selectedBlockId={selectedBlockId}
							onSelectBlock={setSelectedBlockId}
							onHoverBlock={setHoveredBlockId}
							onChangeDoc={handleDocChange}
							onOpenProjectImport={(secId) => {
								setImportTargetSectionId(secId);
								setImportOpen(true);
							}}
						/>
					)}
				</div>

				{/* 右侧实时 A4 预览栏 */}
				<aside
					aria-label="A4 实时预览"
					className="hidden min-h-0 flex-col overflow-hidden rounded-2xl bg-muted/65 mr-4 mb-4 xl:flex print:m-0 print:flex print:overflow-visible print:bg-transparent"
				>
					{/* 预览栏顶栏：七套模板缩略图网格 + 样式设置 + 页数 + 适应/100% */}
					<div className="flex shrink-0 items-center gap-2 px-3.5 py-2.5 print:hidden">
						<Popover
							open={templatePopoverOpen}
							onOpenChange={(next) => {
								if (!previewState.locked) setTemplatePopoverOpen(next);
							}}
						>
							<PopoverTrigger asChild>
								<button
									type="button"
									disabled={previewState.locked}
									title={
										previewState.locked
											? "当前显示的是已发布快照的模板"
											: "切换简历模板"
									}
									className="inline-flex h-7 items-center gap-1.5 rounded-full bg-card px-3 text-xs font-medium text-foreground shadow-xs ring-1 ring-border/60 transition-opacity disabled:opacity-60"
								>
									<span>{getResumeTemplateName(previewState.tpl)}</span>
									<ChevronDown className="size-3.5 text-muted-foreground" />
								</button>
							</PopoverTrigger>
							<PopoverContent
								align="start"
								className="w-116 p-3"
								style={{ maxInlineSize: "min(464px, calc(100vw - 1rem))" }}
							>
								<div className="grid grid-cols-4 gap-2">
									{RESUME_TEMPLATES.map((tpl) => {
										const active = templateId === tpl.id;
										return (
											<button
												key={tpl.id}
												type="button"
												onClick={() => {
													setTemplateId(tpl.id);
													markDraftChanged();
													setTemplatePopoverOpen(false);
												}}
												className={`flex min-w-0 flex-col items-start gap-1 rounded-xl p-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
													active ? "bg-muted/80" : ""
												}`}
											>
												<span
													className={`rp-sheet-surface pointer-events-none block h-[124px] w-[88px] shrink-0 overflow-hidden rounded-[2px] ${
														active ? "ring-2 ring-foreground" : ""
													}`}
												>
													<ResumePaper
														document={doc}
														templateId={tpl.id}
														themeConfig={themeConfig}
														locale={locale}
														zoom={88 / 794}
														flat
														firstPageOnly
													/>
												</span>
												<span className="truncate font-semibold text-xs leading-tight">
													{tpl.name}
												</span>
												<span className="truncate text-[11px] text-muted-foreground">
													{tpl.shortTag}
												</span>
											</button>
										);
									})}
								</div>
							</PopoverContent>
						</Popover>

						{/* 样式调节（强调色 / 字号 / 纸张 / 页边距） */}
						{!previewState.locked && (
							<Popover>
								<PopoverTrigger asChild>
									<button
										type="button"
										className="inline-flex h-7 items-center gap-1.5 rounded-full bg-card px-2.5 text-xs text-muted-foreground shadow-xs ring-1 ring-border/60 transition-colors hover:text-foreground"
									>
										<Palette className="size-3.5" />
										<span>版式</span>
									</button>
								</PopoverTrigger>
								<PopoverContent align="start" className="w-72 space-y-4 p-4">
									<div className="space-y-2">
										<p className="text-xs text-muted-foreground">强调色</p>
										<div className="flex items-center gap-2">
											{RESUME_ACCENT_SWATCHES.map((sw) => {
												const active =
													themeConfig.accent_color.toLowerCase() ===
													sw.color.toLowerCase();
												return (
													<button
														key={sw.color}
														type="button"
														aria-label={sw.label}
														aria-pressed={active}
														onClick={() => {
															setThemeConfig((t) => ({
																...t,
																accent_color: sw.color,
															}));
															markDraftChanged();
														}}
														className={`size-6 rounded-full transition-shadow ${
															active
																? "ring-2 ring-foreground ring-offset-2 ring-offset-popover"
																: "ring-1 ring-border"
														}`}
														style={{ backgroundColor: sw.color }}
													/>
												);
											})}
										</div>
									</div>

									<div className="space-y-2">
										<p className="text-xs text-muted-foreground">字号档位</p>
										<div className="inline-flex rounded-full bg-muted p-0.5">
											{(
												[
													["compact", "紧凑"],
													["normal", "标准"],
													["relaxed", "宽松"],
												] as const
											).map(([scale, label]) => (
												<button
													key={scale}
													type="button"
													onClick={() => {
														setThemeConfig((t) => ({
															...t,
															font_scale: scale,
														}));
														markDraftChanged();
													}}
													className={`h-7 rounded-full px-3 text-xs transition-colors ${
														themeConfig.font_scale === scale
															? "bg-card font-medium text-foreground shadow-xs"
															: "text-muted-foreground"
													}`}
												>
													{label}
												</button>
											))}
										</div>
									</div>

									<div className="space-y-2">
										<div className="flex items-center justify-between text-xs">
											<span className="text-muted-foreground">页边距</span>
											<span className="font-mono">
												{themeConfig.page_margin_mm} mm
											</span>
										</div>
										<input
											type="range"
											min={8}
											max={24}
											step={1}
											value={themeConfig.page_margin_mm}
											onChange={(e) => {
												setThemeConfig((t) => ({
													...t,
													page_margin_mm: Number(e.target.value),
												}));
												markDraftChanged();
											}}
											className="w-full accent-foreground"
										/>
									</div>

									<div className="flex items-center justify-between">
										<span className="text-xs text-muted-foreground">纸张</span>
										<div className="inline-flex rounded-full bg-muted p-0.5">
											{(["A4", "Letter"] as const).map((sz) => (
												<button
													key={sz}
													type="button"
													onClick={() => {
														setThemeConfig((t) => ({
															...t,
															paper_size: sz,
														}));
														markDraftChanged();
													}}
													className={`h-6 rounded-full px-2.5 font-mono text-xs ${
														themeConfig.paper_size === sz
															? "bg-card font-medium text-foreground shadow-xs"
															: "text-muted-foreground"
													}`}
												>
													{sz}
												</button>
											))}
										</div>
									</div>
								</PopoverContent>
							</Popover>
						)}

						<span className="ml-auto font-mono text-xs text-muted-foreground">
							{previewState.theme.paper_size || "A4"} · {pagination.count} 页
						</span>

						<div className="inline-flex rounded-full bg-card p-0.5 ring-1 ring-border/60">
							{(
								[
									["fit", "适应"],
									["full", "100%"],
								] as const
							).map(([zm, label]) => (
								<button
									key={zm}
									type="button"
									onClick={() => setZoomMode(zm)}
									className={`h-6 rounded-full px-2.5 text-[11.5px] transition-colors ${
										zoomMode === zm
											? "bg-foreground text-background"
											: "text-muted-foreground hover:text-foreground"
									}`}
								>
									{label}
								</button>
							))}
						</div>
					</div>

					{/* 分享视角或历史只读快照说明条 */}
					{previewState.captionTitle && (
						<div className="mx-3.5 mb-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl bg-card px-3 py-2 text-xs shadow-xs print:hidden">
							<strong className="font-semibold">{previewState.captionTitle}</strong>
							<span className="text-muted-foreground">
								{previewState.captionDetail}
							</span>
							{previewState.canBackToDraft && (
								<Button
									size="sm"
									variant="secondary"
									className="ml-auto h-6 px-2.5 text-xs"
									onClick={() => setPreviewRevision(null)}
								>
									回到工作稿
								</Button>
							)}
						</div>
					)}

					{/* 纸面滚动区 */}
					<div
						ref={pvScrollRef}
						onPointerEnter={() => {
							pvHoverRef.current = true;
						}}
						onPointerLeave={() => {
							pvHoverRef.current = false;
						}}
						className={`flex flex-1 overflow-auto px-4 pt-1 pb-6 print:overflow-visible print:p-0 ${
							zoomMode === "full" ? "justify-start" : "justify-center"
						}`}
					>
						<ResumePaper
							document={previewState.doc}
							templateId={previewState.tpl}
							themeConfig={previewState.theme}
							locale={previewState.locale}
							zoom={zoomMode === "full" ? 1 : fitZoom}
							gap={16}
							selectedBlockId={previewState.locked ? "" : selectedBlockId}
							hoveredBlockId={previewState.locked ? "" : hoveredBlockId}
							onPickBlock={previewState.locked ? undefined : handlePickPaperBlock}
							onPaginationChange={setPagination}
						/>
					</div>

					{/* 预览底部页数与末页压缩提示 */}
					<div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/60 px-3.5 py-2.5 text-xs text-muted-foreground print:hidden">
						<span>{fillText}</span>
						{canSqueeze && (
							<div className="ml-auto flex items-center gap-2">
								{themeConfig.font_scale !== "compact" && (
									<button
										type="button"
										onClick={() => {
											setThemeConfig((t) => ({
												...t,
												font_scale: "compact",
											}));
											markDraftChanged();
										}}
										className="text-primary underline underline-offset-3"
									>
										换紧凑字号试试
									</button>
								)}
								{themeConfig.page_margin_mm > 12 && (
									<button
										type="button"
										onClick={() => {
											setThemeConfig((t) => ({
												...t,
												page_margin_mm: 12,
											}));
											markDraftChanged();
										}}
										className="text-primary underline underline-offset-3"
									>
										页边距 12 mm
									</button>
								)}
							</div>
						)}
					</div>
				</aside>
			</div>

			{/* 发布确认弹窗 */}
			<PublishDialog
				open={publishOpen}
				onOpenChange={setPublishOpen}
				draftDoc={doc}
				publishedDoc={detail.published_doc}
				draftTemplateId={templateId}
				publishedTemplateId={detail.published_presentation?.template_id}
				nextRevisionNo={detail.is_published ? detail.version + 1 : 1}
				isPending={saveMutation.isPending || publishMutation.isPending}
				onConfirmPublish={handlePublishConfirm}
			/>

			{/* 历史版本抽屉 */}
			<RevisionsDrawer
				resumeId={resumeId}
				currentVersion={version}
				hasUnpublishedChanges={hasUnpublished}
				open={historyOpen}
				onOpenChange={setHistoryOpen}
				previewRevision={previewRevision}
				onSelectPreviewRevision={setPreviewRevision}
				onRestored={() => {
					hydratedRef.current = null;
					void detailQuery.refetch();
				}}
			/>

			{/* 项目快照导入弹窗 */}
			<ProjectImportDialog
				key={importTargetSectionId}
				capacity={importCapacity}
				fullMessage={importLimitMessage}
				open={importOpen}
				onOpenChange={setImportOpen}
				onImportItems={handleImportProjects}
			/>
		</div>
	);
}
