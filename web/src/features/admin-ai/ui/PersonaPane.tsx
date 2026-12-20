/**
 * 「人设档案」页签：左列档案（完整度、语言、当前人设），右侧摘要与激活、编辑入口。
 * 完整编辑仍在 /admin/personas/$id。
 */

import type { PersonaSummary } from "@entities/persona/model/types";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { useActivatePersona, useDeletePersona } from "@features/persona-editor/api/mutations";
import { useAdminPersonas } from "@features/persona-editor/api/queries";
import { ApiError } from "@shared/api/error";
import { formatDateTime } from "@shared/lib/date";
import { localeLabel } from "@shared/ui/locale-switcher";
import { Link } from "@tanstack/react-router";
import {
	Badge,
	Button,
	ConfirmDialog,
	Empty,
	ListHighlight,
	ListHighlightItem,
	Pagination,
	SearchInput,
	Skeleton,
} from "@violet/ui";
import { useState } from "react";
import { toast } from "sonner";

const PERSONA_PAGE_SIZE = 50;

export function PersonaPane() {
	const [search, setSearch] = useState("");
	const [page, setPage] = useState(1);
	const personas = useAdminPersonas({ q: search || undefined, page, limit: PERSONA_PAGE_SIZE });
	const items = personas.data?.data ?? [];
	const totalPages = Math.max(
		1,
		Math.ceil((personas.data?.pagination?.total ?? 0) / PERSONA_PAGE_SIZE),
	);
	const [selectedID, setSelectedID] = useState<string | null>(null);
	const selected = items.find((p) => p.id === selectedID) ?? items[0] ?? null;

	return (
		<div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
			<div className="space-y-2">
				<SearchInput
					aria-label="搜索人设"
					controlSize="sm"
					defaultValue=""
					placeholder="按角色名称搜索…"
					onSearch={(value) => {
						setSearch(value.trim());
						setPage(1);
					}}
				/>
				{personas.isLoading ? (
					<Skeleton className="h-40 rounded-xl" />
				) : personas.isError ? (
					<Empty variant="compact" title="档案列表加载失败" description="稍后再试。" />
				) : items.length === 0 ? (
					<Empty variant="compact" title={search ? "没有匹配的档案" : "还没有人设档案"} />
				) : (
					<ListHighlight>
						<ul aria-label="人设档案" className="space-y-0.5">
							{items.map((persona) => (
								<li key={persona.id}>
									<ListHighlightItem active={persona.id === selected?.id}>
										<button
											type="button"
											aria-current={
												persona.id === selected?.id ? "true" : undefined
											}
											className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 text-left"
											onClick={() => setSelectedID(persona.id)}
										>
											<span className="flex w-full items-center justify-between gap-2">
												<span className="truncate font-medium">
													{personaName(persona)}
												</span>
												{persona.is_active && (
													<Badge tone="ok">当前人设</Badge>
												)}
											</span>
											{persona.subtitle && (
												<span className="w-full truncate text-xs text-muted-foreground">
													{persona.subtitle}
												</span>
											)}
											<span className="text-xs text-muted-foreground">
												{persona.is_complete ? "资料完整" : "待补全"} ·{" "}
												{persona.locales.length} 种语言
											</span>
										</button>
									</ListHighlightItem>
								</li>
							))}
						</ul>
					</ListHighlight>
				)}
				{totalPages > 1 && (
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				)}
			</div>
			{selected && <PersonaDetail key={selected.id} persona={selected} />}
		</div>
	);
}

function personaName(persona: PersonaSummary) {
	return persona.name || `（未命名档案）${persona.id.slice(0, 8)}`;
}

function PersonaDetail({ persona }: { persona: PersonaSummary }) {
	const canManage = useHasPermission("persona:manage");
	const activate = useActivatePersona(persona.id);
	const remove = useDeletePersona(persona.id);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const onActivate = () =>
		activate.mutate(
			{ expected_version: persona.version },
			{
				onSuccess: () => toast.success(`已把「${personaName(persona)}」设为当前人设`),
				onError: (error) =>
					toast.error(
						error instanceof ApiError && error.status === 409
							? "档案已被修改，请刷新后再试"
							: error.message || "设为当前人设失败",
					),
			},
		);

	return (
		<section
			aria-label={`${personaName(persona)} 详情`}
			className="space-y-5 rounded-xl border p-5"
		>
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<h2 className="text-lg font-semibold">{personaName(persona)}</h2>
					<p className="text-xs text-muted-foreground">
						版本 {persona.version} · {formatDateTime(persona.updated_at)} 更新
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					{persona.is_active ? (
						<Badge tone="ok">已是当前人设</Badge>
					) : (
						canManage && (
							<Button
								size="sm"
								variant="outline"
								loading={activate.isPending}
								disabled={!persona.is_complete}
								onClick={onActivate}
							>
								设为当前人设
							</Button>
						)
					)}
					<Button size="sm" asChild>
						<Link to="/admin/personas/$id" params={{ id: persona.id }}>
							{canManage ? "编辑档案" : "查看档案"}
						</Link>
					</Button>
				</div>
			</header>
			{!persona.is_active && !persona.is_complete && (
				<p className="text-sm text-muted-foreground">
					资料还没补全，补全后才能设为当前人设。
				</p>
			)}
			<dl className="grid gap-3 text-sm sm:grid-cols-2">
				<div>
					<dt className="text-xs text-muted-foreground">副标题</dt>
					<dd>{persona.subtitle || "—"}</dd>
				</div>
				<div>
					<dt className="text-xs text-muted-foreground">语言版本</dt>
					<dd>{persona.locales.map(localeLabel).join(" · ") || "—"}</dd>
				</div>
				<div className="sm:col-span-2">
					<dt className="text-xs text-muted-foreground">简介</dt>
					<dd className="wrap-anywhere">{persona.summary || "—"}</dd>
				</div>
				<div>
					<dt className="text-xs text-muted-foreground">资料项</dt>
					<dd>{persona.fact_count} 项</dd>
				</div>
				<div>
					<dt className="text-xs text-muted-foreground">设定图</dt>
					<dd>{persona.image_count} 张</dd>
				</div>
			</dl>
			{persona.is_active && (
				<p className="text-xs text-muted-foreground">
					当前人设显示在公开的{" "}
					<Link to="/persona" className="underline">
						人设页
					</Link>
					；这不代表有程序在线。
				</p>
			)}
			{canManage && !persona.is_active && (
				<div className="border-t pt-4">
					<Button size="sm" variant="ghost" onClick={() => setDeleteOpen(true)}>
						删除档案
					</Button>
				</div>
			)}
			<ConfirmDialog
				open={deleteOpen}
				onOpenChange={setDeleteOpen}
				title={`删除「${personaName(persona)}」？`}
				description="删除后无法恢复，公开页不受影响（它不是当前人设）。"
				confirmLabel="删除"
				loading={remove.isPending}
				onConfirm={() =>
					remove.mutate(
						{ expected_version: persona.version },
						{
							onSuccess: () => {
								setDeleteOpen(false);
								toast.success("人设档案已删除");
							},
							onError: (error) => {
								setDeleteOpen(false);
								toast.error(error.message || "删除失败");
							},
						},
					)
				}
			/>
		</section>
	);
}
