import type { PostSeriesRef } from "@entities/post/model/types";
import { Cover } from "@features/admin-media/ui/Cover";
import type { PostForm } from "@features/admin-posts/model/schema";
import type { AdminSeriesListItem } from "@features/admin-series/model/types";
import type { EditorHeading } from "@features/editor";
import { useTags } from "@features/tags/api/queries";
import { Link } from "@tanstack/react-router";
import {
	Button,
	Empty,
	Input,
	iconProps,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
	Tag,
	Textarea,
} from "@violet/ui";
import { ExternalLink, Trash2 } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import {
	type Control,
	Controller,
	type FieldErrors,
	type UseFormRegister,
	useWatch,
} from "react-hook-form";
import { toast } from "sonner";
import { PostVersionsTimeline } from "./PostVersionsSheet";

export type EditorSidebarTab = "settings" | "toc" | "versions";

export interface PostEditorSidebarProps {
	control: Control<PostForm>;
	register: UseFormRegister<PostForm>;
	errors?: FieldErrors<PostForm>;
	publication?: ReactNode;
	/** 激活页签受控状态，切换面板不丢编辑内容 */
	activeTab?: EditorSidebarTab;
	onTabChange?: (tab: EditorSidebarTab) => void;
	/** 标记 slug 已被用户手动修改 */
	onSlugManualChange?: () => void;
	/** 实时标题目录与定位回调 */
	headings?: EditorHeading[];
	onSelectHeading?: (index: number) => void;
	/** 文章 ID（新建态为空）与版本恢复回调 */
	postId?: string;
	onVersionRestored?: () => void;
	/** 系列归属：仅在拥有 series:view 时传入 */
	seriesOptions?: AdminSeriesListItem[];
	selectedSeriesId?: string;
	currentSeries?: PostSeriesRef;
	canEditSeries?: boolean;
	seriesPending?: boolean;
	onSeriesChange?: (seriesId: string) => void;
	/** 移到回收站（仅编辑态且有删除权限时提供） */
	onMoveToTrash?: () => void;
	deleting?: boolean;
}

const EXCERPT_SOFT_LIMIT = 160;

/**
 * PostEditorSidebar - 写文章右侧三页签面板（设置 / 目录 / 版本）。
 *
 * 「设置」按画板顺序组织：发布方式、链接、系列及章位、标签、封面、摘要、来源、互动与展示、SEO、回收站。
 */
