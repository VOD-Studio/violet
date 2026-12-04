import {
	closestCenter,
	DndContext,
	type DragEndEvent,
	KeyboardSensor,
	PointerSensor,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	arrayMove,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
	createEmptyBullet,
	createEmptyPersonalInfoItem,
	createEmptyRole,
	createEmptySection,
	createEmptySectionItem,
	createEmptySubProject,
	createEmptyTypedLink,
	createLocalResumeId,
	formatResumeDateRange,
	RESUME_BULLET_KIND_LABELS,
	RESUME_LINK_KIND_LABELS,
	RESUME_SECTION_TYPE_LABELS,
	resumeBlockKey,
} from "@entities/resume/model/helpers";
import type {
	ResumeBullet,
	ResumeBulletKind,
	ResumeDocument,
	ResumeExperienceRole,
	ResumeJobIntent,
	ResumeSection,
	ResumeSectionItem,
	ResumeSectionType,
	ResumeSubProject,
	ResumeTypedLinkKind,
} from "@entities/resume/model/types";
import {
	Button,
	Checkbox,
	Input,
	Popover,
	PopoverContent,
	PopoverTrigger,
	Switch,
} from "@violet/ui";
import {
	ChevronDown,
	Eye,
	EyeOff,
	FolderGit2,
	Globe,
	GripVertical,
	Link2,
	Lock,
	Mail,
	MapPin,
	MessageCircle,
	Phone,
	Plus,
	Trash2,
	UserRound,
} from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { toast } from "sonner";

export interface DocumentEditorCanvasProps {
	doc: ResumeDocument;
	locale: string;
	selectedBlockId: string;
	onSelectBlock: (id: string) => void;
	onHoverBlock: (id: string) => void;
	onChangeDoc: (updater: (prev: ResumeDocument) => ResumeDocument) => void;
	onOpenProjectImport: (sectionId?: string) => void;
}

const BULLET_CYCLE: Partial<Record<ResumeBulletKind, ResumeBulletKind>> = {
	do: "res",
	res: "bg",
	bg: "do",
};

const BULLET_PLACEHOLDERS: Record<ResumeBulletKind, string> = {
	do: "写一条要点，最好带数字（回车新增，空行退格删除）",
	res: "写清前后对比或量化收益",
	bg: "一句话交代业务或技术背景",
	hard: "遇到了什么难题",
	sol: "怎么解决的，结果如何",
};

const EMPLOYMENT_TYPES = ["全职", "实习", "兼职", "外包"] as const;

const SLASH_OPTIONS: {
	key: string;
	title: string;
	desc: string;
	action: { kind: "section"; type: ResumeSectionType } | { kind: "import" };
}[] = [
	{
		key: "exp",
		title: "工作经历",
		desc: "公司、职位、要点与子项目",
		action: { kind: "section", type: "experience" },
	},
	{
		key: "proj",
		title: "项目",
		desc: "可手动填写或从站内/GitHub 导入",
		action: { kind: "section", type: "projects" },
	},
	{
		key: "import",
		title: "导入项目快照",
		desc: "从站内公开项目或 GitHub 仓库拉取",
		action: { kind: "import" },
	},
	{
		key: "edu",
		title: "教育",
		desc: "学校、专业学历与主修课程",
		action: { kind: "section", type: "education" },
	},
	{
		key: "skills",
		title: "技能",
		desc: "按熟练度或领域分组",
		action: { kind: "section", type: "skills" },
	},
	{
		key: "lang",
		title: "语言",
		desc: "语种与能力水平",
		action: { kind: "section", type: "languages" },
	},
	{
		key: "cert",
		title: "证书",
		desc: "资格认证与获取日期",
		action: { kind: "section", type: "certifications" },
	},
	{
		key: "awards",
		title: "荣誉与演讲",
		desc: "奖项、竞赛与技术分享",
		action: { kind: "section", type: "awards" },
	},
	{
		key: "research",
		title: "科研经历",
		desc: "课题、实验室与成果",
		action: { kind: "section", type: "research" },
	},
	{
		key: "portfolio",
		title: "作品集",
		desc: "作品标题、说明与链接",
		action: { kind: "section", type: "portfolio" },
	},
	{
		key: "custom",
		title: "自定义区块",
		desc: "任意标题与条目",
		action: { kind: "section", type: "custom" },
	},
];

function bulletKindToneClass(kind: ResumeBulletKind): string {
	switch (kind) {
		case "res":
			return "text-success";
		case "hard":
			return "text-warning";
		case "sol":
			return "text-primary";
		default:
			return "text-muted-foreground";
	}
}

/**
 * 自动从扁平的旧版工作经历迁移/读取职位列表，保证编辑与多职位结构统一。
 */
function ensureExperienceRoles(item: ResumeSectionItem): ResumeExperienceRole[] {
	if (item.roles && item.roles.length > 0) return item.roles;
	const bullets: ResumeBullet[] =
		item.bullets && item.bullets.length > 0
			? item.bullets
			: item.description_md
					.split("\n")
					.map((l) => l.replace(/^[-*•]\s*/, "").trim())
					.filter(Boolean)
					.map((text, idx) => ({
						id: `${item.id}-mb-${idx}`,
						kind: "do",
						text,
					}));
	return [
		{
			id: `${item.id}-r0`,
			title: item.subtitle || "",
			department: "",
			employment_type: item.employment_type || "全职",
			location: item.location || "",
			team_info: item.team_info || "",
			start_date: item.start_date || "",
			end_date: item.end_date || "",
			is_current: item.is_current ?? false,
			bullets: bullets.length > 0 ? bullets : [createEmptyBullet("do")],
			sub_projects: item.sub_projects ?? [],
			tags: item.tags ?? [],
		},
	];
}

interface BulletListEditorProps {
	bullets: ResumeBullet[];
	indented?: boolean;
	isItemActive: boolean;
	onChange: (next: ResumeBullet[]) => void;
}

