import { INVITE_ROLES, type InviteRole, inviteRoleLabel } from "@features/auth/lib/invite-role";
import { formatDateTime } from "@shared/lib/date";
import {
	Badge,
	Button,
	ConfirmDialog,
	Empty,
	Field,
	Input,
	Modal,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Skeleton,
} from "@violet/ui";
import { Copy } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { useCreateInvite, useInvites, useRevokeInvite } from "../api/invites";
import type { InviteDTO, InviteStatus } from "../model/invite";

const STATUS: Record<InviteStatus, { label: string; tone: "ok" | "off" | "danger" | "warning" }> = {
	active: { label: "有效", tone: "ok" },
	expired: { label: "已过期", tone: "off" },
	revoked: { label: "已撤销", tone: "danger" },
	exhausted: { label: "已用完", tone: "warning" },
};

/** 注册页地址加邀请令牌；令牌只在生成时出现一次。 */
export function inviteLink(token: string, origin = window.location.origin): string {
	return `${origin}/register?invite=${encodeURIComponent(token)}`;
}

async function copyLink(link: string, desc: string): Promise<void> {
	try {
		await navigator.clipboard.writeText(link);
		toast.success("已复制邀请链接", { description: desc });
	} catch {
		toast.error("浏览器没有允许复制，请手动选中链接复制");
	}
}

interface InviteDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * 邀请注册：上半部分生成链接（默认读者、7 天、不限次数），生成后自动复制；
 * 下半部分列出最近的邀请，看状态、谁通过它注册，并可撤销仍有效的链接。
 */
export function InviteDialog({ open, onOpenChange }: InviteDialogProps) {
	const [role, setRole] = useState<InviteRole>("user");
	const [days, setDays] = useState("7");
	const [maxUses, setMaxUses] = useState("");
	const [note, setNote] = useState("");
	const [link, setLink] = useState<string | null>(null);
	const [revoking, setRevoking] = useState<InviteDTO | null>(null);
	const invites = useInvites(open);
	const create = useCreateInvite();
	const revoke = useRevokeInvite();

	// 每次打开回到默认值，上次生成的链接不再显示（令牌只展示一次）。
	useEffect(() => {
		if (open) {
			setRole("user");
			setDays("7");
			setMaxUses("");
			setNote("");
			setLink(null);
		}
	}, [open]);

	const daysNum = Number(days);
	const maxNum = maxUses.trim() === "" ? undefined : Number(maxUses);
	const daysError =
		Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 90 ? "" : "有效期填 1 到 90 天";
	const maxError =
		maxNum === undefined || (Number.isInteger(maxNum) && maxNum >= 1 && maxNum <= 1000)
			? ""
			: "次数填 1 到 1000，留空表示不限";

	const onSubmit = (e: FormEvent) => {
		e.preventDefault();
		if (daysError || maxError) return;
		create.mutate(
			{ role, expires_in_days: daysNum, max_uses: maxNum, note: note.trim() || undefined },
			{
				onSuccess: (created) => {
					const url = inviteLink(created.token);
					setLink(url);
					void copyLink(url, `${daysNum} 天内有效，注册后默认是${inviteRoleLabel(role)}`);
				},
			},
		);
	};

	const items = invites.data?.data ?? [];

	return (
		<>
			<Modal
				open={open}
				onOpenChange={onOpenChange}
				title="邀请注册"
				description="生成链接发给对方，对方用它注册并验证邮箱后账号即开通。"
				size="lg"
			>
				<form onSubmit={onSubmit} className="space-y-4" aria-label="生成邀请链接">
					<div className="grid gap-4 sm:grid-cols-3">
						<Field label="注册后的角色">
							<Select value={role} onValueChange={(v) => setRole(v as InviteRole)}>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{INVITE_ROLES.map((r) => (
										<SelectItem key={r} value={r}>
											{inviteRoleLabel(r)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
						<Field label="有效期（天）" error={daysError}>
							<Input
								inputMode="numeric"
								value={days}
								onChange={(e) => setDays(e.target.value)}
							/>
						</Field>
						<Field label="使用次数上限" error={maxError}>
							<Input
								inputMode="numeric"
								placeholder="不限"
								value={maxUses}
								onChange={(e) => setMaxUses(e.target.value)}
							/>
						</Field>
					</div>
					<Field label="备注" hint="只有后台看得到，如发给谁">
						<Input
							value={note}
							maxLength={100}
							onChange={(e) => setNote(e.target.value)}
						/>
					</Field>
					<div className="flex justify-end">
						<Button type="submit" loading={create.isPending}>
							生成并复制链接
						</Button>
					</div>
					{link && (
						<div className="flex items-center gap-2">
							<Input
								readOnly
								value={link}
								aria-label="邀请链接"
								onFocus={(e) => e.target.select()}
							/>
							<Button
								type="button"
								variant="outline"
								onClick={() =>
									void copyLink(link, "链接只显示这一次，关掉后无法再查看")
								}
							>
								<Copy aria-hidden="true" />
								复制
							</Button>
						</div>
					)}
				</form>

				<section className="mt-8 space-y-3" aria-label="最近的邀请">
					<h3 className="text-sm font-semibold">最近的邀请</h3>
					{invites.isLoading ? (
						<Skeleton className="h-20 rounded-lg" />
					) : invites.isError ? (
						<Empty
							variant="compact"
							title="邀请列表加载失败"
							description="稍后再试。"
						/>
					) : items.length === 0 ? (
						<Empty variant="compact" title="还没有生成过邀请链接" />
					) : (
						<ul className="divide-y rounded-lg border">
							{items.map((inv) => (
								<InviteRow
									key={inv.id}
									invite={inv}
									onRevoke={() => setRevoking(inv)}
								/>
							))}
						</ul>
					)}
				</section>
			</Modal>

			<ConfirmDialog
				open={revoking !== null}
				onOpenChange={(v) => !v && setRevoking(null)}
				title="撤销这个邀请链接？"
				description="撤销后链接立即失效，已经通过它注册的账号不受影响。"
				confirmLabel="撤销"
				loading={revoke.isPending}
				onConfirm={() => {
					if (!revoking) return;
					revoke.mutate(revoking.id, { onSettled: () => setRevoking(null) });
				}}
			/>
		</>
	);
}

function InviteRow({ invite, onRevoke }: { invite: InviteDTO; onRevoke: () => void }) {
	const status = STATUS[invite.status] ?? { label: invite.status, tone: "off" as const };
	const uses =
		invite.max_uses === null
			? `已用 ${invite.used_count} 次 · 不限次数`
			: `已用 ${invite.used_count} / ${invite.max_uses} 次`;
	return (
		<li className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-3.5 py-3 text-sm">
			<div className="min-w-0 flex-1 space-y-1">
				<div className="flex flex-wrap items-center gap-2">
					<Badge tone={status.tone}>{status.label}</Badge>
					<span>{inviteRoleLabel(invite.role)}</span>
					{invite.note && (
						<span className="wrap-anywhere text-muted-foreground">{invite.note}</span>
					)}
				</div>
				<p className="text-xs text-muted-foreground tabular-nums">
					{uses} · {formatDateTime(invite.expires_at)} 到期
				</p>
				{invite.redemptions.length > 0 && (
					<p className="wrap-anywhere text-xs">
						注册的人：{invite.redemptions.map((r) => r.username).join("、")}
					</p>
				)}
			</div>
			{invite.status === "active" && (
				<Button size="sm" variant="ghost" onClick={onRevoke}>
					撤销
				</Button>
			)}
		</li>
	);
}