export function PostEditorSidebar({
	control,
	register,
	errors,
	publication,
	activeTab,
	onTabChange,
	onSlugManualChange,
	headings = [],
	onSelectHeading,
	postId = "",
	onVersionRestored,
	seriesOptions,
	selectedSeriesId = "",
	currentSeries,
	canEditSeries = false,
	seriesPending = false,
	onSeriesChange,
	onMoveToTrash,
	deleting = false,
}: PostEditorSidebarProps) {
	const [internalTab, setInternalTab] = useState<EditorSidebarTab>("settings");
	const [tagInput, setTagInput] = useState("");
	const { data: tags = [] } = useTags();
	const excerpt = useWatch({ control, name: "excerpt" }) ?? "";
	const source = useWatch({ control, name: "source" }) ?? "original";

	const tab = activeTab ?? internalTab;
	const setTab = (next: string) => {
		const value =
			next === "toc" || next === "versions" || next === "settings" ? next : "settings";
		if (onTabChange) onTabChange(value);
		else setInternalTab(value);
	};

	const activeSeriesTitle =
		seriesOptions?.find((s) => s.id === selectedSeriesId)?.title ?? currentSeries?.title;

	return (
		<aside
			aria-label="文章侧栏面板"
			className="flex h-full min-h-0 flex-col rounded-xl border border-edge-hairline bg-card"
		>
			<Tabs value={tab} onValueChange={setTab} className="flex h-full min-h-0 flex-col">
				<div className="shrink-0 border-b border-edge-hairline px-4 pt-3 pb-2">
					<TabsList aria-label="文章侧栏页签" className="grid w-full grid-cols-3">
						<TabsTrigger value="settings">设置</TabsTrigger>
						<TabsTrigger value="toc">目录</TabsTrigger>
						<TabsTrigger value="versions">版本</TabsTrigger>
					</TabsList>
				</div>

				<TabsContent value="settings" className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
					<div className="divide-y divide-edge-hairline">
						{publication ? <div className="py-4">{publication}</div> : null}

						<section className="space-y-2 py-4">
							<Label htmlFor="sidebar-slug">链接</Label>
							<div className="flex items-center rounded-lg border border-edge-hairline bg-muted/40 px-2.5 focus-within:border-ring focus-within:bg-background">
								<span className="shrink-0 select-none font-mono text-xs text-muted-foreground">
									/blog/
								</span>
								<Controller
									control={control}
									name="slug"
									render={({ field }) => (
										<Input
											id="sidebar-slug"
											value={field.value}
											onChange={(e) => {
												onSlugManualChange?.();
												field.onChange(e.target.value);
											}}
											placeholder="url-slug"
											aria-label="链接地址"
											variant="plain"
											controlSize="sm"
											className="font-mono text-xs"
											classNames={{ control: "min-w-0 flex-1 px-0" }}
										/>
									)}
								/>
							</div>
							{errors?.slug ? (
								<p className="text-xs text-destructive">{errors.slug.message}</p>
							) : null}
						</section>

						{seriesOptions !== undefined ? (
							<section className="space-y-2 py-4">
								<div className="flex items-center justify-between gap-2">
									<Label htmlFor="post-series-select">系列</Label>
									{selectedSeriesId ? (
										<Link
											to="/admin/series/$id"
											params={{ id: selectedSeriesId }}
											className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
										>
											编排章节
											<ExternalLink {...iconProps(12)} />
										</Link>
									) : null}
								</div>
								<div className="flex items-center gap-2">
									{canEditSeries && onSeriesChange ? (
										<Select
											value={selectedSeriesId || "none"}
											onValueChange={(v) =>
												onSeriesChange(v === "none" ? "" : v)
											}
											disabled={seriesPending}
										>
											<SelectTrigger
												id="post-series-select"
												controlSize="sm"
												aria-label="所属系列"
												className="min-w-0 flex-1"
											>
												<SelectValue placeholder="未归属系列" />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="none">无系列</SelectItem>
												{seriesOptions.map((s) => (
													<SelectItem key={s.id} value={s.id}>
														{s.title}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									) : (
										<span className="text-sm text-muted-foreground">
											{activeSeriesTitle || "未归属系列"}
										</span>
									)}
									{currentSeries &&
									currentSeries.id === selectedSeriesId &&
									currentSeries.chapter_no ? (
										<span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground tabular-nums">
											第 {currentSeries.chapter_no} 章
										</span>
									) : null}
								</div>
								<p className="text-xs text-muted-foreground">
									章节顺序沿用系列编排，挂入新系列默认追加到末尾。
								</p>
							</section>
						) : null}

						<Controller
							control={control}
							name="tags"
							render={({ field }) => {
								const handleTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
									if (e.key !== "Enter") return;
									e.preventDefault();
									const q = tagInput.trim();
									if (!q) return;
									const matched = tags.find(
										(t) =>
											t.name.toLowerCase() === q.toLowerCase() ||
											t.slug.toLowerCase() === q.toLowerCase(),
									);
									if (!matched) {
										toast.error(`未找到标签「${q}」，请先在标签管理中创建`);
										return;
									}
									if (!field.value.includes(matched.name)) {
										field.onChange([...field.value, matched.name]);
									}
									setTagInput("");
								};
								return (
									<section className="space-y-2 py-4">
										<Label htmlFor="post-tag-input">标签</Label>
										<div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-edge-hairline bg-muted/40 p-1.5 focus-within:border-ring focus-within:bg-background">
											{field.value.map((t) => (
												<Tag
													key={t}
													size="xs"
													onRemove={() =>
														field.onChange(
															field.value.filter((x) => x !== t),
														)
													}
													removeLabel={`移除标签 ${t}`}
												>
													{t}
												</Tag>
											))}
											<input
												id="post-tag-input"
												type="text"
												value={tagInput}
												onChange={(e) => setTagInput(e.target.value)}
												onKeyDown={handleTagKeyDown}
												placeholder="回车添加已有标签"
												className="min-w-24 flex-1 bg-transparent px-1 py-0.5 text-xs outline-none placeholder:text-muted-foreground"
											/>
										</div>
										<div className="flex flex-wrap gap-1">
											{tags
												.filter((t) => !field.value.includes(t.name))
												.slice(0, 8)
												.map((t) => (
													<button
														type="button"
														key={t.id}
														onClick={() =>
															field.onChange([...field.value, t.name])
														}
														className="rounded-full border border-edge-hairline px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-selected-foreground hover:text-link"
													>
														+ {t.name}
													</button>
												))}
										</div>
									</section>
								);
							}}
						/>

						<Controller
							control={control}
							name="cover_image"
							render={({ field }) => (
								<section className="space-y-2 py-4">
									<Label>封面</Label>
									<Cover
										value={field.value}
										onChange={field.onChange}
										onClear={() => field.onChange("")}
										title="选择封面图"
									/>
								</section>
							)}
						/>

						<section className="space-y-2 py-4">
							<div className="flex items-center justify-between">
								<Label htmlFor="excerpt">摘要</Label>
								<span
									className={`text-xs tabular-nums ${
										excerpt.length > EXCERPT_SOFT_LIMIT
											? "text-amber-600 dark:text-amber-400"
											: "text-muted-foreground"
									}`}
								>
									{excerpt.length} / {EXCERPT_SOFT_LIMIT}
								</span>
							</div>
							<Textarea
								id="excerpt"
								{...register("excerpt")}
								placeholder="一句话概括文章内容…"
								rows={3}
								className="text-sm"
							/>
						</section>

						<section className="space-y-3 py-4">
							<Label>来源</Label>
							<Controller
								control={control}
								name="source"
								render={({ field }) => (
									<div
										role="radiogroup"
										aria-label="文章来源"
										className="grid grid-cols-2 gap-1 rounded-full bg-muted p-0.5"
									>
										{(
											[
												{ value: "original", label: "原创" },
												{ value: "repost", label: "转载" },
											] as const
										).map((opt) => {
											const active = field.value === opt.value;
											return (
												<button
													key={opt.value}
													type="button"
													role="radio"
													aria-checked={active}
													onClick={() => field.onChange(opt.value)}
													className={`h-8 rounded-full text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
														active
															? "bg-background text-foreground shadow-xs"
															: "text-muted-foreground hover:text-foreground"
													}`}
												>
													{opt.label}
												</button>
											);
										})}
									</div>
								)}
							/>
							{source === "repost" ? (
								<div className="space-y-1.5">
									<Label
										htmlFor="canonical-url"
										className="text-xs text-muted-foreground"
									>
										原文地址
									</Label>
									<Input
										id="canonical-url"
										{...register("canonical_url")}
										type="url"
										placeholder="https://example.com/original-post"
										aria-invalid={errors?.canonical_url ? true : undefined}
										className="font-mono text-xs"
									/>
									{errors?.canonical_url ? (
										<p className="text-xs text-destructive">
											{errors.canonical_url.message}
										</p>
									) : null}
								</div>
							) : null}
						</section>

						<section className="space-y-3 py-4">
							<p className="text-sm font-medium">互动与展示</p>
							<Controller
								control={control}
								name="allow_comments"
								render={({ field }) => (
									<div className="flex items-start justify-between gap-3">
										<div className="space-y-0.5">
											<Label htmlFor="allow_comments">允许评论</Label>
											<p className="text-xs text-muted-foreground">
												关闭后读者无法在本篇发表自由评论
											</p>
										</div>
										<Switch
											id="allow_comments"
											checked={field.value}
											onCheckedChange={field.onChange}
											aria-label="允许评论"
										/>
									</div>
								)}
							/>
							<Controller
								control={control}
								name="allow_annotations"
								render={({ field }) => (
									<div className="flex items-start justify-between gap-3">
										<div className="space-y-0.5">
											<Label htmlFor="allow_annotations">允许批注</Label>
											<p className="text-xs text-muted-foreground">
												读者可以划线写批注
											</p>
										</div>
										<Switch
											id="allow_annotations"
											checked={field.value}
											onCheckedChange={field.onChange}
											aria-label="允许批注"
										/>
									</div>
								)}
							/>
							<Controller
								control={control}
								name="is_featured"
								render={({ field }) => (
									<div className="flex items-start justify-between gap-3">
										<div className="space-y-0.5">
											<Label htmlFor="is_featured">精选置顶</Label>
											<p className="text-xs text-muted-foreground">
												在公开文章列表中优先展示
											</p>
										</div>
										<Switch
											id="is_featured"
											checked={field.value}
											onCheckedChange={field.onChange}
											aria-label="精选置顶"
										/>
									</div>
								)}
							/>
							<Controller
								control={control}
								name="show_signature"
								render={({ field }) => (
									<div className="flex items-start justify-between gap-3">
										<div className="space-y-0.5">
											<Label htmlFor="show_signature">作者签名</Label>
											<p className="text-xs text-muted-foreground">
												在正文末尾写下文章作者的署名
											</p>
										</div>
										<Switch
											id="show_signature"
											checked={field.value}
											onCheckedChange={field.onChange}
											aria-label="作者签名"
										/>
									</div>
								)}
							/>
						</section>

						<section className="py-4">
							<details className="group">
								<summary className="cursor-pointer list-none text-sm font-medium text-foreground">
									SEO 设置
								</summary>
								<div className="mt-3 space-y-3">
									<div className="space-y-1.5">
										<Label
											htmlFor="seo-title"
											className="text-xs text-muted-foreground"
										>
											SEO 标题
										</Label>
										<Input
											id="seo-title"
											{...register("seo_title")}
											placeholder="留空则用文章标题"
											className="text-sm"
										/>
									</div>
									<div className="space-y-1.5">
										<Label
											htmlFor="seo-desc"
											className="text-xs text-muted-foreground"
										>
											SEO 描述
										</Label>
										<Textarea
											id="seo-desc"
											{...register("seo_description")}
											placeholder="留空则用摘要"
											rows={2}
											className="text-sm"
										/>
									</div>
								</div>
							</details>
						</section>

						{onMoveToTrash ? (
							<section className="pt-4">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={deleting}
									onClick={onMoveToTrash}
									className="-ml-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
								>
									<Trash2 {...iconProps(14)} />
									移到回收站
								</Button>
							</section>
						) : null}
					</div>
				</TabsContent>

				<TabsContent value="toc" className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
					{headings.length === 0 ? (
						<Empty variant="compact" title="正文里还没有标题" />
					) : (
						<nav aria-label="正文目录" className="flex flex-col gap-0.5">
							{headings.map((h, idx) => (
								<button
									key={h.id}
									type="button"
									onClick={() => onSelectHeading?.(idx)}
									className={`rounded-lg py-1.5 pr-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
										h.level <= 2
											? "pl-2 font-medium text-foreground"
											: h.level === 3
												? "pl-5 text-xs text-muted-foreground hover:text-foreground"
												: "pl-8 text-xs text-muted-foreground hover:text-foreground"
									}`}
								>
									<span className="line-clamp-2">{h.text}</span>
								</button>
							))}
						</nav>
					)}
				</TabsContent>

				<TabsContent value="versions" className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
					<PostVersionsTimeline postId={postId} onRestored={onVersionRestored} />
				</TabsContent>
			</Tabs>
		</aside>
	);
}
