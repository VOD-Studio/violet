import { emojiKeys } from "@features/emojis/api/keys";
import { formatDateTime } from "@shared/lib/date";
import { useQueryClient } from "@tanstack/react-query";
import { Button, iconProps, PromptDialog } from "@violet/ui";
import { cn } from "cn";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminEmojiKeys } from "../api/keys";
import { useRefetchBilibiliEmojis } from "../api/mutations";
import { useBilibiliCookieDefault, useRefetchStatus } from "../api/queries";

interface BilibiliSyncCardProps {
	/** 当前 B站同步分组数，用在「上次结果」一行 */
	groupCount: number;
}

/**
 * BilibiliSyncCard - 表情包列表上方的 B站同步卡
 *
 * 展示上次拉取结果（成功/失败、时间、分组数）与进行中的进度条；
 * 「重新拉取」弹窗输入 Cookie，Cookie 只用于这次拉取，不会保存。
 */
export function BilibiliSyncCard({ groupCount }: BilibiliSyncCardProps) {
	const qc = useQueryClient();
	const { data: status } = useRefetchStatus();
	const { data: cookieDefault } = useBilibiliCookieDefault();
	const refetch = useRefetchBilibiliEmojis();

	const [cookieOpen, setCookieOpen] = useState(false);
	const [cookieError, setCookieError] = useState("");

	const isRunning = status?.state === "running";
	const isFailed = status?.state === "failed";
	const isDone = status?.state === "done";

	// 失败时 toast（依赖 state 触发）
	useEffect(() => {
		if (isFailed && status?.error) {
			toast.error(`重新拉取失败: ${status.error}`);
		}
	}, [isFailed, status?.error]);

	// 完成时刷新分组列表与渲染目录
	useEffect(() => {
		if (isDone) {
			qc.invalidateQueries({ queryKey: adminEmojiKeys.adminGroups() });
			qc.invalidateQueries({ queryKey: emojiKeys.publicGroups() });
			toast.success("B站表情重新拉取完成");
		}
	}, [isDone, qc]);

	const handleConfirm = (value: string) => {
		const cookie = value.trim();
		if (!cookie) {
			setCookieError("请输入 B站 Cookie");
			return false;
		}
		setCookieOpen(false);
		refetch.mutate(cookie, {
			onError: (err) => {
				const msg = err.message.includes("已有") ? "任务进行中，请等待" : err.message;
				toast.error(msg);
			},
		});
	};

	const done = status?.groups_done ?? 0;
	const total = status?.groups_total ?? 0;
	const title = isRunning
		? `拉取中 ${done}/${total} 组`
		: isFailed
			? "上次拉取失败"
			: isDone
				? "上次拉取成功"
				: "还没有拉取过";
	const finished = status?.finished_at ? formatDateTime(status.finished_at) : "";
	const sub = isRunning
		? "可以离开这个页面，完成后会通知你。"
		: [finished, `共 ${groupCount} 个分组`].filter(Boolean).join(" · ");

	return (
		<section aria-label="B站表情同步" className="space-y-2 rounded-xl border p-3">
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<p className="text-sm font-medium">B站表情同步</p>
					<p className="text-xs text-muted-foreground">
						按名称合并：你的自定义分组和使用记录不受影响，B站下架的表情不会被删除。
					</p>
				</div>
			</div>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0">
					<p className="flex items-center gap-1.5 text-sm">
						<span
							aria-hidden
							className={cn(
								"size-1.5 shrink-0 rounded-full",
								isFailed ? "bg-destructive" : "bg-success",
							)}
						/>
						{title}
					</p>
					{sub ? <p className="truncate text-xs text-muted-foreground">{sub}</p> : null}
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={isRunning || refetch.isPending}
					loading={isRunning || refetch.isPending}
					leftIcon={<RefreshCw {...iconProps(14)} />}
					onClick={() => {
						setCookieError("");
						setCookieOpen(true);
					}}
				>
					{isRunning ? "拉取中…" : "重新拉取"}
				</Button>
			</div>
			{isRunning && total > 0 ? (
				<div
					role="progressbar"
					aria-label="B站表情拉取进度"
					aria-valuemin={0}
					aria-valuemax={total}
					aria-valuenow={done}
					className="h-1 overflow-hidden rounded-full bg-muted"
				>
					<div
						className="h-full bg-primary transition-[width]"
						style={{ width: `${Math.round((done / total) * 100)}%` }}
					/>
				</div>
			) : null}
			<PromptDialog
				open={cookieOpen}
				onOpenChange={(open) => {
					setCookieOpen(open);
					if (!open) setCookieError("");
				}}
				title="重新拉取 B站表情"
				description="用你的 B站登录状态拉取可用的表情包。Cookie 只用于这次拉取，不会保存。按名称合并：新表情加入对应分组，已有表情更新图片，你改过的尺寸与启用状态保留；B站下架的表情不会被删除。"
				label="B站 Cookie"
				defaultValue={cookieDefault?.cookie ?? ""}
				placeholder="粘贴完整 cookie 字符串，例如：buvid3=...; SESSDATA=...; bili_jct=..."
				multiline
				confirmLabel="开始拉取"
				error={cookieError}
				onValueChange={() => setCookieError("")}
				onConfirm={handleConfirm}
			/>
		</section>
	);
}