function BulletListEditor({
	bullets,
	indented = false,
	isItemActive,
	onChange,
}: BulletListEditorProps) {
	const listRef = useRef<HTMLDivElement>(null);

	const focusIndex = (idx: number) => {
		window.requestAnimationFrame(() => {
			const areas = listRef.current?.querySelectorAll<HTMLTextAreaElement>("textarea");
			const target = areas?.[idx];
			if (target) {
				target.focus();
				target.setSelectionRange(target.value.length, target.value.length);
			}
		});
	};

	const removeBulletAt = (idx: number) => {
		const target = bullets[idx];
		if (!target) return;
		const snapshot = bullets;
		const removeSolPair = target.kind === "hard" && bullets[idx + 1]?.kind === "sol";
		const next = bullets.filter((_, i) => i !== idx && (!removeSolPair || i !== idx + 1));
		onChange(next);
		toast(removeSolPair ? "已删除一组难点与方案" : "已删除一条要点", {
			duration: 4000,
			action: {
				label: "撤销",
				onClick: () => onChange(snapshot),
			},
		});
	};

	const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, idx: number, b: ResumeBullet) => {
		if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault();
			const inserted = createEmptyBullet("do");
			const next = [...bullets.slice(0, idx + 1), inserted, ...bullets.slice(idx + 1)];
			onChange(next);
			focusIndex(idx + 1);
		} else if (
			e.key === "Backspace" &&
			b.text === "" &&
			b.kind !== "sol" &&
			bullets.length > 1
		) {
			e.preventDefault();
			removeBulletAt(idx);
			if (idx > 0) focusIndex(idx - 1);
		}
	};

	return (
		<div ref={listRef} className="mt-1.5 space-y-0.5">
			{bullets.map((b, idx) => {
				const isPaired = b.kind === "hard" || b.kind === "sol";
				const canCycle = Boolean(BULLET_CYCLE[b.kind]);
				return (
					<div
						key={b.id}
						className={`group/b relative grid grid-cols-[minmax(0,1fr)] rounded-md transition-colors hover:bg-foreground/[0.035] ${
							b.hidden ? "opacity-55" : ""
						}`}
					>
						{/* 左侧页边空白内的要点类型标签（对齐同一列） */}
						<button
							type="button"
							disabled={!canCycle}
							onClick={(e) => {
								e.stopPropagation();
								const nextKind = BULLET_CYCLE[b.kind];
								if (!nextKind) return;
								onChange(
									bullets.map((x, i) =>
										i === idx ? { ...x, kind: nextKind } : x,
									),
								);
							}}
							title={canCycle ? "点击切换要点类型（做法 / 结果 / 背景）" : undefined}
							className={`absolute top-1 w-14 text-right text-[11.5px] font-semibold transition-opacity ${
								indented ? "-left-24" : "-left-[78px]"
							} ${bulletKindToneClass(b.kind)} ${
								isPaired || isItemActive
									? "opacity-85 hover:opacity-100"
									: "opacity-0 group-hover/item:opacity-85 hover:opacity-100"
							} ${canCycle ? "cursor-pointer" : "cursor-default"}`}
						>
							{RESUME_BULLET_KIND_LABELS[b.kind]}
						</button>

						{/* 行首小圆点（方案行无圆点，与难点视觉成对） */}
						{b.kind !== "sol" && (
							<span
								aria-hidden="true"
								className="pointer-events-none absolute top-[11px] -left-3.5 size-1 rounded-full bg-muted-foreground/50"
							/>
						)}

						<textarea
							rows={1}
							value={b.text}
							aria-label={RESUME_BULLET_KIND_LABELS[b.kind]}
							placeholder={BULLET_PLACEHOLDERS[b.kind]}
							onChange={(e) => {
								const val = e.target.value;
								onChange(
									bullets.map((x, i) => (i === idx ? { ...x, text: val } : x)),
								);
							}}
							onKeyDown={(e) => handleKeyDown(e, idx, b)}
							className={`block w-full resize-none border-0 bg-transparent py-0.5 pr-14 text-sm leading-7 outline-none [field-sizing:content] placeholder:text-muted-foreground/55 focus:bg-primary/5 ${
								b.hidden ? "text-muted-foreground line-through" : "text-foreground"
							}`}
						/>

						{/* 行内右侧操作（悬停或隐藏态显示，避免跑出卡片） */}
						<span className="absolute top-0.5 right-0.5 flex items-center gap-0.5 rounded-md bg-card/90 pl-3 opacity-0 transition-opacity group-hover/b:opacity-100 focus-within:opacity-100">
							<button
								type="button"
								aria-label={b.hidden ? "放回简历" : "不放进简历"}
								title={b.hidden ? "放回简历" : "不放进简历"}
								onClick={(e) => {
									e.stopPropagation();
									onChange(
										bullets.map((x, i) =>
											i === idx ? { ...x, hidden: !x.hidden } : x,
										),
									);
								}}
								className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
							>
								{b.hidden ? (
									<EyeOff className="size-3.5" />
								) : (
									<Eye className="size-3.5" />
								)}
							</button>
							<button
								type="button"
								aria-label={
									b.kind === "hard" ? "删除这组难点与方案" : "删除这条要点"
								}
								title={b.kind === "hard" ? "删除这组难点与方案" : "删除这条要点"}
								onClick={(e) => {
									e.stopPropagation();
									removeBulletAt(idx);
								}}
								className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
							>
								<Trash2 className="size-3.5" />
							</button>
						</span>
					</div>
				);
			})}
		</div>
	);
}

interface DateRangeChipProps {
	startDate?: string;
	endDate?: string;
	isCurrent?: boolean;
	locale: string;
	onChange: (patch: { start_date: string; end_date: string; is_current: boolean }) => void;
}

function DateRangeChip({
	startDate = "",
	endDate = "",
	isCurrent = false,
	locale,
	onChange,
}: DateRangeChipProps) {
	const label = formatResumeDateRange(startDate, endDate, isCurrent, locale) || "添加时间";
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					type="button"
					onClick={(e) => e.stopPropagation()}
					className="inline-flex h-6 items-center rounded-full px-2.5 font-mono text-[11.5px] text-muted-foreground ring-1 ring-border transition-colors hover:text-foreground hover:ring-foreground/40"
				>
					{label}
				</button>
			</PopoverTrigger>
			<PopoverContent
				align="end"
				className="w-64 space-y-3 p-3.5"
				onClick={(e) => e.stopPropagation()}
			>
				<p className="text-xs font-medium text-muted-foreground">起止时间</p>
				<div className="flex items-center gap-2">
					<Input
						className="h-8 text-center font-mono text-xs"
						placeholder="2023.03"
						value={startDate}
						onChange={(e) =>
							onChange({
								start_date: e.target.value,
								end_date: endDate,
								is_current: isCurrent,
							})
						}
					/>
					<span className="text-muted-foreground">–</span>
					{isCurrent ? (
						<span className="w-24 text-center font-mono text-xs text-foreground">
							至今
						</span>
					) : (
						<Input
							className="h-8 text-center font-mono text-xs"
							placeholder="2025.06"
							value={endDate}
							onChange={(e) =>
								onChange({
									start_date: startDate,
									end_date: e.target.value,
									is_current: false,
								})
							}
						/>
					)}
				</div>
				<div className="flex items-center justify-between pt-1">
					<span className="text-xs text-muted-foreground">至今仍在</span>
					<Switch
						checked={isCurrent}
						aria-label="至今仍在"
						onCheckedChange={(checked) =>
							onChange({
								start_date: startDate,
								end_date: checked ? "" : endDate,
								is_current: checked,
							})
						}
					/>
				</div>
			</PopoverContent>
		</Popover>
	);
}

interface SortableSectionBlockProps {
	section: ResumeSection;
	locale: string;
	selectedBlockId: string;
	onSelectBlock: (id: string) => void;
	onHoverBlock: (id: string) => void;
	onUpdateSection: (updater: (sec: ResumeSection) => ResumeSection) => void;
	onRemoveSection: () => void;
	onOpenProjectImport: () => void;
}

