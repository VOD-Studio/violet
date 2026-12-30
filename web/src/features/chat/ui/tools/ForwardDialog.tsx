import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ScrollArea, WaterButton, WaterDialog, WaterInput, WaterSearch } from "@violet/ui";
import { cn } from "cn";
import { X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { type FormEvent, useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { createChatConversation, deleteChatMessage } from "../../api/client";
import { chatKeys } from "../../api/keys";
import { forwardChatMessage } from "../../api/message-tools";
import { useAllChatConversations, useChatContacts } from "../../api/queries";
import { conversationLabel, conversationTargetUser, messagePreview } from "../../lib/conversation";
import { forwardBlock } from "../../lib/message-tools";
import type { ChatConversation, ChatMessage, ChatUser } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";
import { ConversationAvatar } from "../ConversationAvatar";
import { PickMark } from "../gather/PersonRow";
import { ListBones, ListNote } from "../ListStates";
import { MessageGist } from "../MessageGist";

/** 服务端一次最多收这么多个会话。 */
const LIMIT = 20;

/** 已有的会话，或者还没聊过的人。 */
type Target = { key: string; name: string; blocked?: string } & (
	| { conversation: ChatConversation }
	| { user: ChatUser }
);

export interface ForwardDialogProps {
	message: ChatMessage;
	currentUserID: string;
	/** 从看图里打开：贴着右边，不挡住图片中间。 */
	beside?: boolean;
	onClose: () => void;
}

/** 选一个或几个会话，把消息发过去，可以附一句话。 */
export function ForwardDialog({ message, currentUserID, beside, onClose }: ForwardDialogProps) {
	const formID = useId();
	const sourceID = useId();
	const [key] = useState(() => crypto.randomUUID());
	const [search, setSearch] = useState("");
	const [picked, setPicked] = useState<readonly Target[]>([]);
	const [withSource, setWithSource] = useState(true);
	const [comment, setComment] = useState("");
	/** 找人发起的私聊，重试时不再建。 */
	const opened = useRef(new Map<string, string>());
	const qc = useQueryClient();
	const { targets, loading } = useTargets(search, message.conversation_id, currentUserID);

	const send = useMutation({
		mutationFn: async () => {
			const ids: string[] = [];
			for (const target of picked) {
				if ("conversation" in target) {
					ids.push(target.conversation.id);
					continue;
				}
				let id = opened.current.get(target.key);
				if (!id) {
					const created = await createChatConversation({
						kind: "direct",
						participant_ids: [target.user.id],
					});
					id = created.id;
					opened.current.set(target.key, id);
				}
				ids.push(id);
			}
			return forwardChatMessage(
				message,
				{ conversation_ids: ids, comment: comment.trim(), with_source: withSource },
				key,
			);
		},
		onSuccess: (sent) => {
			void qc.invalidateQueries({ queryKey: chatKeys.conversations() });
			const names = picked.map(({ name }) => name);
			const list =
				names.length > 2
					? `${names.slice(0, 2).join("、")} 等 ${names.length} 个会话`
					: names.join("、");
			toast.success(`已转发给 ${list}`, {
				action: { label: "撤销", onClick: () => void takeBack(sent) },
			});
			onClose();
		},
		onError: (error) => toast.error("没转发成功", { description: error.message }),
	});

	const toggle = (target: Target) => {
		if (picked.some((item) => item.key === target.key)) {
			setPicked(picked.filter((item) => item.key !== target.key));
		} else if (picked.length >= LIMIT) {
			toast.info(`一次最多转发给 ${LIMIT} 个会话`);
		} else {
			setPicked([...picked, target]);
		}
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (picked.length > 0 && !send.isPending) send.mutate();
	};

	return (
		<WaterDialog
			className={cn(
				"chat-lake z-(--layer-float) h-[min(600px,calc(100%-2.5rem))] max-md:mb-0 max-md:h-[78%] max-md:w-full max-md:rounded-b-none max-md:data-[state=open]:animate-in max-md:data-[state=open]:duration-300 max-md:data-[state=open]:slide-in-from-bottom",
				beside &&
					"md:me-0 md:h-full md:max-h-none md:w-95 md:rounded-r-none md:data-[state=open]:animate-in md:data-[state=open]:duration-300 md:data-[state=open]:slide-in-from-right",
			)}
			open
			onOpenChange={(open) => !open && onClose()}
			title="转发给"
		>
			<div className="-mx-3 flex h-full min-h-0 flex-col">
				<PickedChips picked={picked} currentUserID={currentUserID} onRemove={toggle} />
				<WaterSearch
					className="mx-1.5 my-2 shrink-0"
					aria-label="搜会话和人"
					placeholder="搜会话和人"
					value={search}
					onValueChange={setSearch}
				/>
				<ScrollArea
					aria-label="可以转发到的会话"
					className="min-h-0 flex-1 [--v-scroll-area-surface:var(--card)]"
				>
					{targets.map((target) => (
						<TargetRow
							key={target.key}
							target={target}
							currentUserID={currentUserID}
							picked={picked.some((item) => item.key === target.key)}
							onToggle={() => toggle(target)}
						/>
					))}
					{targets.length === 0 &&
						(loading ? (
							<ListBones small count={5} />
						) : (
							<ListNote title="没有找到，换个名字试试" />
						))}
				</ScrollArea>
				<form id={formID} onSubmit={submit} className="shrink-0 px-1.5 pt-2.5">
					<div className="flex items-center gap-2.75 rounded-[18px] bg-secondary py-2 ps-2 pe-3.5">
						<MessageGist message={message} />
						<div className="min-w-0 flex-1 leading-snug">
							<b className="block truncate text-sm font-semibold">
								{message.sender.display_name || message.sender.username}
							</b>
							<span className="block truncate text-[13px] text-muted-foreground">
								{messagePreview(message)}
							</span>
						</div>
						<label
							htmlFor={sourceID}
							className="flex shrink-0 cursor-pointer items-center gap-1.75 rounded-full has-focus-visible:outline-2 has-focus-visible:outline-ring text-[13px]"
						>
							<input
								id={sourceID}
								type="checkbox"
								checked={withSource}
								onChange={(event) => setWithSource(event.target.checked)}
								className="sr-only"
							/>
							<PickMark checked={withSource} />
							带上来源
						</label>
					</div>
					<div className="mt-2 flex gap-2">
						<WaterInput
							className="min-w-0 flex-1"
							aria-label="附一句话"
							placeholder="附一句话"
							maxLength={2000}
							value={comment}
							onChange={(event) => setComment(event.target.value)}
						/>
						<WaterButton
							type="submit"
							disabled={picked.length === 0}
							loading={send.isPending}
						>
							{picked.length > 1 ? `发给 ${picked.length} 个` : "发送"}
						</WaterButton>
					</div>
				</form>
			</div>
		</WaterDialog>
	);
}

async function takeBack(sent: readonly ChatMessage[]) {
	const results = await Promise.allSettled(
		sent.map(({ id, conversation_id }) => deleteChatMessage(conversation_id, id)),
	);
	if (results.some(({ status }) => status === "rejected")) toast.error("有几条没撤回来");
}

/** 除了消息所在的会话，搜名字时还会找出没聊过的人。 */
function useTargets(search: string, from: string, currentUserID: string) {
	const query = useDeferredValue(search.trim().toLocaleLowerCase());
	const conversations = useAllChatConversations();
	const contacts = useChatContacts(query, query !== "");
	const targets = useMemo(() => {
		const list: Target[] = [];
		const met = new Set([currentUserID]);
		for (const conversation of conversations.data ?? []) {
			const name = conversationLabel(conversation, currentUserID);
			let words = name;
			if (conversation.kind === "direct") {
				const peer = conversationTargetUser(conversation, currentUserID);
				met.add(peer.id);
				words += ` ${peer.username}`;
			}
			if (conversation.id === from || !words.toLocaleLowerCase().includes(query)) continue;
			list.push({
				key: conversation.id,
				name,
				conversation,
				blocked: forwardBlock(conversation, currentUserID),
			});
		}
		if (query) {
			for (const user of contacts.data?.pages.flatMap((page) => page.data) ?? []) {
				if (met.has(user.id) || user.federation_id) continue;
				list.push({ key: user.id, name: user.display_name || user.username, user });
			}
		}
		return list;
	}, [conversations.data, contacts.data, query, from, currentUserID]);
	return { targets, loading: conversations.isLoading || contacts.isFetching };
}

function TargetAvatar({
	target,
	currentUserID,
	size,
}: {
	target: Target;
	currentUserID: string;
	size: 30 | 42;
}) {
	if ("conversation" in target) {
		return (
			<ConversationAvatar
				conversation={target.conversation}
				currentUserID={currentUserID}
				size={size}
			/>
		);
	}
	return (
		<ChatAvatar
			user={target.user}
			linked={false}
			className={cn("shrink-0", size === 30 ? "size-7.5" : "size-10.5")}
		/>
	);
}

interface TargetRowProps {
	target: Target;
	currentUserID: string;
	picked: boolean;
	onToggle: () => void;
}

function TargetRow({ target, currentUserID, picked, onToggle }: TargetRowProps) {
	return (
		<button
			type="button"
			aria-pressed={picked}
			disabled={target.blocked !== undefined}
			className="flex h-15 w-full items-center gap-3 rounded-[18px] px-2.5 text-left hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
			onClick={onToggle}
		>
			<TargetAvatar target={target} currentUserID={currentUserID} size={42} />
			<span className="min-w-0 flex-1 leading-snug">
				<b className="block truncate font-semibold">{target.name}</b>
				{target.blocked && (
					<small className="block text-[13px] text-muted-foreground">
						{target.blocked}
					</small>
				)}
			</span>
			<PickMark checked={picked} />
		</button>
	);
}

/** 已经选中的会话，点一下去掉。 */
function PickedChips({
	picked,
	currentUserID,
	onRemove,
}: {
	picked: readonly Target[];
	currentUserID: string;
	onRemove: (target: Target) => void;
}) {
	const still = useReducedMotion();
	if (picked.length === 0) return null;
	return (
		<div className="flex shrink-0 [scrollbar-width:none] gap-1.5 overflow-x-auto px-1.5 py-1">
			{picked.map((target) => (
				<motion.button
					key={target.key}
					type="button"
					aria-label={`去掉 ${target.name}`}
					ref={(node) => node?.scrollIntoView?.({ block: "nearest", inline: "nearest" })}
					initial={{ scale: still ? 1 : 0.4 }}
					animate={{ scale: 1 }}
					transition={{ type: "spring", stiffness: 420, damping: 20 }}
					className="flex h-9.5 max-w-44 shrink-0 items-center gap-1.75 rounded-full bg-selected ps-1 pe-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring"
					onClick={() => onRemove(target)}
				>
					<TargetAvatar target={target} currentUserID={currentUserID} size={30} />
					<span className="truncate">{target.name}</span>
					<X aria-hidden="true" className="size-3.5 shrink-0" />
				</motion.button>
			))}
		</div>
	);
}
