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
} from "@violet/ui";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import {
	useCreateModerationBlacklist,
	useDeleteModerationBlacklist,
	useModerationBlacklist,
	useUpdateModerationBlacklist,
} from "../api/queries";
import {
	BLACKLIST_KIND_LABELS,
	type BlacklistEntry,
	type ModerationBlacklistKind,
} from "../model/types";

const PLACEHOLDERS: Record<ModerationBlacklistKind, string> = {
	ip_hash: "输入 64 位 SHA256 IP 哈希（或从评论工作台一键拉黑）",
	email: "例如 spam@example.com",
	email_domain: "例如 tempmail.example",
	link_domain: "例如 promo.bad（自动匹配其子域名）",
};

/** 黑名单页签：维护 IP 哈希、邮箱、邮箱域名与外链域名黑名单。 */
export function BlacklistTab() {
	const canManage = useHasPermission("moderation:manage");
	const [kindFilter, setKindFilter] = useState<string>("all");
	const [query, setQuery] = useState("");
	const filter = {
		kind: (kindFilter === "all" ? "" : kindFilter) as ModerationBlacklistKind | "",
		q: query,
	};

	const { data, isLoading, isError, refetch } = useModerationBlacklist(filter);
	const createEntry = useCreateModerationBlacklist();
	const updateEntry = useUpdateModerationBlacklist();
	const deleteEntry = useDeleteModerationBlacklist();

	const [open, setOpen] = useState(false);
	const [kind, setKind] = useState<ModerationBlacklistKind>("link_domain");
	const [value, setValue] = useState("");
	const [reason, setReason] = useState("");
	const [deleting, setDeleting] = useState<BlacklistEntry | null>(null);

	const handleCreate = () => {
		if (!value.trim()) return;
		createEntry.mutate(
			{ kind, value: value.trim(), reason: reason.trim() },
			{
				onSuccess: () => {
					setValue("");
					setReason("");
					setOpen(false);
				},
			},
		);
	};

	const items = data ?? [];

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<Segmented
						value={kindFilter}
						onValueChange={setKindFilter}
						segments={[
							{ value: "all", label: "全部" },
							{ value: "link_domain", label: "外链域名" },
							{ value: "email_domain", label: "邮箱域名" },
							{ value: "email", label: "邮箱" },
							{ value: "ip_hash", label: "IP 哈希" },
						]}
					/>
					<Input
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="搜索值或原因..."
						className="w-56"
					/>
				</div>
				{canManage && (
					<Button size="sm" onClick={() => setOpen(true)}>
						<Plus className="size-3.5" aria-hidden="true" />
						<span>新增黑名单</span>
					</Button>
				)}
			</div>

			{isLoading ? (
				<div className="space-y-2">
					<Skeleton className="h-14 w-full rounded-xl" />
					<Skeleton className="h-14 w-full rounded-xl" />
				</div>
			) : isError ? (
				<Empty
					title="黑名单加载失败"
					description="请稍后重试。"
					action={
						<Button size="sm" variant="secondary" onClick={() => refetch()}>
							重试
						</Button>
					}
				/>
			) : items.length === 0 ? (
				<Empty
					title="黑名单为空"
					description="可在此添加垃圾外链域名、临时邮箱域名，或在评论工作台一键拉黑刷屏账号。"
				/>
			) : (
				<Card className="divide-y divide-border overflow-hidden">
					{items.map((item) => (
						<div
							key={item.id}
							className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
						>
							<div className="min-w-0 flex-1 space-y-1">
								<div className="flex flex-wrap items-center gap-2">
									<Badge tone="danger">{BLACKLIST_KIND_LABELS[item.kind]}</Badge>
									<span className="font-mono text-sm font-medium wrap-break-word text-foreground">
										{item.value}
									</span>
								</div>
								{item.reason && (
									<p className="text-xs text-muted-foreground">{item.reason}</p>
								)}
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<Switch
									checked={item.enabled}
									disabled={!canManage || updateEntry.isPending}
									aria-label={`启用黑名单 ${item.value}`}
									onCheckedChange={(checked) =>
										updateEntry.mutate({
											id: item.id,
											payload: { enabled: checked },
										})
									}
								/>
								{canManage && (
									<Button
										iconOnly
										size="sm"
										variant="ghost"
										aria-label={`移出黑名单 ${item.value}`}
										onClick={() => setDeleting(item)}
									>
										<Trash2
											className="size-3.5 text-destructive"
											aria-hidden="true"
										/>
									</Button>
								)}
							</div>
						</div>
					))}
				</Card>
			)}

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>新增黑名单条目</DialogTitle>
					</DialogHeader>
					<DialogBody className="space-y-4">
						<div className="space-y-1.5">
							<Label>黑名单维度</Label>
							<Select
								value={kind}
								onValueChange={(v) => setKind(v as ModerationBlacklistKind)}
							>
								<SelectTrigger className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="link_domain">外链域名</SelectItem>
									<SelectItem value="email_domain">邮箱域名</SelectItem>
									<SelectItem value="email">邮箱</SelectItem>
									<SelectItem value="ip_hash">IP 哈希</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="bl-value">匹配值</Label>
							<Input
								id="bl-value"
								value={value}
								onChange={(e) => setValue(e.target.value)}
								placeholder={PLACEHOLDERS[kind]}
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="bl-reason">原因备注</Label>
							<Input
								id="bl-reason"
								value={reason}
								onChange={(e) => setReason(e.target.value)}
								placeholder="可选，例如：高频群发推广链接"
							/>
						</div>
					</DialogBody>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setOpen(false)}>
							取消
						</Button>
						<Button
							disabled={!value.trim() || createEntry.isPending}
							onClick={handleCreate}
						>
							加入黑名单
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<ConfirmDialog
				open={!!deleting}
				onOpenChange={(open) => {
					if (!open) setDeleting(null);
				}}
				title="移出黑名单？"
				description={`移出「${deleting?.value ?? ""}」后将立即生效。`}
				confirmLabel="移出黑名单"
				destructive
				onConfirm={() => {
					if (!deleting) return;
					deleteEntry.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
				}}
			/>
		</div>
	);
}
