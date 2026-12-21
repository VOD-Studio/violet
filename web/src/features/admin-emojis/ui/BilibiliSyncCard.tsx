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
	/** 当前 B站同步分组数，用在状态提示里 */
	groupCount: number;
}

/**
 * BilibiliSyncCard - 顶部工具栏中的紧凑 B站表情同步入口
 *
 * 收拢为单枚带状态点的触发按钮；点击弹窗输入 Cookie（只用于本次拉取，不落库）。
 * 同步进行中时展示实时分组进度，完成后自动刷新后台与前台表情缓存。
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

	useEffect(() => {
		if (isFailed && status?.error) {
			toast.error(`重新拉取失败: ${status.error}`);
		}
	}, [isFailed, status?.error]);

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
	const stateText = isRunning
		? `拉取中 ${done}/${total}`
		: isFailed
			? "上次拉取失败"
			: isDone
				? "上次拉取成功"
				: "未同步";
	const finished = status?.finished_at ? formatDateTime(status.finished_at) : "";
	const tooltip = [stateText, finished, `共 ${groupCount} 个 B站分组`]
		.filter(Boolean)
		.join(" · ");

	return (
		<>
			<Button
				type="button"
				variant="outline"
				size="sm"
				title={tooltip}
				aria-label={`B站表情同步（${tooltip}）`}
				disabled={isRunning || refetch.isPending}
				loading={isRunning || refetch.isPending}
				onClick={() => {
					setCookieError("");
					setCookieOpen(true);
				}}
			>
				{!isRunning && !refetch.isPending ? (
					<span
						aria-hidden="true"
						className={cn(
							"size-1.5 shrink-0 rounded-full",
							isFailed
								? "bg-destructive"
								: isDone
									? "bg-success"
									: "bg-muted-foreground/50",
						)}
					/>
				) : null}
				<RefreshCw {...iconProps(14)} />
				<span>{isRunning ? `同步中 ${done}/${total}` : "B站同步"}</span>
			</Button>

			<PromptDialog
				open={cookieOpen}
				onOpenChange={(open) => {
					setCookieOpen(open);
					if (!open) setCookieError("");
				}}
				title="同步 B站表情"
				description="用你的 B站登录状态拉取可用的表情包。Cookie 只用于这次拉取，不会保存。按名称合并：新表情加入对应分组，已有表情更新图片，你改过的尺寸与启用状态保留；B站下架的表情不会被删除。"
				label="B站 Cookie"
				defaultValue={cookieDefault?.cookie ?? ""}
				placeholder="粘贴完整 cookie 字符串，例如：buvid3=...; SESSDATA=...; bili_jct=..."
				multiline
				confirmLabel="开始同步"
				error={cookieError}
				onValueChange={() => setCookieError("")}
				onConfirm={handleConfirm}
			/>
		</>
	);
}
