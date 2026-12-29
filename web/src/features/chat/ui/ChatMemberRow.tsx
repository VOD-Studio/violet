import {
	iconProps,
	ListItem,
	ListItemAction,
	ListItemContent,
	ListItemDescription,
	ListItemTitle,
} from "@violet/ui";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { ChatMember } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";

/** 列表拥有行高与悬停样式，成员行只提供身份和操作槽。 */
export interface ChatMemberRowProps {
	member: ChatMember;
	subtitle: string;
	/** 成员附加状态说明（如禁言剩余时长与原因），对本站与跨站成员统一展示。 */
	statusText?: string;
	trailing: ReactNode;
}

export function ChatMemberRow({ member, subtitle, statusText, trailing }: ChatMemberRowProps) {
	return (
		<ListItem>
			<ChatAvatar user={member.user} className="size-9 shrink-0" />
			<ListItemContent>
				<ListItemTitle>{member.user.display_name}</ListItemTitle>
				<ListItemDescription>{member.user.federation_id ?? subtitle}</ListItemDescription>
				{statusText && (
					<span className="block truncate text-xs text-destructive">{statusText}</span>
				)}
			</ListItemContent>
			{trailing && <div className="flex shrink-0 items-center gap-1">{trailing}</div>}
		</ListItem>
	);
}

/** 移除权限与请求状态由详情面板判断。 */
export interface RemoveMemberButtonProps {
	member: ChatMember;
	disabled: boolean;
	onRemove: () => void;
}

export function RemoveMemberButton({ member, disabled, onRemove }: RemoveMemberButtonProps) {
	return (
		<ListItemAction
			aria-label={`移除 ${member.user.display_name}`}
			disabled={disabled}
			onClick={onRemove}
		>
			<X {...iconProps(16)} />
		</ListItemAction>
	);
}
