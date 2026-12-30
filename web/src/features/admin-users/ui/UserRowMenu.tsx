import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { Link } from "@tanstack/react-router";
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@violet/ui";
import {
	ArchiveRestore,
	BadgeCheck,
	Ban,
	CircleCheck,
	Ellipsis,
	LogOut,
	Merge,
	Pencil,
	Trash2,
} from "lucide-react";
import type { AdminUserDTO } from "../model/types";

/**
 * 用户行尾的「更多操作」：编辑、聊天徽章、合并、退出所有设备，
 * 分隔线后是禁用/启用与注销（已注销视图里换成恢复）。
 * 受保护账号（内置超管、被委派超管而当前不是 root、自己）的处置项不可用并写明原因。
 */
export function UserRowMenu({
	user,
	deleted,
	protectedAccount,
	onEdit,
	onMerge,
	onRevokeSessions,
	onToggleActive,
	onDelete,
	onRestore,
}: {
	user: AdminUserDTO;
	deleted: boolean;
	protectedAccount: boolean;
	onEdit: () => void;
	onMerge: () => void;
	onRevokeSessions: () => void;
	onToggleActive: () => void;
	onDelete: () => void;
	onRestore: () => void;
}) {
	const canEdit = useHasPermission("user:list");
	const canBadges = useHasPermission("chat:manage");
	const canBan = useHasPermission("user:ban");
	const name = user.display_name || user.username;
	// 启用不受保护账号限制（后端只守卫禁用）
	const blockToggle = user.is_active && protectedAccount;
	const reason = protectedAccount ? "受保护账号" : undefined;

	if (!canEdit && !canBadges && !canBan) return null;

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					iconOnly
					variant="ghost"
					size="sm"
					aria-label={`更多操作：${name}`}
					title="更多操作"
				>
					<Ellipsis />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{canEdit ? (
					<DropdownMenuItem onClick={onEdit}>
						<Pencil />
						编辑
					</DropdownMenuItem>
				) : null}
				{canBadges ? (
					<DropdownMenuItem asChild>
						<Link to="/admin/chat-badges" search={{ user: user.id }}>
							<BadgeCheck />
							聊天徽章
						</Link>
					</DropdownMenuItem>
				) : null}
				{canBan && !deleted ? (
					<>
						<DropdownMenuItem
							onClick={onMerge}
							disabled={protectedAccount}
							reason={reason}
						>
							<Merge />
							合并到其他账号
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={onRevokeSessions}
							disabled={protectedAccount}
							reason={reason}
						>
							<LogOut />
							退出所有设备
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant={user.is_active ? "destructive" : undefined}
							onClick={onToggleActive}
							disabled={blockToggle}
							reason={blockToggle ? reason : undefined}
						>
							{user.is_active ? <Ban /> : <CircleCheck />}
							{user.is_active ? "禁用" : "启用"}
						</DropdownMenuItem>
						<DropdownMenuItem
							variant="destructive"
							onClick={onDelete}
							disabled={protectedAccount}
							reason={reason}
						>
							<Trash2 />
							注销
						</DropdownMenuItem>
					</>
				) : null}
				{canBan && deleted ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={onRestore}>
							<ArchiveRestore />
							恢复
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