function SortableSectionBlock({
	section,
	locale,
	selectedBlockId,
	onSelectBlock,
	onHoverBlock,
	onUpdateSection,
	onRemoveSection,
	onOpenProjectImport,
}: SortableSectionBlockProps) {
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: section.id,
	});
	const [collapsed, setCollapsed] = useState(false);
	const sectionKey = resumeBlockKey(section.id);

	const style = {
		transform: CSS.Transform.toString(transform),
		transition,
		opacity: isDragging ? 0.5 : 1,
	};

	const updateItem = (itemId: string, updater: (it: ResumeSectionItem) => ResumeSectionItem) => {
		onUpdateSection((sec) => ({
			...sec,
			items: sec.items.map((it) => (it.id === itemId ? updater(it) : it)),
		}));
	};

	const removeItem = (itemId: string) => {
		onUpdateSection((sec) => ({
			...sec,
			items: sec.items.filter((it) => it.id !== itemId),
		}));
	};

	const isCompactListType =
		section.type === "skills" ||
		section.type === "languages" ||
		section.type === "certifications" ||
		section.type === "awards" ||
		section.type === "publications";

	return (
		<section
			ref={setNodeRef}
			data-section={section.id}
			style={style}
			className={section.visible ? "" : "opacity-55"}
		>
			{/* 区块标题行 */}
			<div className="group/h2 relative mt-10 mb-2.5 flex items-center gap-2">
				<button
					type="button"
					onClick={() => setCollapsed((v) => !v)}
					aria-expanded={!collapsed}
					aria-label={`折叠或展开${section.title}`}
					className="inline-flex size-6 -ml-1 items-center justify-center rounded-md text-muted-foreground transition-transform hover:bg-muted hover:text-foreground"
				>
					<ChevronDown
						className={`size-3.5 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}
					/>
				</button>

				<button
					type="button"
					aria-label={`拖动排序${section.title}`}
					{...attributes}
					{...listeners}
					className="absolute -left-7 inline-flex size-6 cursor-grab items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/h2:opacity-75 focus-visible:opacity-100 active:cursor-grabbing"
				>
					<GripVertical className="size-3.5" />
				</button>

				<input
					aria-label="区块标题"
					value={section.title}
					onChange={(e) => onUpdateSection((sec) => ({ ...sec, title: e.target.value }))}
					className="w-auto min-w-16 max-w-44 bg-transparent font-semibold text-lg tracking-wide outline-none focus:rounded focus:bg-primary/5"
				/>

				<span className="font-mono text-xs text-muted-foreground">
					{section.items.length}
				</span>

				<span className="h-px flex-1 bg-border/80" aria-hidden="true" />

				<div className="flex items-center gap-1 opacity-0 transition-opacity group-hover/h2:opacity-100 focus-within:opacity-100">
					{section.type === "projects" && (
						<Button size="sm" variant="ghost" onClick={onOpenProjectImport}>
							<FolderGit2 className="size-3.5" />
							导入项目
						</Button>
					)}
					<button
						type="button"
						aria-label={section.visible ? "在简历中隐藏区块" : "在简历中显示区块"}
						title={section.visible ? "隐藏此区块" : "显示此区块"}
						onClick={() =>
							onUpdateSection((sec) => ({ ...sec, visible: !sec.visible }))
						}
						className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
					>
						{section.visible ? (
							<Eye className="size-3.5" />
						) : (
							<EyeOff className="size-3.5" />
						)}
					</button>
					<button
						type="button"
						aria-label={`删除${section.title}区块`}
						title="删除区块"
						onClick={onRemoveSection}
						className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
					>
						<Trash2 className="size-3.5" />
					</button>
				</div>
			</div>

			{/* 可折叠内容体 */}
			<div
				className={`grid transition-all duration-300 ${
					collapsed ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100"
				}`}
			>
				<div className="min-h-0 overflow-visible">
					{/* 工作经历：公司 → 职位 → 要点与子项目 */}
					{section.type === "experience" && (
						<div className="space-y-4">
							{section.items.map((item) => {
								const roles = ensureExperienceRoles(item);
								const itemKey = resumeBlockKey(section.id, item.id);
								const roleKey = (role: ResumeExperienceRole) =>
									item.roles?.length
										? resumeBlockKey(section.id, item.id, role.id)
										: itemKey;
								const firstKey = roles[0] ? roleKey(roles[0]) : itemKey;
								const isSelected =
									selectedBlockId === itemKey ||
									roles.some(
										(role) =>
											selectedBlockId === roleKey(role) ||
											role.sub_projects?.some(
												(sp) =>
													selectedBlockId ===
													resumeBlockKey(
														section.id,
														item.id,
														role.id,
														sp.id,
													),
											),
									);

								const setRoles = (nextRoles: ResumeExperienceRole[]) => {
									updateItem(item.id, (it) => ({
										...it,
										roles: nextRoles,
										description_md: "",
									}));
								};

								return (
									<div
										key={item.id}
										data-item={itemKey}
										onMouseEnter={() => onHoverBlock(firstKey)}
										onMouseLeave={() => onHoverBlock("")}
										onMouseDown={() => onSelectBlock(firstKey)}
										onFocusCapture={() => onSelectBlock(firstKey)}
										className={`group/item relative -ml-[86px] rounded-xl py-2.5 pr-3 pl-[86px] transition-all ${
											isSelected
												? "bg-muted/45 ring-1 ring-border"
												: "hover:bg-muted/25"
										} ${item.visible ? "" : "opacity-55"}`}
									>
										{/* 公司行 */}
										<div className="flex flex-wrap items-baseline gap-2">
											<input
												aria-label="公司或机构名称"
												placeholder="公司名称"
												value={item.title}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														title: e.target.value,
													}))
												}
												className="min-w-28 flex-1 bg-transparent font-semibold text-base outline-none focus:rounded focus:bg-primary/5"
											/>
											<input
												aria-label="机构说明"
												placeholder="行业 · 规模（可选）"
												value={item.org_note ?? ""}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														org_note: e.target.value,
													}))
												}
												className="w-40 bg-transparent text-xs text-muted-foreground outline-none focus:rounded focus:bg-primary/5"
											/>

											{/* 对外代称配置 Popover */}
											<Popover>
												<PopoverTrigger asChild>
													<button
														type="button"
														onClick={(e) => e.stopPropagation()}
														className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground ring-1 ring-border/70 transition-colors hover:text-foreground"
													>
														<Lock className="size-2.5" />
														{item.public_alias?.trim()
															? `代称：${item.public_alias}`
															: "对外代称"}
													</button>
												</PopoverTrigger>
												<PopoverContent
													align="end"
													className="w-64 space-y-2 p-3"
													onClick={(e) => e.stopPropagation()}
												>
													<p className="font-medium text-xs">
														雇主对外代称（可选）
													</p>
													<Input
														className="h-8 text-xs"
														placeholder="例如：某头部支付公司"
														value={item.public_alias ?? ""}
														onChange={(e) =>
															updateItem(item.id, (it) => ({
																...it,
																public_alias: e.target.value,
															}))
														}
													/>
													<p className="text-[11px] text-muted-foreground">
														在「分享与公开」关闭「显示真实公司名」时自动展示此代称。
													</p>
												</PopoverContent>
											</Popover>

											<button
												type="button"
												aria-label={item.visible ? "隐藏公司" : "显示公司"}
												onClick={(e) => {
													e.stopPropagation();
													updateItem(item.id, (it) => ({
														...it,
														visible: !it.visible,
													}));
												}}
												className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/item:opacity-100"
											>
												{item.visible ? (
													<Eye className="size-3.5" />
												) : (
													<EyeOff className="size-3.5" />
												)}
											</button>
											<button
												type="button"
												aria-label="删除这段经历"
												onClick={(e) => {
													e.stopPropagation();
													removeItem(item.id);
												}}
												className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover/item:opacity-100"
											>
												<Trash2 className="size-3.5" />
											</button>
										</div>

										{/* 公司下各职位 */}
										<div className="mt-2 space-y-3">
											{roles.map((role, rIdx) => {
												const key = roleKey(role);
												const patchRole = (
													updater: (
														r: ResumeExperienceRole,
													) => ResumeExperienceRole,
												) => {
													setRoles(
														roles.map((r, i) =>
															i === rIdx ? updater(r) : r,
														),
													);
												};
												return (
													<div
														key={role.id}
														data-pv={key}
														onMouseDown={(e) => {
															e.stopPropagation();
															onSelectBlock(key);
														}}
														onFocusCapture={(e) => {
															e.stopPropagation();
															onSelectBlock(key);
														}}
														className="space-y-1"
													>
														<div className="flex flex-wrap items-center gap-2">
															<input
																aria-label="职位名称"
																placeholder="职位名称"
																value={role.title}
																onChange={(e) =>
																	patchRole((r) => ({
																		...r,
																		title: e.target.value,
																	}))
																}
																className="min-w-28 bg-transparent font-medium text-sm outline-none focus:rounded focus:bg-primary/5"
															/>
															<input
																aria-label="部门或晋升说明"
																placeholder="部门 / 小组（可选）"
																value={role.department ?? ""}
																onChange={(e) =>
																	patchRole((r) => ({
																		...r,
																		department: e.target.value,
																	}))
																}
																className="w-36 bg-transparent text-xs text-muted-foreground outline-none focus:rounded focus:bg-primary/5"
															/>

															<div className="ml-auto flex flex-wrap items-center gap-1.5">
																<DateRangeChip
																	startDate={role.start_date}
																	endDate={role.end_date}
																	isCurrent={role.is_current}
																	locale={locale}
																	onChange={(p) =>
																		patchRole((r) => ({
																			...r,
																			...p,
																		}))
																	}
																/>

																<Popover>
																	<PopoverTrigger asChild>
																		<button
																			type="button"
																			onClick={(e) =>
																				e.stopPropagation()
																			}
																			className="inline-flex h-6 items-center rounded-full px-2.5 text-xs text-muted-foreground ring-1 ring-border transition-colors hover:text-foreground"
																		>
																			{role.employment_type ||
																				"全职"}
																		</button>
																	</PopoverTrigger>
																	<PopoverContent
																		align="end"
																		className="w-32 p-1.5"
																		onClick={(e) =>
																			e.stopPropagation()
																		}
																	>
																		{EMPLOYMENT_TYPES.map(
																			(ty) => (
																				<button
																					key={ty}
																					type="button"
																					onClick={() =>
																						patchRole(
																							(
																								r,
																							) => ({
																								...r,
																								employment_type:
																									ty,
																							}),
																						)
																					}
																					className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted ${
																						role.employment_type ===
																						ty
																							? "font-semibold text-foreground"
																							: "text-muted-foreground"
																					}`}
																				>
																					<span>
																						{ty}
																					</span>
																				</button>
																			),
																		)}
																	</PopoverContent>
																</Popover>

																<input
																	aria-label="工作地点"
																	placeholder="地点"
																	value={role.location ?? ""}
																	onChange={(e) =>
																		patchRole((r) => ({
																			...r,
																			location:
																				e.target.value,
																		}))
																	}
																	className="h-6 w-16 rounded-full bg-transparent px-2 text-center text-xs text-muted-foreground ring-1 ring-border/70 outline-none focus:text-foreground focus:ring-foreground"
																/>

																{roles.length > 1 && (
																	<button
																		type="button"
																		aria-label="删除此职位"
																		onClick={(e) => {
																			e.stopPropagation();
																			setRoles(
																				roles.filter(
																					(_, i) =>
																						i !== rIdx,
																				),
																			);
																		}}
																		className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
																	>
																		<Trash2 className="size-3" />
																	</button>
																)}
															</div>
														</div>

														<BulletListEditor
															bullets={role.bullets ?? []}
															isItemActive={isSelected}
															onChange={(nextBullets) =>
																patchRole((r) => ({
																	...r,
																	bullets: nextBullets,
																}))
															}
														/>

														{/* 职位下的子项目 */}
														{(role.sub_projects ?? []).map(
															(sp, spIdx) => {
																const subKey = resumeBlockKey(
																	section.id,
																	item.id,
																	role.id,
																	sp.id,
																);
																const patchSub = (
																	updater: (
																		s: ResumeSubProject,
																	) => ResumeSubProject,
																) => {
																	patchRole((r) => ({
																		...r,
																		sub_projects: (
																			r.sub_projects ?? []
																		).map((x, i) =>
																			i === spIdx
																				? updater(x)
																				: x,
																		),
																	}));
																};
																return (
																	<div
																		key={sp.id}
																		data-pv={subKey}
																		onMouseDown={(e) => {
																			e.stopPropagation();
																			onSelectBlock(subKey);
																		}}
																		onFocusCapture={(e) => {
																			e.stopPropagation();
																			onSelectBlock(subKey);
																		}}
																		className="mt-2.5 ml-[18px] border-l-2 border-border/60 pl-3"
																	>
																		<div className="flex flex-wrap items-center gap-2">
																			<input
																				aria-label="子项目名称"
																				placeholder="子项目名称"
																				value={sp.title}
																				onChange={(e) =>
																					patchSub(
																						(s) => ({
																							...s,
																							title: e
																								.target
																								.value,
																						}),
																					)
																				}
																				className="min-w-24 bg-transparent font-semibold text-sm outline-none focus:rounded focus:bg-primary/5"
																			/>
																			<input
																				aria-label="子项目角色"
																				placeholder="角色 · 团队规模"
																				value={
																					sp.subtitle ??
																					""
																				}
																				onChange={(e) =>
																					patchSub(
																						(s) => ({
																							...s,
																							subtitle:
																								e
																									.target
																									.value,
																						}),
																					)
																				}
																				className="w-36 bg-transparent text-xs text-muted-foreground outline-none focus:rounded focus:bg-primary/5"
																			/>
																			<div className="ml-auto flex items-center gap-1">
																				<DateRangeChip
																					startDate={
																						sp.start_date
																					}
																					endDate={
																						sp.end_date
																					}
																					isCurrent={
																						sp.is_current
																					}
																					locale={locale}
																					onChange={(p) =>
																						patchSub(
																							(
																								s,
																							) => ({
																								...s,
																								...p,
																							}),
																						)
																					}
																				/>
																				<button
																					type="button"
																					aria-label="删除子项目"
																					onClick={(
																						e,
																					) => {
																						e.stopPropagation();
																						patchRole(
																							(
																								r,
																							) => ({
																								...r,
																								sub_projects:
																									(
																										r.sub_projects ??
																										[]
																									).filter(
																										(
																											_,
																											i,
																										) =>
																											i !==
																											spIdx,
																									),
																							}),
																						);
																					}}
																					className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
																				>
																					<Trash2 className="size-3" />
																				</button>
																			</div>
																		</div>
																		<BulletListEditor
																			bullets={
																				sp.bullets ?? []
																			}
																			indented
																			isItemActive={
																				isSelected
																			}
																			onChange={(nextB) =>
																				patchSub((s) => ({
																					...s,
																					bullets: nextB,
																				}))
																			}
																		/>
																	</div>
																);
															},
														)}

														{/* 职位技术栈 */}
														<input
															aria-label="技术栈标签"
															placeholder="技术栈（用空格、逗号或 · 分隔，如 Go · Kafka · PostgreSQL）"
															value={(role.tags ?? []).join(" · ")}
															onChange={(e) =>
																patchRole((r) => ({
																	...r,
																	tags: e.target.value
																		.split(/[·,，]/)
																		.map((s) => s.trim())
																		.filter(Boolean),
																}))
															}
															className="mt-1.5 w-full bg-transparent font-mono text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/45 focus:rounded focus:bg-primary/5"
														/>

														{/* 职位底部快捷加号 */}
														<div className="flex flex-wrap gap-1 pt-1 opacity-0 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
															<button
																type="button"
																onClick={(e) => {
																	e.stopPropagation();
																	patchRole((r) => ({
																		...r,
																		bullets: [
																			...(r.bullets ?? []),
																			createEmptyBullet("do"),
																		],
																	}));
																}}
																className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
															>
																+ 要点
															</button>
															<button
																type="button"
																onClick={(e) => {
																	e.stopPropagation();
																	patchRole((r) => ({
																		...r,
																		bullets: [
																			...(r.bullets ?? []),
																			createEmptyBullet(
																				"hard",
																			),
																			createEmptyBullet(
																				"sol",
																			),
																		],
																	}));
																}}
																className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
															>
																+ 难点与方案
															</button>
															<button
																type="button"
																onClick={(e) => {
																	e.stopPropagation();
																	patchRole((r) => ({
																		...r,
																		sub_projects: [
																			...(r.sub_projects ??
																				[]),
																			createEmptySubProject(),
																		],
																	}));
																}}
																className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
															>
																+ 子项目
															</button>
															{rIdx === roles.length - 1 && (
																<button
																	type="button"
																	onClick={(e) => {
																		e.stopPropagation();
																		setRoles([
																			...roles,
																			createEmptyRole(),
																		]);
																	}}
																	className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
																>
																	+ 同公司的另一个职位
																</button>
															)}
														</div>
													</div>
												);
											})}
										</div>
									</div>
								);
							})}

							<button
								type="button"
								onClick={() =>
									onUpdateSection((sec) => ({
										...sec,
										items: [...sec.items, createEmptySectionItem("experience")],
									}))
								}
								className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
							>
								<Plus className="size-3.5" />
								添加一段工作经历
							</button>
						</div>
					)}

					{/* 紧凑列表型区块（技能 / 语言 / 证书 / 荣誉与演讲 / 发表） */}
					{isCompactListType && (
						<div
							data-pv={sectionKey}
							onMouseEnter={() => onHoverBlock(sectionKey)}
							onMouseLeave={() => onHoverBlock("")}
							onMouseDown={() => onSelectBlock(sectionKey)}
							onFocusCapture={() => onSelectBlock(sectionKey)}
							className={`group/item relative -ml-[86px] rounded-xl py-2 pr-3 pl-[86px] transition-all ${
								selectedBlockId === sectionKey
									? "bg-muted/45 ring-1 ring-border"
									: "hover:bg-muted/25"
							}`}
						>
							<div className="space-y-1.5">
								{section.items.map((item) => (
									<div
										key={item.id}
										className="group/row relative flex items-center gap-2.5"
									>
										{/* 左侧页边放分组名（技能：精通/熟悉；语言：英语/日语） */}
										{section.type === "skills" ||
										section.type === "languages" ? (
											<input
												aria-label={
													section.type === "skills" ? "技能分组" : "语种"
												}
												placeholder={
													section.type === "skills" ? "精通" : "英语"
												}
												value={item.title}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														title: e.target.value,
													}))
												}
												className="absolute -left-[78px] w-14 bg-transparent text-right text-xs font-medium text-muted-foreground outline-none focus:text-foreground"
											/>
										) : (
											<input
												aria-label="名称"
												placeholder="名称"
												value={item.title}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														title: e.target.value,
													}))
												}
												className="w-44 bg-transparent font-medium text-sm outline-none focus:rounded focus:bg-primary/5"
											/>
										)}

										{section.type === "skills" ? (
											<input
												aria-label="技能列表"
												placeholder="Go · PostgreSQL · Redis"
												value={
													item.tags.length > 0
														? item.tags.join(" · ")
														: item.subtitle
												}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														tags: e.target.value
															.split(/[·,，]/)
															.map((s) => s.trim())
															.filter(Boolean),
														subtitle: "",
													}))
												}
												className="min-w-0 flex-1 bg-transparent text-sm outline-none focus:rounded focus:bg-primary/5"
											/>
										) : (
											<input
												aria-label="补充说明"
												placeholder={
													section.type === "languages"
														? "CET-6 586 · 可作工作语言"
														: "颁发机构 / 级别 / 简介"
												}
												value={item.subtitle}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														subtitle: e.target.value,
													}))
												}
												className="min-w-0 flex-1 bg-transparent text-sm text-muted-foreground outline-none focus:rounded focus:bg-primary/5 focus:text-foreground"
											/>
										)}

										{section.type !== "skills" && (
											<input
												aria-label="日期"
												placeholder="2024"
												value={item.start_date ?? ""}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														start_date: e.target.value,
													}))
												}
												className="w-20 bg-transparent text-right font-mono text-xs text-muted-foreground outline-none focus:text-foreground"
											/>
										)}

										<button
											type="button"
											aria-label="删除这一行"
											onClick={(e) => {
												e.stopPropagation();
												removeItem(item.id);
											}}
											className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover/row:opacity-100"
										>
											<Trash2 className="size-3.5" />
										</button>
									</div>
								))}
							</div>

							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation();
									onUpdateSection((sec) => ({
										...sec,
										items: [...sec.items, createEmptySectionItem(sec.type)],
									}));
								}}
								className="mt-2 inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
							>
								<Plus className="size-3" />
								{section.type === "skills"
									? "添加分组"
									: `添加${RESUME_SECTION_TYPE_LABELS[section.type]}`}
							</button>
						</div>
					)}

					{/* 项目 / 教育 / 科研 / 作品集 / 自定义 条目 */}
					{section.type !== "experience" && !isCompactListType && (
						<div className="space-y-4">
							{section.items.map((item) => {
								const itemKey = resumeBlockKey(section.id, item.id);
								const isSelected = selectedBlockId === itemKey;
								const bullets =
									item.bullets && item.bullets.length > 0
										? item.bullets
										: item.description_md.trim()
											? item.description_md
													.split("\n")
													.map((l) => l.replace(/^[-*•]\s*/, "").trim())
													.filter(Boolean)
													.map((text, idx) => ({
														id: `${item.id}-b-${idx}`,
														kind: "do" as const,
														text,
													}))
											: [];

								return (
									<div
										key={item.id}
										data-pv={itemKey}
										onMouseEnter={() => onHoverBlock(itemKey)}
										onMouseLeave={() => onHoverBlock("")}
										onMouseDown={() => onSelectBlock(itemKey)}
										onFocusCapture={() => onSelectBlock(itemKey)}
										className={`group/item relative -ml-[86px] rounded-xl py-2.5 pr-3 pl-[86px] transition-all ${
											isSelected
												? "bg-muted/45 ring-1 ring-border"
												: "hover:bg-muted/25"
										} ${item.visible ? "" : "opacity-55"}`}
									>
										<div className="flex flex-wrap items-center gap-2">
											<input
												aria-label="名称"
												placeholder={
													section.type === "education"
														? "学校名称"
														: section.type === "projects"
															? "项目名称"
															: "标题"
												}
												value={item.title}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														title: e.target.value,
													}))
												}
												className="min-w-28 bg-transparent font-semibold text-base outline-none focus:rounded focus:bg-primary/5"
											/>
											<input
												aria-label="副标题或角色"
												placeholder={
													section.type === "education"
														? "专业 · 学历 · 全日制"
														: "性质 · 角色（如 开源 · 作者）"
												}
												value={item.subtitle}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														subtitle: e.target.value,
													}))
												}
												className="min-w-36 flex-1 bg-transparent text-xs text-muted-foreground outline-none focus:rounded focus:bg-primary/5"
											/>

											<div className="ml-auto flex items-center gap-1.5">
												{(item.source_project_id || item.source_repo) && (
													<span className="inline-flex h-5 items-center rounded-full bg-muted px-2 font-mono text-[10.5px] text-muted-foreground">
														{item.source_repo
															? `GitHub · ${item.source_repo}`
															: "站内项目"}
													</span>
												)}
												<DateRangeChip
													startDate={item.start_date}
													endDate={item.end_date}
													isCurrent={item.is_current}
													locale={locale}
													onChange={(p) =>
														updateItem(item.id, (it) => ({
															...it,
															...p,
														}))
													}
												/>
												<button
													type="button"
													aria-label="删除条目"
													onClick={(e) => {
														e.stopPropagation();
														removeItem(item.id);
													}}
													className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover/item:opacity-100"
												>
													<Trash2 className="size-3.5" />
												</button>
											</div>
										</div>

										{/* 项目指标 / 教育 GPA 说明 */}
										{section.type === "projects" && (
											<input
												aria-label="项目亮点指标"
												placeholder="量化指标 / 亮点（可选，如 ★ 1.2k · 月下载 8,000+）"
												value={item.metrics ?? ""}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														metrics: e.target.value,
													}))
												}
												className="mt-1 w-full bg-transparent font-mono text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/45 focus:rounded focus:bg-primary/5"
											/>
										)}

										{section.type === "education" && (
											<input
												aria-label="绩点与主修课程"
												placeholder="GPA · 荣誉 · 主修课程（可选）"
												value={item.team_info ?? ""}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														team_info: e.target.value,
													}))
												}
												className="mt-1 w-full bg-transparent text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/50 focus:rounded focus:bg-primary/5"
											/>
										)}

										{bullets.length > 0 && (
											<BulletListEditor
												bullets={bullets}
												isItemActive={isSelected}
												onChange={(nextBullets) =>
													updateItem(item.id, (it) => ({
														...it,
														bullets: nextBullets,
														description_md: "",
													}))
												}
											/>
										)}

										{/* 技术栈 */}
										{section.type !== "education" && (
											<input
												aria-label="技术栈标签"
												placeholder="技术栈（用 · 或逗号分隔）"
												value={(item.tags ?? []).join(" · ")}
												onChange={(e) =>
													updateItem(item.id, (it) => ({
														...it,
														tags: e.target.value
															.split(/[·,，]/)
															.map((s) => s.trim())
															.filter(Boolean),
													}))
												}
												className="mt-1.5 w-full bg-transparent font-mono text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/45 focus:rounded focus:bg-primary/5"
											/>
										)}

										{/* 带类型链接列表 */}
										{(item.links ?? []).length > 0 && (
											<div className="mt-2 space-y-1.5">
												{(item.links ?? []).map((lk, lIdx) => (
													<div
														key={lk.id}
														className="flex flex-wrap items-center gap-1.5 text-xs"
													>
														<select
															aria-label="链接类型"
															value={lk.kind}
															onChange={(e) => {
																const kind = e.target
																	.value as ResumeTypedLinkKind;
																updateItem(item.id, (it) => ({
																	...it,
																	links: (it.links ?? []).map(
																		(x, i) =>
																			i === lIdx
																				? {
																						...x,
																						kind,
																						label:
																							x.label ||
																							RESUME_LINK_KIND_LABELS[
																								kind
																							],
																					}
																				: x,
																	),
																}));
															}}
															className="h-7 rounded-md bg-muted px-2 text-xs outline-none"
														>
															{Object.entries(
																RESUME_LINK_KIND_LABELS,
															).map(([k, v]) => (
																<option key={k} value={k}>
																	{v}
																</option>
															))}
														</select>
														<Input
															className="h-7 w-24 text-xs"
															placeholder="显示名"
															value={lk.label}
															onChange={(e) =>
																updateItem(item.id, (it) => ({
																	...it,
																	links: (it.links ?? []).map(
																		(x, i) =>
																			i === lIdx
																				? {
																						...x,
																						label: e
																							.target
																							.value,
																					}
																				: x,
																	),
																}))
															}
														/>
														<Input
															className="h-7 min-w-40 flex-1 font-mono text-xs"
															placeholder="https://..."
															value={lk.url ?? ""}
															onChange={(e) =>
																updateItem(item.id, (it) => ({
																	...it,
																	links: (it.links ?? []).map(
																		(x, i) =>
																			i === lIdx
																				? {
																						...x,
																						url: e
																							.target
																							.value,
																					}
																				: x,
																	),
																}))
															}
														/>
														<label
															htmlFor={`link-priv-${lk.id}`}
															className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground"
														>
															<Checkbox
																id={`link-priv-${lk.id}`}
																checked={Boolean(lk.is_private)}
																onCheckedChange={(v) =>
																	updateItem(item.id, (it) => ({
																		...it,
																		links: (it.links ?? []).map(
																			(x, i) =>
																				i === lIdx
																					? {
																							...x,
																							is_private:
																								Boolean(
																									v,
																								),
																						}
																					: x,
																		),
																	}))
																}
															/>
															<span>私有</span>
														</label>
														<button
															type="button"
															aria-label="删除链接"
															onClick={() =>
																updateItem(item.id, (it) => ({
																	...it,
																	links: (it.links ?? []).filter(
																		(_, i) => i !== lIdx,
																	),
																}))
															}
															className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
														>
															<Trash2 className="size-3" />
														</button>
													</div>
												))}
											</div>
										)}

										{/* 底部快捷加号 */}
										<div className="flex flex-wrap gap-1 pt-1 opacity-0 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
											<button
												type="button"
												onClick={(e) => {
													e.stopPropagation();
													updateItem(item.id, (it) => ({
														...it,
														bullets: [
															...bullets,
															createEmptyBullet("do"),
														],
														description_md: "",
													}));
												}}
												className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
											>
												+ 要点
											</button>
											<button
												type="button"
												onClick={(e) => {
													e.stopPropagation();
													updateItem(item.id, (it) => ({
														...it,
														bullets: [
															...bullets,
															createEmptyBullet("hard"),
															createEmptyBullet("sol"),
														],
														description_md: "",
													}));
												}}
												className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
											>
												+ 难点与方案
											</button>
											<button
												type="button"
												onClick={(e) => {
													e.stopPropagation();
													updateItem(item.id, (it) => ({
														...it,
														links: [
															...(it.links ?? []),
															createEmptyTypedLink("repo"),
														],
													}));
												}}
												className="h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
											>
												+ 链接
											</button>
										</div>
									</div>
								);
							})}

							<div className="flex flex-wrap gap-2">
								<button
									type="button"
									onClick={() =>
										onUpdateSection((sec) => ({
											...sec,
											items: [...sec.items, createEmptySectionItem(sec.type)],
										}))
									}
									className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
								>
									<Plus className="size-3.5" />
									添加{RESUME_SECTION_TYPE_LABELS[section.type]}
								</button>
								{section.type === "projects" && (
									<button
										type="button"
										onClick={onOpenProjectImport}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
									>
										<FolderGit2 className="size-3.5" />
										从站内项目 / GitHub 导入
									</button>
								)}
							</div>
						</div>
					)}
				</div>
			</div>
		</section>
	);
}

