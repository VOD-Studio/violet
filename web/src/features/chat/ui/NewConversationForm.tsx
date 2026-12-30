import { Input, iconProps, WaterButton, WaterDialog, WaterRow, WaterSearch } from "@violet/ui";

import { cn } from "cn";
import { Check, Users, X } from "lucide-react";
import { useDeferredValue, useLayoutEffect, useState } from "react";
import { toast } from "sonner";
import { useChatContacts, useCreateChatConversation } from "../api/queries";
import type { ChatUser } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { ChatContactSkeleton } from "./ChatContactSkeleton";

export interface NewConversationFormProps {
	open: boolean;
	/** 创建成功后接收新会话 ID。 */
	onCreated: (id: string) => void;
	/** 关闭浮层。 */
	onClose: () => void;
}

/** 新建会话浮层：私聊/群聊合一，搜索选人后创建。 */
export function NewConversationForm({ open, onCreated, onClose }: NewConversationFormProps) {
	const [memberSearch, setMemberSearch] = useState("");
	const [selectedUsers, setSelectedUsers] = useState<ChatUser[]>([]);
	const [title, setTitle] = useState("");
	const [busy, setBusy] = useState(false);
	const deferredSearch = useDeferredValue(memberSearch.trim());
	const contactsQuery = useChatContacts(deferredSearch, open);
	const contacts = contactsQuery.data?.pages.flatMap((page) => page.data) ?? [];
	const create = useCreateChatConversation();
	const isRoom = selectedUsers.length > 1;
	useLayoutEffect(() => {
		if (!open) return;
		setMemberSearch("");
		setSelectedUsers([]);
		setTitle("");
	}, [open]);
	const toggleUser = (user: ChatUser) => {
		setSelectedUsers((current) =>
			current.some((selected) => selected.id === user.id)
				? current.filter((selected) => selected.id !== user.id)
				: [...current, user],
		);
	};

	const submit = async () => {
		if (selectedUsers.length === 0) return;
		setBusy(true);
		try {
			const conversation = await create.mutateAsync({
				kind: isRoom ? "room" : "direct",
				title: isRoom ? title.trim() || undefined : undefined,
				participant_ids: selectedUsers.map((user) => user.id),
			});
			onCreated(conversation.id);
		} catch {
			toast.error("无法创建会话", { description: "请确认成员选择后重试" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<WaterDialog
			className="chat-lake"
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen) onClose();
			}}
			title={isRoom ? "新建群聊" : "发起私聊"}
			footer={
				<WaterButton
					className="w-full"
					disabled={busy || selectedUsers.length === 0}
					loading={busy}
					onClick={() => void submit()}
				>
					<Users />
					{isRoom ? "创建群聊" : "发起私聊"}
				</WaterButton>
			}
		>
			<WaterSearch
				className="mb-3"
				aria-label="搜索成员"
				placeholder="搜索用户名或展示名"
				value={memberSearch}
				onValueChange={setMemberSearch}
			/>
			{selectedUsers.length > 0 && (
				<div className="flex flex-wrap gap-1.5 pb-3">
					{selectedUsers.map((user) => (
						<button
							aria-label={`移除 ${user.display_name}`}
							className="inline-flex items-center gap-1.5 rounded-full bg-secondary py-0.5 pl-1.5 pr-2 text-xs font-medium text-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
							key={user.id}
							onClick={() => toggleUser(user)}
							type="button"
						>
							<ChatAvatar user={user} className="size-4" linked={false} />
							<span>{user.display_name}</span>
							<X {...iconProps(12, "opacity-60")} />
						</button>
					))}
				</div>
			)}

			<div className="space-y-1">
				{contactsQuery.isLoading ? (
					<ChatContactSkeleton />
				) : contactsQuery.isError ? (
					<p className="px-4 py-6 text-center text-sm text-destructive">
						成员加载失败，请稍后重试
					</p>
				) : contacts.length > 0 ? (
					contacts.map((user) => {
						const selected = selectedUsers.some((item) => item.id === user.id);
						return (
							<WaterRow
								key={user.id}
								size="sm"
								aria-pressed={selected}
								aria-label={`${selected ? "取消选择" : "选择"} ${user.display_name}`}
								className={selected ? "bg-accent" : "hover:bg-secondary"}
								onClick={() => toggleUser(user)}
								leading={
									<ChatAvatar user={user} className="size-11" linked={false} />
								}
								title={user.display_name}
								detail={`@${user.username}`}
								badge={
									<span
										className={cn(
											"grid size-6 shrink-0 -translate-y-1/2 place-items-center rounded-full border",
											selected
												? "border-primary bg-primary text-primary-foreground"
												: "border-muted-foreground/40",
										)}
									>
										{selected && <Check className="size-4" />}
									</span>
								}
							/>
						);
					})
				) : (
					<p className="px-4 py-6 text-center text-sm text-muted-foreground">
						{deferredSearch ? "没有匹配的用户" : "输入用户名搜索成员"}
					</p>
				)}
			</div>
			{isRoom && (
				<Input
					aria-label="群聊名称"
					classNames={{ control: "mt-3" }}
					onChange={(event) => setTitle(event.target.value)}
					placeholder="群聊名称（可选）"
					value={title}
				/>
			)}
		</WaterDialog>
	);
}
