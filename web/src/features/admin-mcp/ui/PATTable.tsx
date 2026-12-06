import { useDeletePAT, useRevealPAT } from "@features/admin-mcp/api/queries";
import type { PATDTO } from "@features/admin-mcp/model/types";
import { formatDate, formatDateTime } from "@shared/lib/date";
import {
	Button,
	DataTable,
	type DataTableColumn,
	type DataTablePagination,
	iconProps,
	Tag,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";

import { Cable, Eye, Pencil, Trash2 } from "lucide-react";
import * as React from "react";

export interface PATTableProps {
	tokens: PATDTO[];
	pagination: DataTablePagination;
	loading: boolean;
	/** 跳转接入区，按该令牌 scope 推导可见 server（占位符模式）。 */
	onConnect: (token: PATDTO) => void;
	/** 取回明文凭据后回调，交由页面展示并自动填入下方接入命令。 */
	onReveal: (token: PATDTO) => void;
	onEdit: (token: PATDTO) => void;
	/** 吊销成功后通知页面清理已展开的明文上下文。 */
	onDeleted?: (id: string) => void;
}

export function PATTable({
	tokens,
	pagination,
	loading,
	onConnect,
	onReveal,
	onEdit,
	onDeleted,
}: PATTableProps) {
	const del = useDeletePAT();
	const reveal = useRevealPAT();
	// 递增序号拦截并发竞态：查看请求在途时若触发接入/编辑/吊销或卸载，丢弃迟到明文。
	const revealSeq = React.useRef(0);
	const cancelPendingReveal = () => {
		revealSeq.current += 1;
		reveal.reset();
	};
	React.useEffect(
		() => () => {
			revealSeq.current += 1;
		},
		[],
	);

	const columns: DataTableColumn<PATDTO>[] = [
		{
			key: "name",
			header: "名称",
			cell: (row) => <span className="font-medium">{row.name}</span>,
		},
		{
			key: "scopes",
			header: "权限",
			cell: (row) => (
				<div className="flex flex-wrap gap-1">
					{row.scopes.map((s) => (
						<Tag key={s} size="sm">
							{s}
						</Tag>
					))}
				</div>
			),
		},
		{
			key: "created_at",
			header: "创建时间",
			width: "160px",
			cell: (row) => formatDateTime(row.created_at),
		},
		{
			key: "expires_at",
			header: "过期",
			width: "120px",
			cell: (row) => (row.expires_at ? formatDate(row.expires_at) : "永不过期"),
		},
		{
			key: "last_used_at",
			header: "最后使用",
			width: "120px",
			cell: (row) => (row.last_used_at ? formatDate(row.last_used_at) : "从未使用"),
		},
		{
			key: "_actions",
			header: "操作",
			hideable: false,
			sticky: "right",
			width: "168px",
			cell: (row) => (
				<div className="v-table__row-actions items-center gap-2">
					<Tooltip>
						<TooltipTrigger asChild>
							<span>
								<Button
									iconOnly
									variant="ghost"
									size="sm"
									disabled={!row.token_viewable || reveal.isPending}
									onClick={() => {
										const seq = ++revealSeq.current;
										reveal.mutate(row.id, {
											onSuccess: (next) => {
												reveal.reset();
												if (revealSeq.current === seq) {
													onReveal(next);
												}
											},
										});
									}}
									aria-label={`查看令牌 ${row.name}`}
								>
									<Eye {...iconProps(14)} />
								</Button>
							</span>
						</TooltipTrigger>
						<TooltipContent>
							{row.token_viewable
								? "查看令牌"
								: "无法查看（未加密保存、未配置 API_TOKEN_KEY 或密钥已变更），请重新创建令牌"}
						</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<span>
								<Button
									iconOnly
									variant="ghost"
									size="sm"
									onClick={() => {
										cancelPendingReveal();
										onConnect(row);
									}}
									aria-label={`查看令牌 ${row.name} 接入配置`}
								>
									<Cable {...iconProps(14)} />
								</Button>
							</span>
						</TooltipTrigger>
						<TooltipContent>接入配置</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								iconOnly
								variant="ghost"
								size="sm"
								onClick={() => {
									cancelPendingReveal();
									onEdit(row);
								}}
								aria-label={`编辑令牌 ${row.name}`}
							>
								<Pencil {...iconProps(14)} />
							</Button>
						</TooltipTrigger>
						<TooltipContent>编辑令牌</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<span>
								<Button
									iconOnly
									variant="ghost"
									size="sm"
									className="text-destructive hover:bg-destructive/10 hover:text-destructive"
									onClick={() => {
										cancelPendingReveal();
										del.mutate(row.id, {
											onSuccess: () => onDeleted?.(row.id),
										});
									}}
									disabled={del.isPending}
									aria-label={`吊销令牌 ${row.name}`}
								>
									<Trash2 {...iconProps(14)} />
								</Button>
							</span>
						</TooltipTrigger>
						<TooltipContent>吊销令牌</TooltipContent>
					</Tooltip>
				</div>
			),
		},
	];

	return (
		<TooltipProvider>
			<DataTable<PATDTO>
				columns={columns}
				data={tokens}
				pagination={pagination}
				keyExtractor={(row) => row.id}
				loading={loading}
				storageKey="admin-mcp-pat-columns"
				emptyTitle="还没有令牌"
				emptyDescription="创建一个令牌来接入 MCP"
			/>
		</TooltipProvider>
	);
}
