import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	Badge,
	Button,
	Card,
	ConfirmDialog,
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Empty,
	Input,
	Label,
	Segmented,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Skeleton,
	Switch,
	Textarea,
} from "@violet/ui";
import { Download, Pencil, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { buildExportTermsUrl } from "../api/client";
import {
	useCreateModerationTerm,
	useDeleteModerationTerm,
	useImportModerationTerms,
	useModerationTerms,
	useResetBuiltinModerationTerms,
	useUpdateModerationTerm,
} from "../api/queries";
import {
	type ModerationTerm,
	type ModerationTermCategory,
	type ModerationTermKind,
	type ModerationTermSeverity,
	TERM_CATEGORY_LABELS,
	TERM_KIND_LABELS,
	TERM_SEVERITY_LABELS,
} from "../model/types";

interface TermFormState {
	kind: ModerationTermKind;
	pattern: string;
	category: ModerationTermCategory;
	severity: ModerationTermSeverity;
	note: string;
}

const INITIAL_TERM_FORM: TermFormState = {
	kind: "word",
	pattern: "",
	category: "ad",
	severity: "review",
	note: "",
};

const SEVERITY_TONES: Record<ModerationTermSeverity, "danger" | "warning" | "accent" | "neutral"> =
	{
		block: "danger",
		review: "warning",
		mask: "accent",
		none: "neutral",
	};

/** 词库与正则页签：支持敏感词、白名单词、RE2 正则的增删改、TXT/CSV 批量导入导出与恢复默认种子。 */
export function TermsTab() {
	const canManage = useHasPermission("moderation:manage");
	const [kindFilter, setKindFilter] = useState<string>("all");
	const [query, setQuery] = useState("");
	const filter = {
		kind: (kindFilter === "all" ? "" : kindFilter) as ModerationTermKind | "",
		q: query,
	};

	const { data, isLoading, isError, refetch } = useModerationTerms(filter);
	const createTerm = useCreateModerationTerm();
	const updateTerm = useUpdateModerationTerm();
	const deleteTerm = useDeleteModerationTerm();
	const importTerms = useImportModerationTerms();
	const resetBuiltin = useResetBuiltinModerationTerms();

	const [dialogOpen, setDialogOpen] = useState(false);
	const [editing, setEditing] = useState<ModerationTerm | null>(null);
	const [form, setForm] = useState<TermFormState>(INITIAL_TERM_FORM);

	const [importOpen, setImportOpen] = useState(false);
	const [importFormat, setImportFormat] = useState<"txt" | "csv">("txt");
	const [importKind, setImportKind] = useState<ModerationTermKind>("word");
	const [importCategory, setImportCategory] = useState<ModerationTermCategory>("ad");
	const [importSeverity, setImportSeverity] = useState<ModerationTermSeverity>("review");
	const [importContent, setImportContent] = useState("");

	const [deleting, setDeleting] = useState<ModerationTerm | null>(null);
	const [confirmReset, setConfirmReset] = useState(false);

	const openCreate = () => {
		setEditing(null);
		setForm(INITIAL_TERM_FORM);
		setDialogOpen(true);
	};

	const openEdit = (term: ModerationTerm) => {
		setEditing(term);
		setForm({
			kind: term.kind,
			pattern: term.pattern,
			category: term.category,
			severity: term.severity,
			note: term.note,
		});
		setDialogOpen(true);
	};

	const handleSubmitTerm = () => {
		if (!form.pattern.trim()) return;
		if (editing) {
			updateTerm.mutate(
				{
					id: editing.id,
					payload: {
						pattern: form.pattern.trim(),
						category: form.kind === "whitelist" ? "custom" : form.category,
						severity: form.kind === "whitelist" ? "none" : form.severity,
						note: form.note.trim(),
					},
				},
				{ onSuccess: () => setDialogOpen(false) },
			);
			return;
		}
		createTerm.mutate(
			{
				kind: form.kind,
				pattern: form.pattern.trim(),
				category: form.kind === "whitelist" ? "custom" : form.category,
				severity: form.kind === "whitelist" ? "none" : form.severity,
				note: form.note.trim(),
			},
			{ onSuccess: () => setDialogOpen(false) },
		);
	};

	const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		const text = await file.text();
		setImportContent(text);
		if (file.name.toLowerCase().endsWith(".csv")) {
			setImportFormat("csv");
		} else if (file.name.toLowerCase().endsWith(".txt")) {
			setImportFormat("txt");
		}
		e.target.value = "";
	};

	const handleImport = () => {
		if (!importContent.trim()) return;
		importTerms.mutate(
			{
				format: importFormat,
				content: importContent,
				default_kind: importKind,
				default_category: importCategory,
				default_severity: importSeverity,
			},
			{
				onSuccess: () => {
					setImportContent("");
					setImportOpen(false);
				},
			},
		);
	};

	const terms = data ?? [];

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<Segmented
						value={kindFilter}
						onValueChange={setKindFilter}
						segments={[
							{ value: "all", label: "全部" },
							{ value: "word", label: "敏感词" },
							{ value: "whitelist", label: "白名单词" },
							{ value: "regex", label: "正则规则" },
						]}
					/>
					<Input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="搜索词条、正则或备注..."
						className="w-56"
					/>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						asChild
						size="sm"
						variant="secondary"
						title="导出当前筛选范围内的 CSV 词库"
					>
						<a href={buildExportTermsUrl("csv", filter)} download>
							<Download className="size-3.5" aria-hidden="true" />
							<span>导出 CSV</span>
						</a>
					</Button>
					<Button
						asChild
						size="sm"
						variant="ghost"
						title="导出当前筛选范围内的纯文本词库"
					>
						<a href={buildExportTermsUrl("txt", filter)} download>
							<Download className="size-3.5" aria-hidden="true" />
							<span>TXT</span>
						</a>
					</Button>
					{canManage && (
						<>
							<Button
								size="sm"
								variant="secondary"
								onClick={() => setConfirmReset(true)}
							>
								<RotateCcw className="size-3.5" aria-hidden="true" />
								<span>恢复内置种子</span>
							</Button>
							<Button
								size="sm"
								variant="secondary"
								onClick={() => setImportOpen(true)}
							>
								<Upload className="size-3.5" aria-hidden="true" />
								<span>批量导入</span>
							</Button>
							<Button size="sm" onClick={openCreate}>
								<Plus className="size-3.5" aria-hidden="true" />
								<span>新增规则</span>
							</Button>
						</>
					)}
				</div>
			</div>

			{isLoading ? (
				<div className="space-y-2">
					<Skeleton className="h-14 w-full rounded-xl" />
					<Skeleton className="h-14 w-full rounded-xl" />
					<Skeleton className="h-14 w-full rounded-xl" />
				</div>
			) : isError ? (
				<Empty
					title="词库加载失败"
					description="请稍后重试。"
					action={
						<Button size="sm" variant="secondary" onClick={() => refetch()}>
							重试
						</Button>
					}
				/>
			) : terms.length === 0 ? (
				<Empty
					title="暂无匹配规则"
					description="可新增自定义词条、批量导入 TXT/CSV，或点击“恢复内置种子”载入基础词库。"
				/>
			) : (
				<Card className="divide-y divide-border overflow-hidden">
					{terms.map((term) => (
						<div
							key={term.id}
							className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
						>
							<div className="min-w-0 flex-1 space-y-1">
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-mono text-sm font-medium wrap-break-word text-foreground">
										{term.pattern}
									</span>
									<Badge tone="neutral">{TERM_KIND_LABELS[term.kind]}</Badge>
									{term.kind !== "whitelist" && (
										<>
											<Badge tone={SEVERITY_TONES[term.severity]}>
												{TERM_SEVERITY_LABELS[term.severity]}
											</Badge>
											<Badge tone="neutral">
												{TERM_CATEGORY_LABELS[term.category]}
											</Badge>
										</>
									)}
									{term.source === "builtin" && (
										<Badge tone="neutral">内置种子</Badge>
									)}
								</div>
								{term.note && (
									<p className="text-xs text-muted-foreground">{term.note}</p>
								)}
							</div>

							<div className="flex shrink-0 items-center gap-2">
								<Switch
									checked={term.enabled}
									disabled={!canManage || updateTerm.isPending}
									aria-label={`启用规则 ${term.pattern}`}
									onCheckedChange={(checked) =>
										updateTerm.mutate({
											id: term.id,
											payload: { enabled: checked },
										})
									}
								/>
								{canManage && (
									<>
										<Button
											iconOnly
											size="sm"
											variant="ghost"
											aria-label={`编辑规则 ${term.pattern}`}
											onClick={() => openEdit(term)}
										>
											<Pencil className="size-3.5" aria-hidden="true" />
										</Button>
										<Button
											iconOnly
											size="sm"
											variant="ghost"
											aria-label={`删除规则 ${term.pattern}`}
											onClick={() => setDeleting(term)}
										>
											<Trash2
												className="size-3.5 text-destructive"
												aria-hidden="true"
											/>
										</Button>
									</>
								)}
							</div>
						</div>
					))}
				</Card>
			)}

			<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{editing ? "编辑风控规则" : "新增风控规则"}</DialogTitle>
					</DialogHeader>
					<DialogBody className="space-y-4">
						{!editing && (
							<div className="space-y-1.5">
								<Label>规则类型</Label>
								<Select
									value={form.kind}
									onValueChange={(v) =>
										setForm((prev) => ({
											...prev,
											kind: v as ModerationTermKind,
										}))
									}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="word">敏感词</SelectItem>
										<SelectItem value="whitelist">
											白名单词（覆盖子串防误杀）
										</SelectItem>
										<SelectItem value="regex">Go RE2 正则规则</SelectItem>
									</SelectContent>
								</Select>
							</div>
						)}
						<div className="space-y-1.5">
							<Label htmlFor="term-pattern">
								{form.kind === "regex" ? "正则表达式（Go RE2）" : "词条内容"}
							</Label>
							<Input
								id="term-pattern"
								value={form.pattern}
								onChange={(e) =>
									setForm((prev) => ({ ...prev, pattern: e.target.value }))
								}
								placeholder={
									form.kind === "regex"
										? "例如 (?i)t\\.me/[a-z0-9_]{4,}"
										: "输入词条文本"
								}
							/>
						</div>
						{form.kind !== "whitelist" && (
							<div className="grid grid-cols-2 gap-3">
								<div className="space-y-1.5">
									<Label>分类标签</Label>
									<Select
										value={form.category}
										onValueChange={(v) =>
											setForm((prev) => ({
												...prev,
												category: v as ModerationTermCategory,
											}))
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="prohibited">违禁</SelectItem>
											<SelectItem value="ad">广告引流</SelectItem>
											<SelectItem value="abuse">辱骂攻击</SelectItem>
											<SelectItem value="custom">自定义</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="space-y-1.5">
									<Label>严重度</Label>
									<Select
										value={form.severity}
										onValueChange={(v) =>
											setForm((prev) => ({
												...prev,
												severity: v as ModerationTermSeverity,
											}))
										}
									>
										<SelectTrigger className="w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="block">严禁</SelectItem>
											<SelectItem value="review">高敏</SelectItem>
											<SelectItem value="mask">轻度（可打码）</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</div>
						)}
						<div className="space-y-1.5">
							<Label htmlFor="term-note">备注（命中时向审核员展示）</Label>
							<Input
								id="term-note"
								value={form.note}
								onChange={(e) =>
									setForm((prev) => ({ ...prev, note: e.target.value }))
								}
								placeholder="可选说明，例如：常见灰产推广"
							/>
						</div>
					</DialogBody>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setDialogOpen(false)}>
							取消
						</Button>
						<Button
							disabled={
								!form.pattern.trim() || createTerm.isPending || updateTerm.isPending
							}
							onClick={handleSubmitTerm}
						>
							保存
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Dialog open={importOpen} onOpenChange={setImportOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>批量导入词库（TXT / CSV）</DialogTitle>
					</DialogHeader>
					<DialogBody className="space-y-4">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<Segmented
								value={importFormat}
								onValueChange={(v) => setImportFormat(v as "txt" | "csv")}
								segments={[
									{ value: "txt", label: "TXT（每行一词）" },
									{ value: "csv", label: "CSV（含分类/严重度）" },
								]}
							/>
							<label className="cursor-pointer text-xs font-medium text-primary underline-offset-4 hover:underline">
								<span>从本地文件载入</span>
								<input
									type="file"
									accept=".txt,.csv,text/plain,text/csv"
									className="sr-only"
									onChange={handleFilePick}
								/>
							</label>
						</div>
						<div className="grid grid-cols-3 gap-2">
							<div className="space-y-1">
								<Label className="text-xs">默认类型</Label>
								<Select
									value={importKind}
									onValueChange={(v) => setImportKind(v as ModerationTermKind)}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="word">敏感词</SelectItem>
										<SelectItem value="whitelist">白名单词</SelectItem>
										<SelectItem value="regex">正则规则</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">默认分类</Label>
								<Select
									value={importCategory}
									disabled={importKind === "whitelist"}
									onValueChange={(v) =>
										setImportCategory(v as ModerationTermCategory)
									}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="prohibited">违禁</SelectItem>
										<SelectItem value="ad">广告引流</SelectItem>
										<SelectItem value="abuse">辱骂攻击</SelectItem>
										<SelectItem value="custom">自定义</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<div className="space-y-1">
								<Label className="text-xs">默认严重度</Label>
								<Select
									value={importSeverity}
									disabled={importKind === "whitelist"}
									onValueChange={(v) =>
										setImportSeverity(v as ModerationTermSeverity)
									}
								>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="block">严禁</SelectItem>
										<SelectItem value="review">高敏</SelectItem>
										<SelectItem value="mask">轻度</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="import-content">导入内容</Label>
							<Textarea
								id="import-content"
								rows={8}
								value={importContent}
								onChange={(e) => setImportContent(e.target.value)}
								placeholder={
									importFormat === "txt"
										? "# 以 # 开头的注释行会自动跳过\n推广返利\n代开发票"
										: "kind,pattern,category,severity,note,enabled,source\nword,样张,custom,review,暂不启用,false,custom\nwhitelist,现代考古学,custom,none,避免误伤,true,custom"
								}
							/>
						</div>
					</DialogBody>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setImportOpen(false)}>
							取消
						</Button>
						<Button
							disabled={!importContent.trim() || importTerms.isPending}
							onClick={handleImport}
						>
							{importTerms.isPending ? "导入中..." : "开始导入"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={!!deleting}
				onOpenChange={(open) => {
					if (!open) setDeleting(null);
				}}
				title="删除这条风控规则？"
				description={`删除「${deleting?.pattern ?? ""}」后将立即从内存匹配快照移除。`}
				confirmLabel="删除规则"
				destructive
				onConfirm={() => {
					if (!deleting) return;
					deleteTerm.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
				}}
			/>

			<ConfirmDialog
				open={confirmReset}
				onOpenChange={setConfirmReset}
				title="恢复内置精简种子规则？"
				description="将重新补齐缺失或已停用的内置基础规则，不会删除你手动添加的自定义词条。"
				confirmLabel="恢复内置规则"
				destructive={false}
				onConfirm={() => {
					resetBuiltin.mutate(undefined, { onSuccess: () => setConfirmReset(false) });
				}}
			/>
		</div>
	);
}
