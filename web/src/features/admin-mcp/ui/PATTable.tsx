import { useDeletePAT, useRevealPAT } from "@features/admin-mcp/api/queries";
import { type PATDTO, serversForScopes } from "@features/admin-mcp/model/types";
import { formatDate, formatRelativeTime } from "@shared/lib/date";
import {
	type DataTablePagination,
	Empty,
	iconProps,
	List,
	ListItem,
	ListItemAction,
	ListItemContent,
	ListItemDescription,
	ListItemIcon,
	ListItemTitle,
	ListItemValue,
	Pagination,
	Skeleton,
	Tag,
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@violet/ui";

import { Cable, Eye, KeyRound, Pencil, Trash2 } from "lucide-react";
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

/**
 * 访问令牌列表：一行一枚，名称下是它能用的 server 与过期日，右边是最近使用和四个操作。
 */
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

	const reveal_ = (row: PATDTO) => {
		const seq = ++revealSeq.current;
		reveal.mutate(row.id, {
			onSuccess: (next) => {
				reveal.reset();
				if (revealSeq.current === seq) {
					onReveal(next);
				}
			},
		});
	};

	const totalPages = Math.ceil(pagination.total / pagination.pageSize);
	// 吊销了后面一页的最后一枚：这一页空了但前面还有，回到最后一页，免得剩下的令牌翻不到
	const { page, pageSize, onChange } = pagination;
	const emptyPage = !loading && tokens.length === 0 && page > 1 && totalPages > 0;
	React.useEffect(() => {
		if (emptyPage) onChange(Math.min(page - 1, totalPages), pageSize);
	}, [emptyPage, onChange, page, pageSize, totalPages]);

	if (loading && tokens.length === 0) {
		return (
			<div className="space-y-2" aria-busy="true">
				<Skeleton className="h-14" />
				<Skeleton className="h-14" />
			</div>
		);
	}
	if (tokens.length === 0) {
		if (emptyPage) return null;
		return <Empty title="还没有令牌" description="创建一个令牌来接入 MCP" />;
	}

	return (
		<TooltipProvider>
			<List aria-label="访问令牌">
				{tokens.map((row) => {
					const servers = serversForScopes(row.scopes).filter((s) => !s.anonymous);
					return (
						<ListItem key={row.id}>
							<ListItemIcon>
								<KeyRound />
							</ListItemIcon>
							<ListItemContent>
								<ListItemTitle>{row.name}</ListItemTitle>
								<ListItemDescription>
									<span className="inline-flex flex-wrap items-center gap-1 align-middle">
										{servers.map((s) => (
											<Tag key={s.key} size="sm">
												{s.label}
											</Tag>
										))}
										<span>
											{row.expires_at
												? `${formatDate(row.expires_at)} 过期`
												: "永不过期"}
										</span>
									</span>
								</ListItemDescription>
							</ListItemContent>
							<ListItemValue className="hidden sm:inline">
								{row.last_used_at
									? `${formatRelativeTime(row.last_used_at)}使用`
									: "从未使用"}
							</ListItemValue>
							<Tooltip>
								<TooltipTrigger asChild>
									<span>
										<ListItemAction
											disabled={!row.token_viewable || reveal.isPending}
											onClick={() => reveal_(row)}
											aria-label={`查看令牌 ${row.name}`}
										>
											<Eye {...iconProps(16)} />
										</ListItemAction>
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
									<ListItemAction
										onClick={() => {
											cancelPendingReveal();
											onConnect(row);
										}}
										aria-label={`查看令牌 ${row.name} 接入配置`}
									>
										<Cable {...iconProps(16)} />
									</ListItemAction>
								</TooltipTrigger>
								<TooltipContent>接入配置</TooltipContent>
							</Tooltip>
							<Tooltip>
								<TooltipTrigger asChild>
									<ListItemAction
										onClick={() => {
											cancelPendingReveal();
											onEdit(row);
										}}
										aria-label={`编辑令牌 ${row.name}`}
									>
										<Pencil {...iconProps(16)} />
									</ListItemAction>
								</TooltipTrigger>
								<TooltipContent>编辑令牌</TooltipContent>
							</Tooltip>
							<Tooltip>
								<TooltipTrigger asChild>
									<ListItemAction
										className="text-destructive"
										disabled={del.isPending}
										onClick={() => {
											cancelPendingReveal();
											del.mutate(row.id, {
												onSuccess: () => onDeleted?.(row.id),
											});
										}}
										aria-label={`吊销令牌 ${row.name}`}
									>
										<Trash2 {...iconProps(16)} />
									</ListItemAction>
								</TooltipTrigger>
								<TooltipContent>吊销令牌</TooltipContent>
							</Tooltip>
						</ListItem>
					);
				})}
			</List>
			<Pagination
				className="mt-3"
				page={pagination.page}
				totalPages={totalPages}
				onPageChange={(page) => pagination.onChange(page, pagination.pageSize)}
			/>
		</TooltipProvider>
	);
}
