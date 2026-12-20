import type { RoleDTO } from "@features/admin-roles/model/types";
import {
	Button,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
	iconProps,
} from "@violet/ui";
import { ChevronDown, Lock } from "lucide-react";
import type { AdminUserDTO } from "../model/types";

function roleLabel(roles: RoleDTO[], user: AdminUserDTO): string {
	if (user.is_root) return "root";
	const role = roles.find((r) => r.name === user.role);
	return role?.description || user.role;
}

/**
 * 用户表的角色格：可改时点开选择角色，选中即保存；
 * 不可改（内置超管、自己、无权修改、被委派超管而当前不是 root）时显示带锁的角色名。
 */
export function UserRoleCell({
	user,
	roles,
	locked,
	canGrantSuperadmin,
	pending,
	onChange,
}: {
	user: AdminUserDTO;
	roles: RoleDTO[];
	locked: boolean;
	canGrantSuperadmin: boolean;
	pending: boolean;
	onChange: (role: string) => void;
}) {
	const label = roleLabel(roles, user);
	if (locked) {
		return (
			<span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
				<Lock {...iconProps(14)} aria-hidden="true" />
				{label}
			</span>
		);
	}
	const options = roles.filter((r) => r.name && (r.name !== "superadmin" || canGrantSuperadmin));
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					size="sm"
					variant="ghost"
					className="-ml-2 gap-1 px-2"
					loading={pending}
					aria-label={`修改 ${user.display_name || user.username} 的角色，当前是${label}`}
				>
					{label}
					<ChevronDown {...iconProps(14)} aria-hidden="true" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="min-w-56">
				<DropdownMenuRadioGroup
					value={user.role}
					onValueChange={(next) => {
						if (next !== user.role) onChange(next);
					}}
				>
					{options.map((r) => (
						<DropdownMenuRadioItem
							key={r.name}
							value={r.name as string}
							textValue={r.description || r.name}
						>
							<span className="flex min-w-0 flex-col">
								<span>{r.description || r.name}</span>
								{r.description ? (
									<span className="font-mono text-xs text-muted-foreground">
										{r.name}
									</span>
								) : null}
							</span>
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
