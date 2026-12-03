import type { PostSeriesRef } from "@entities/post/model/types";
import { Cover } from "@features/admin-media/ui/Cover";
import type { PostForm } from "@features/admin-posts/model/schema";
import type { AdminSeriesListItem } from "@features/admin-series/model/types";
import type { EditorHeading } from "@features/editor";
import { useTags } from "@features/tags/api/queries";
import { Link } from "@tanstack/react-router";
import {
	Accordion,
	AccordionItem,
	Button,
	Empty,
	Input,
	iconProps,
	Label,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Tag,
	TagInput,
	Textarea,
} from "@violet/ui";
import { ExternalLink, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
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
	/** 具备 tag:create 权限时传入，选中「创建「xxx」」自动落库新标签 */
	onCreateTag?: (name: string) => Promise<string | null>;
	creatingTag?: boolean;
	/** 移到回收站（仅编辑态且有删除权限时提供） */
	onMoveToTrash?: () => void;
	deleting?: boolean;
}

const EXCERPT_SOFT_LIMIT = 160;
const SECTION_LABEL_CLASS = "text-[13px] font-semibold tracking-tight text-foreground";

/**
 * PostEditorSidebar - 写文章右侧 340px 贴边三页签面板（设置 / 目录 / 版本）。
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
	onCreateTag,
	creatingTag = false,
	onMoveToTrash,
	deleting = false,
}: PostEditorSidebarProps) {
	const [internalTab, setInternalTab] = useState<EditorSidebarTab>("settings");
	const { data: tags = [] } = useTags();
	const excerpt = useWatch({ control, name: "excerpt" }) ?? "";
	const source = useWatch({ control, name: "source" }) ?? "original";
	const seoTitle = useWatch({ control, name: "seo_title" }) ?? "";
	const seoDescription = useWatch({ control, name: "seo_description" }) ?? "";
	const hasCustomSeo = Boolean(seoTitle.trim() || seoDescription.trim());

	const tab = activeTab ?? internalTab;
	const setTab = (next: EditorSidebarTab) => {
		if (onTabChange) onTabChange(next);
		else setInternalTab(next);
	};

	const activeSeriesTitle =
		seriesOptions?.find((s) => s.id === selectedSeriesId)?.title ?? currentSeries?.title;

	return (
		<aside aria-label="文章侧栏面板" className="flex h-full min-h-0 flex-col bg-card">
			<div className="shrink-0 px-6 pt-4 pb-3">
				<Segmented<EditorSidebarTab>
					value={tab}
					onValueChange={setTab}
					aria-label="文章侧栏页签"
					variant="soft"
					size="sm"
					rounded="full"
					block
					segments={[
						{ value: "settings", label: "设置" },
						{ value: "toc", label: "目录" },
						{ value: "versions", label: "版本" },
					]}
				/>
			</div>

			{tab === "settings" ? (
				<div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
					<div className="divide-y divide-edge-hairline">
						{publication ? <div className="py-4">{publication}</div> : null}

						<section className="space-y-2 py-4">
							<Label htmlFor="sidebar-slug" className={SECTION_LABEL_CLASS}>
								链接
							</Label>
							<Controller
								control={control}
								name="slug"
								render={({ field }) => (
									<Input
										ref={field.ref}
										id="sidebar-slug"
										leading="/blog/"
										controlSize="sm"
										value={field.value}
										onChange={(e) => {
											onSlugManualChange?.();
											field.onChange(e.target.value);
										}}
										placeholder="url-slug"
										aria-label="文章 slug"
										aria-invalid={errors?.slug ? true : undefined}
										aria-describedby={
											errors?.slug ? "post-slug-error" : undefined
										}
										className="font-mono text-xs"
										classNames={{
											leading: "font-mono text-xs text-muted-foreground",
										}}
									/>
								)}
							/>
							{errors?.slug ? (
								<p id="post-slug-error" className="text-xs text-destructive">
									{errors.slug.message}
								</p>
							) : null}
						</section>

						{seriesOptions !== undefined || currentSeries ? (
							<section className="space-y-2 py-4">
								<div className="flex items-center justify-between gap-2">
									<Label htmlFor="sidebar-series" className={SECTION_LABEL_CLASS}>
										系列
									</Label>
									{selectedSeriesId && canEditSeries ? (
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
								{canEditSeries && seriesOptions && onSeriesChange ? (
									<div className="flex items-center gap-2">
										<div className="min-w-0 flex-1">
											<Select
												value={selectedSeriesId || "__none__"}
												disabled={seriesPending}
												onValueChange={(v) =>
													onSeriesChange(v === "__none__" ? "" : v)
												}
											>
												<SelectTrigger
													id="sidebar-series"
													controlSize="sm"
													aria-label="所属系列"
													className="w-full"
												>
													<SelectValue placeholder="无系列" />
												</SelectTrigger>
												<SelectContent>
													<SelectItem value="__none__">无系列</SelectItem>
													{seriesOptions.map((item) => (
														<SelectItem key={item.id} value={item.id}>
															{item.title}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
										</div>
										{currentSeries?.chapter_no &&
										currentSeries.id === selectedSeriesId ? (
											<span className="shrink-0 rounded-xl bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground tabular-nums">
												第{" "}
												<strong className="font-semibold text-foreground">
													{currentSeries.chapter_no}
												</strong>{" "}
												章
											</span>
										) : null}
									</div>
								) : (
									<div className="flex items-center justify-between rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
										<span className="truncate">
											{activeSeriesTitle ?? "未归属系列"}
										</span>
										{currentSeries?.chapter_no ? (
											<span className="shrink-0 tabular-nums">
												第 {currentSeries.chapter_no} 章
											</span>
										) : null}
									</div>
								)}
							</section>
						) : null}

						<section className="space-y-2 py-4">
							<Label htmlFor="sidebar-tag-input" className={SECTION_LABEL_CLASS}>
								标签
							</Label>
							<Controller
								control={control}
								name="tags"
								render={({ field }) => {
									const selected = field.value ?? [];
									const tagNames = tags.map((t) => t.name);
									const remaining = tags.filter(
										(t) => !selected.includes(t.name),
									);
									return (
										<div className="space-y-2">
											<TagInput
												id="sidebar-tag-input"
												controlSize="sm"
												loading={creatingTag}
												value={selected}
												onValueChange={(next) => {
													const added = next.filter(
														(name) =>
															!selected.some(
																(cur) =>
																	cur.toLowerCase() ===
																	name.toLowerCase(),
															),
													);
													const missing = added.filter(
														(name) =>
															!tags.some(
																(t) =>
																	t.name.toLowerCase() ===
																	name.toLowerCase(),
															),
													);
													if (missing.length === 0 || !onCreateTag) {
														field.onChange(next);
														return;
													}
													// 先更新本地选中态，再自动创建缺失标签；失败时回滚对应项
													field.onChange(next);
													void (async () => {
														let current = next;
														for (const name of missing) {
															const createdName =
																await onCreateTag(name);
															if (createdName) {
																if (createdName !== name) {
																	current = current.map((item) =>
																		item === name
																			? createdName
																			: item,
																	);
																	field.onChange(current);
																}
															} else {
																current = current.filter(
																	(item) => item !== name,
																);
																field.onChange(current);
															}
														}
													})();
												}}
												suggestions={tagNames}
												normalize={(raw) => {
													const trimmed = raw.trim();
													const matched = tags.find(
														(t) =>
															t.name.toLowerCase() ===
															trimmed.toLowerCase(),
													);
													return matched ? matched.name : trimmed;
												}}
												validate={
													onCreateTag
														? undefined
														: (tag) => {
																const exists = tags.some(
																	(t) =>
																		t.name.toLowerCase() ===
																		tag.toLowerCase(),
																);
																return exists
																	? null
																	: `标签「${tag}」不存在，请先在标签管理中创建`;
															}
												}
												onReject={(rejection) => {
													if (rejection.reason === "invalid") {
														toast.info(rejection.message);
													}
												}}
												placeholder="回车添加标签"
												aria-label="添加标签"
											/>
											{remaining.length > 0 && (
												<div className="flex flex-wrap gap-1">
													{remaining.slice(0, 8).map((tag) => (
														<Tag
															key={tag.id}
															size="xs"
															onClick={() =>
																field.onChange([
																	...selected,
																	tag.name,
																])
															}
														>
															+ {tag.name}
														</Tag>
													))}
												</div>
											)}
										</div>
									);
								}}
							/>
						</section>

						<section className="space-y-2 py-4">
							<Label className={SECTION_LABEL_CLASS}>封面</Label>
							<Controller
								control={control}
								name="cover_image"
								render={({ field }) => (
									<Cover value={field.value} onChange={field.onChange} />
								)}
							/>
						</section>

						<section className="space-y-2 py-4">
							<div className="flex items-center justify-between gap-2">
								<Label htmlFor="post-excerpt" className={SECTION_LABEL_CLASS}>
									摘要
								</Label>
								<span
									className={`font-mono text-xs tabular-nums ${
										excerpt.length > EXCERPT_SOFT_LIMIT
											? "text-amber-600 dark:text-amber-400"
											: "text-muted-foreground"
									}`}
								>
									{excerpt.length} / {EXCERPT_SOFT_LIMIT}
								</span>
							</div>
							<Textarea
								id="post-excerpt"
								{...register("excerpt")}
								placeholder="文章简介（留空自动截取正文）"
								rows={3}
								className="text-sm"
							/>
						</section>

						<section className="space-y-3 py-4">
							<Label className={SECTION_LABEL_CLASS}>来源</Label>
							<Controller
								control={control}
								name="source"
								render={({ field }) => (
									<Segmented<"original" | "repost">
										value={field.value}
										onValueChange={field.onChange}
										aria-label="文章来源"
										variant="soft"
										size="sm"
										rounded="full"
										block
										segments={[
											{ value: "original", label: "原创" },
											{ value: "repost", label: "转载" },
										]}
									/>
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
							<h2 className={SECTION_LABEL_CLASS}>互动</h2>
							<Controller
								control={control}
								name="allow_comments"
								render={({ field }) => (
									<div className="flex items-start justify-between gap-3">
										<div className="space-y-0.5">
											<Label
												htmlFor="allow_comments"
												className="font-normal text-foreground"
											>
												允许评论
											</Label>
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
											<Label
												htmlFor="allow_annotations"
												className="font-normal text-foreground"
											>
												允许批注
											</Label>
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
											<Label
												htmlFor="is_featured"
												className="font-normal text-foreground"
											>
												精选置顶
											</Label>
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
											<Label
												htmlFor="show_signature"
												className="font-normal text-foreground"
											>
												作者签名
											</Label>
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

						<section className="py-2">
							<Accordion type="single" headingLevel={2}>
								<AccordionItem
									value="seo"
									title="SEO 设置"
									summary={hasCustomSeo ? "已自定义" : "默认"}
									className="border-b-0"
								>
									<div className="space-y-3 pt-1">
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
												controlSize="sm"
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
								</AccordionItem>
							</Accordion>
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
				</div>
			) : null}

			{tab === "toc" ? (
				<div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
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
				</div>
			) : null}

			{tab === "versions" ? (
				<div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
					<PostVersionsTimeline postId={postId} onRestored={onVersionRestored} />
				</div>
			) : null}
		</aside>
	);
}