/**
 * 文档式简历编辑画布（方向 B「像写文档」）。
 *
 * 取消层层嵌套表单卡片，文字即输入框；要点类型落在左侧页边空白，底部支持 `/` 斜杠命令插入区块。
 */
export function DocumentEditorCanvas({
	doc,
	locale,
	selectedBlockId,
	onSelectBlock,
	onHoverBlock,
	onChangeDoc,
	onOpenProjectImport,
}: DocumentEditorCanvasProps) {
	const [slashQuery, setSlashQuery] = useState("");
	const [slashOpen, setSlashOpen] = useState(false);
	const [slashIndex, setSlashIndex] = useState(0);
	const [personalOpen, setPersonalOpen] = useState((doc.basics.personal_info?.length ?? 0) > 0);

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
	);

	const handleDragEnd = (event: DragEndEvent) => {
		const { active, over } = event;
		if (!over || active.id === over.id) return;
		onChangeDoc((prev) => {
			const oldIdx = prev.sections.findIndex((s) => s.id === active.id);
			const newIdx = prev.sections.findIndex((s) => s.id === over.id);
			if (oldIdx < 0 || newIdx < 0) return prev;
			return { ...prev, sections: arrayMove(prev.sections, oldIdx, newIdx) };
		});
	};

	const patchBasics = (patch: Partial<ResumeDocument["basics"]>) => {
		onChangeDoc((prev) => ({
			...prev,
			basics: { ...prev.basics, ...patch },
		}));
	};

	const patchIntent = (patch: Partial<ResumeJobIntent>) => {
		onChangeDoc((prev) => ({
			...prev,
			basics: {
				...prev.basics,
				intent: { ...(prev.basics.intent ?? {}), ...patch },
			},
		}));
	};

	const filteredSlash = SLASH_OPTIONS.filter((opt) => {
		const q = slashQuery.replace(/^\//, "").trim().toLowerCase();
		if (!q) return true;
		return (
			opt.title.toLowerCase().includes(q) ||
			opt.desc.toLowerCase().includes(q) ||
			opt.key.includes(q)
		);
	});

	const executeSlashOption = (opt: (typeof SLASH_OPTIONS)[number]) => {
		setSlashOpen(false);
		setSlashQuery("");
		setSlashIndex(0);
		if (opt.action.kind === "import") {
			onOpenProjectImport();
			return;
		}
		const secType = opt.action.type;
		const newSec = createEmptySection(secType);
		newSec.items = [createEmptySectionItem(secType)];
		onChangeDoc((prev) => ({
			...prev,
			sections: [...prev.sections, newSec],
		}));
		onSelectBlock(resumeBlockKey(newSec.id));
	};

	const intent = doc.basics.intent ?? {};

	return (
		<article
			aria-label="简历内容"
			className="mx-auto max-w-190 rounded-2xl bg-card px-7 py-10 shadow-sm ring-1 ring-border/60 sm:py-13 sm:pr-14 sm:pl-24"
		>
			{/* 顶部身份与联系方式 */}
			<div data-pv="head">
				<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
					<input
						aria-label="姓名"
						placeholder="你的姓名"
						value={doc.basics.name}
						onFocus={() => onSelectBlock("head")}
						onChange={(e) => patchBasics({ name: e.target.value })}
						className="min-w-32 flex-1 bg-transparent font-bold text-3xl tracking-wide outline-none placeholder:text-muted-foreground/45 focus:rounded focus:bg-primary/5"
					/>
					<input
						aria-label="英文名（可选）"
						placeholder="English Name"
						value={doc.basics.english_name ?? ""}
						onFocus={() => onSelectBlock("head")}
						onChange={(e) => patchBasics({ english_name: e.target.value })}
						className="w-36 bg-transparent text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/40 focus:rounded focus:bg-primary/5"
					/>
				</div>

				<input
					aria-label="一句话定位"
					placeholder="一句话职业定位，例如：后端工程师 · Go / PostgreSQL"
					value={doc.basics.headline}
					onFocus={() => onSelectBlock("head")}
					onChange={(e) => patchBasics({ headline: e.target.value })}
					className="mt-1 w-full bg-transparent text-base text-muted-foreground outline-none placeholder:text-muted-foreground/50 focus:rounded focus:bg-primary/5"
				/>

				{/* 联系方式胶囊 */}
				<div className="mt-4 flex flex-wrap items-center gap-1.5">
					<ContactPill
						icon={<Mail className="size-3.5" />}
						label="邮箱"
						value={doc.basics.email}
						placeholder="you@example.com"
						onChange={(v) => patchBasics({ email: v })}
					/>
					<ContactPill
						icon={<Phone className="size-3.5" />}
						label="电话"
						value={doc.basics.phone}
						placeholder="138 0000 0000"
						onChange={(v) => patchBasics({ phone: v })}
					/>
					<ContactPill
						icon={<MessageCircle className="size-3.5" />}
						label="微信"
						value={doc.basics.wechat ?? ""}
						placeholder="微信号（公开默认隐藏）"
						onChange={(v) => patchBasics({ wechat: v })}
					/>
					<ContactPill
						icon={<MapPin className="size-3.5" />}
						label="城市"
						value={doc.basics.location}
						placeholder="杭州 / 上海"
						onChange={(v) => patchBasics({ location: v })}
					/>
					<ContactPill
						icon={<Globe className="size-3.5" />}
						label="个人网站"
						value={doc.basics.website}
						placeholder="https://example.com"
						onChange={(v) => patchBasics({ website: v })}
					/>

					{(doc.basics.links ?? []).map((lk, idx) => (
						<Popover key={lk.id}>
							<PopoverTrigger asChild>
								<button
									type="button"
									className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 font-mono text-xs text-foreground transition-colors hover:bg-muted/80"
								>
									<Link2 className="size-3 text-muted-foreground" />
									<span>{lk.label || lk.url || "外部链接"}</span>
								</button>
							</PopoverTrigger>
							<PopoverContent className="w-72 space-y-2.5 p-3.5">
								<p className="font-medium text-xs">编辑外部链接</p>
								<Input
									className="h-8 text-xs"
									placeholder="显示名（如 GitHub）"
									value={lk.label}
									onChange={(e) =>
										patchBasics({
											links: (doc.basics.links ?? []).map((x, i) =>
												i === idx ? { ...x, label: e.target.value } : x,
											),
										})
									}
								/>
								<Input
									className="h-8 font-mono text-xs"
									placeholder="https://github.com/..."
									value={lk.url}
									onChange={(e) =>
										patchBasics({
											links: (doc.basics.links ?? []).map((x, i) =>
												i === idx ? { ...x, url: e.target.value } : x,
											),
										})
									}
								/>
								<div className="flex justify-end">
									<Button
										size="sm"
										variant="ghost"
										className="text-destructive"
										onClick={() =>
											patchBasics({
												links: (doc.basics.links ?? []).filter(
													(_, i) => i !== idx,
												),
											})
										}
									>
										<Trash2 className="size-3.5" />
										删除链接
									</Button>
								</div>
							</PopoverContent>
						</Popover>
					))}

					<button
						type="button"
						onClick={() =>
							patchBasics({
								links: [
									...(doc.basics.links ?? []),
									{
										id: createLocalResumeId("link"),
										label: "GitHub",
										url: "",
									},
								],
							})
						}
						className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
					>
						<Plus className="size-3" />
						链接
					</button>
				</div>
			</div>

			{/* 求职意向行 */}
			<div
				data-pv="intent"
				onMouseDown={() => onSelectBlock("intent")}
				onFocusCapture={() => onSelectBlock("intent")}
				className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
			>
				<span className="mr-1">求职意向</span>
				<IntentPill
					label="期望岗位"
					value={intent.role ?? ""}
					placeholder="后端 / 基础架构"
					onChange={(v) => patchIntent({ role: v })}
				/>
				<IntentPill
					label="期望城市"
					value={intent.city ?? ""}
					placeholder="杭州、上海"
					onChange={(v) => patchIntent({ city: v })}
				/>
				<IntentPill
					label="到岗时间"
					value={intent.availability ?? ""}
					placeholder="一个月内到岗"
					onChange={(v) => patchIntent({ availability: v })}
				/>
				<IntentPill
					label="工作形式"
					value={intent.work_type ?? ""}
					placeholder="全职 · 可混合办公"
					onChange={(v) => patchIntent({ work_type: v })}
				/>
				<IntentPill
					label="期望薪资"
					value={intent.salary ?? ""}
					placeholder="期望薪资（默认隐藏）"
					locked
					onChange={(v) => patchIntent({ salary: v })}
				/>

				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						setPersonalOpen((v) => !v);
					}}
					className="ml-1 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
				>
					<UserRound className="size-3" />
					个人信息（默认隐藏）
				</button>
			</div>

			{/* 可折叠自定义个人信息键值 */}
			{personalOpen && (
				<div className="mt-3 space-y-2 rounded-xl bg-muted/40 p-3.5 ring-1 ring-border/60">
					<div className="flex items-center justify-between">
						<span className="text-xs font-medium text-muted-foreground">
							自定义个人信息（仅自己可见，可在分享设置中按需打开）
						</span>
						<button
							type="button"
							onClick={() =>
								patchBasics({
									personal_info: [
										...(doc.basics.personal_info ?? []),
										createEmptyPersonalInfoItem(),
									],
								})
							}
							className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
						>
							<Plus className="size-3" />
							添加一项
						</button>
					</div>
					{(doc.basics.personal_info ?? []).length === 0 ? (
						<p className="text-xs text-muted-foreground">
							如国内校招或体制内需要，可添加「出生」「籍贯」「政治面貌」等自定义键值。
						</p>
					) : (
						<div className="space-y-1.5">
							{(doc.basics.personal_info ?? []).map((kv, idx) => (
								<div
									key={kv.id}
									className="grid grid-cols-[108px_minmax(0,1fr)_28px] gap-2"
								>
									<Input
										className="h-8 text-xs"
										placeholder="名称（如籍贯）"
										value={kv.label}
										onChange={(e) =>
											patchBasics({
												personal_info: (doc.basics.personal_info ?? []).map(
													(x, i) =>
														i === idx
															? { ...x, label: e.target.value }
															: x,
												),
											})
										}
									/>
									<Input
										className="h-8 text-xs"
										placeholder="内容"
										value={kv.value}
										onChange={(e) =>
											patchBasics({
												personal_info: (doc.basics.personal_info ?? []).map(
													(x, i) =>
														i === idx
															? { ...x, value: e.target.value }
															: x,
												),
											})
										}
									/>
									<button
										type="button"
										aria-label="删除此个人信息项"
										onClick={() =>
											patchBasics({
												personal_info: (
													doc.basics.personal_info ?? []
												).filter((_, i) => i !== idx),
											})
										}
										className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
									>
										<Trash2 className="size-3.5" />
									</button>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			{/* 个人简介 */}
			<textarea
				data-pv="sum"
				rows={2}
				aria-label="个人简介"
				placeholder="写一段 2–3 句的个人简介，说明核心经验、擅长领域与代表成果…"
				value={doc.basics.summary_md}
				onFocus={() => onSelectBlock("sum")}
				onChange={(e) => patchBasics({ summary_md: e.target.value })}
				className="mt-5 block w-full resize-none border-0 bg-transparent text-[15px] leading-7 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground/50 focus:rounded focus:bg-primary/5"
			/>

			{/* 可拖拽排序的区块列表 */}
			<DndContext
				sensors={sensors}
				collisionDetection={closestCenter}
				onDragEnd={handleDragEnd}
			>
				<SortableContext
					items={doc.sections.map((s) => s.id)}
					strategy={verticalListSortingStrategy}
				>
					{doc.sections.map((sec) => (
						<SortableSectionBlock
							key={sec.id}
							section={sec}
							locale={locale}
							selectedBlockId={selectedBlockId}
							onSelectBlock={onSelectBlock}
							onHoverBlock={onHoverBlock}
							onUpdateSection={(updater) =>
								onChangeDoc((prev) => ({
									...prev,
									sections: prev.sections.map((s) =>
										s.id === sec.id ? updater(s) : s,
									),
								}))
							}
							onRemoveSection={() =>
								onChangeDoc((prev) => ({
									...prev,
									sections: prev.sections.filter((s) => s.id !== sec.id),
								}))
							}
							onOpenProjectImport={() => onOpenProjectImport(sec.id)}
						/>
					))}
				</SortableContext>
			</DndContext>

			{/* 底部「/」斜杠插入命令条 */}
			<div className="relative mt-10 border-t border-border/50 pt-4">
				<input
					aria-label="斜杠插入区块"
					placeholder="输入 / 插入新区块（证书、语言、科研、作品集等）或导入项目"
					value={slashQuery}
					onFocus={() => setSlashOpen(true)}
					onBlur={() => {
						window.setTimeout(() => setSlashOpen(false), 160);
					}}
					onChange={(e) => {
						setSlashQuery(e.target.value);
						setSlashOpen(true);
						setSlashIndex(0);
					}}
					onKeyDown={(e) => {
						if (!slashOpen) return;
						if (e.key === "ArrowDown") {
							e.preventDefault();
							setSlashIndex((i) => (i + 1) % Math.max(1, filteredSlash.length));
						} else if (e.key === "ArrowUp") {
							e.preventDefault();
							setSlashIndex(
								(i) =>
									(i - 1 + Math.max(1, filteredSlash.length)) %
									Math.max(1, filteredSlash.length),
							);
						} else if (e.key === "Enter" && filteredSlash[slashIndex]) {
							e.preventDefault();
							executeSlashOption(filteredSlash[slashIndex]);
						} else if (e.key === "Escape") {
							setSlashOpen(false);
						}
					}}
					className="w-full bg-transparent text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/55 focus:text-foreground"
				/>

				{slashOpen && (
					<div
						role="listbox"
						aria-label="插入区块菜单"
						className="absolute bottom-full left-0 z-30 mb-2 w-80 rounded-xl bg-popover p-1.5 shadow-lg ring-1 ring-border"
					>
						{filteredSlash.length === 0 ? (
							<p className="px-3 py-2 text-xs text-muted-foreground">
								没有匹配的区块类型
							</p>
						) : (
							filteredSlash.map((opt, idx) => (
								<button
									key={opt.key}
									type="button"
									role="option"
									aria-selected={idx === slashIndex}
									onMouseDown={(e) => {
										e.preventDefault();
										executeSlashOption(opt);
									}}
									onMouseEnter={() => setSlashIndex(idx)}
									className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors ${
										idx === slashIndex ? "bg-muted" : ""
									}`}
								>
									<div>
										<p className="font-medium text-sm leading-tight">
											{opt.title}
										</p>
										<p className="text-xs text-muted-foreground">{opt.desc}</p>
									</div>
									{idx === slashIndex && (
										<kbd className="font-mono text-[11px] text-muted-foreground">
											↵
										</kbd>
									)}
								</button>
							))
						)}
					</div>
				)}
			</div>
		</article>
	);
}

function ContactPill({
	icon,
	label,
	value,
	placeholder,
	onChange,
}: {
	icon: React.ReactNode;
	label: string;
	value: string;
	placeholder: string;
	onChange: (next: string) => void;
}) {
	const hasVal = Boolean(value.trim());
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					type="button"
					className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors ${
						hasVal
							? "bg-muted font-mono text-foreground hover:bg-muted/80"
							: "text-muted-foreground ring-1 ring-border/70 hover:text-foreground"
					}`}
				>
					<span className="text-muted-foreground">{icon}</span>
					<span>{hasVal ? value.replace(/^https?:\/\//, "") : `+ ${label}`}</span>
				</button>
			</PopoverTrigger>
			<PopoverContent className="w-64 space-y-2 p-3">
				<p className="font-medium text-xs">{label}</p>
				<Input
					className="h-8 text-xs"
					placeholder={placeholder}
					value={value}
					onChange={(e) => onChange(e.target.value)}
				/>
			</PopoverContent>
		</Popover>
	);
}

function IntentPill({
	label,
	value,
	placeholder,
	locked = false,
	onChange,
}: {
	label: string;
	value: string;
	placeholder: string;
	locked?: boolean;
	onChange: (next: string) => void;
}) {
	const hasVal = Boolean(value.trim());
	return (
		<Popover>
			<PopoverTrigger asChild>
				<button
					type="button"
					onClick={(e) => e.stopPropagation()}
					title={locked ? "默认仅自己可见，可在分享设置里按需放开" : label}
					className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs transition-colors ${
						hasVal && !locked
							? "bg-muted text-foreground hover:bg-muted/80"
							: "text-muted-foreground ring-1 ring-border/70 hover:text-foreground"
					}`}
				>
					{locked && <Lock className="size-3" />}
					<span>{hasVal ? value : `+ ${label}`}</span>
				</button>
			</PopoverTrigger>
			<PopoverContent className="w-60 space-y-2 p-3" onClick={(e) => e.stopPropagation()}>
				<p className="font-medium text-xs">{label}</p>
				<Input
					className="h-8 text-xs"
					placeholder={placeholder}
					value={value}
					onChange={(e) => onChange(e.target.value)}
				/>
				{locked && (
					<p className="text-[11px] text-muted-foreground">
						公开主简历默认隐藏期望薪资，避免信息泄露。
					</p>
				)}
			</PopoverContent>
		</Popover>
	);
}
