import { ApiError } from "@shared/api/error";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollArea, WaterButton, WaterInput, WaterSearch } from "@violet/ui";
import { Bookmark, ChevronLeft, Globe, Hash, X } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
	federationSettingsKey,
	fetchFederationSettings,
	inviteRemoteMember,
	openFederatedDM,
} from "../../api/federation";
import { chatKeys } from "../../api/keys";
import { useCreateChatConversation, useInviteChatMember } from "../../api/queries";
import type { RecentPerson } from "../../hooks/use-recent-people";
import type { ChatUser } from "../../model/types";
import { PeopleList } from "./PeopleList";
import { EntryRow } from "./PersonRow";
import { PickedDrops } from "./PickedDrops";
import { isRemoteAddress, RemoteAddress } from "./RemoteAddress";
import { SpillPanel } from "./SpillPanel";

/** 给已有的群拉人时的那个群。 */
export interface GatherRoom {
	id: string;
	title: string;
	memberIDs: ReadonlySet<string>;
	/** 群开了跨站、并且自己能邀请外站的人。 */
	canInviteRemote: boolean;
	/** 自己拉的人要先等房主或房管同意。 */
	needsApproval?: boolean;
}

export interface GatherPanelProps {
	recent: readonly RecentPerson[];
	/** 给出时往这个群里拉人，不给时发起新的聊天。 */
	room?: GatherRoom;
	/** 从哪里漫开，取面板左上角为原点的坐标。 */
	origin: (panel: HTMLElement) => { x: number; y: number };
	className?: string;
	onClose: () => void;
	/** 建好或找到会话后切过去；拉人进群时不用给。 */
	onCreated?: (id: string) => void;
	onBrowseChannels?: () => void;
}

/** 发起聊天和拉人进群共用的一层：选一个人是私聊，选两个以上连成一个群。 */
export function GatherPanel({
	recent,
	room,
	origin,
	className,
	onClose,
	onCreated,
	onBrowseChannels,
}: GatherPanelProps) {
	const [search, setSearch] = useState("");
	const [picked, setPicked] = useState<readonly ChatUser[]>([]);
	const [title, setTitle] = useState("");
	const [remote, setRemote] = useState(false);
	const [address, setAddress] = useState("");
	const [error, setError] = useState("");
	const searchRef = useRef<HTMLInputElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const query = useDeferredValue(search.trim());
	const client = useQueryClient();
	const create = useCreateChatConversation();
	const invite = useInviteChatMember();
	const federation = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		enabled: !room,
		retry: false,
	});
	const canUseAddress = room
		? room.canInviteRemote
		: !(federation.error instanceof ApiError && federation.error.status === 404);
	const isRoom = !room && picked.length > 1;

	useEffect(() => {
		// 手机上直接聚焦输入框会弹出键盘，把刚漫开的一层顶上去
		const touch = window.matchMedia?.("(pointer: coarse)").matches;
		(touch ? headingRef.current : searchRef.current)?.focus({ preventScroll: true });
	}, []);

	const submit = useMutation({
		mutationFn: async () => {
			if (remote) {
				const target = address.trim();
				if (room) {
					await inviteRemoteMember(room.id, target, crypto.randomUUID());
					return null;
				}
				const opened = await openFederatedDM(target);
				await client.invalidateQueries({ queryKey: chatKeys.conversations() });
				return opened.local_room_id;
			}
			if (room) {
				for (const user of picked) {
					await invite.mutateAsync({ id: room.id, userId: user.id });
					// 半路失败时已经进去的人不再重复拉
					setPicked((list) => list.filter(({ id }) => id !== user.id));
				}
				return null;
			}
			const conversation = await create.mutateAsync({
				kind: isRoom ? "room" : "direct",
				title: isRoom ? title.trim() || undefined : undefined,
				participant_ids: picked.map(({ id }) => id),
			});
			return conversation.id;
		},
		onSuccess: (id) => {
			if (id) onCreated?.(id);
			else {
				toast.success(
					remote
						? "邀请发出去了，等对方的站点回应"
						: room?.needsApproval
							? "已经告诉房主和房管，等他们同意"
							: "拉进来了",
				);
				onClose();
			}
		},
		onError: (cause) => {
			if (remote) setError(cause.message);
			else
				toast.error(room ? "没拉进来，看看网络再试一次" : "没建成，看看网络再试一次", {
					description: cause.message,
				});
		},
	});

	const openSaved = useMutation({
		mutationFn: () => create.mutateAsync({ kind: "saved", participant_ids: [] }),
		onSuccess: ({ id }) => onCreated?.(id),
		onError: (cause) => toast.error("没打开收藏", { description: cause.message }),
	});

	const toggle = (user: ChatUser) =>
		setPicked((list) =>
			list.some(({ id }) => id === user.id)
				? list.filter(({ id }) => id !== user.id)
				: [...list, user],
		);
	const useAddress = () => {
		setRemote(true);
		setPicked([]);
	};
	const send = () => {
		if (submit.isPending) return;
		if (remote && !isRemoteAddress(address)) {
			setError("地址要写成 名字@站点域名");
			return;
		}
		setError("");
		submit.mutate();
	};

	const heading = remote
		? "用跨站地址找人"
		: room
			? `拉人进「${room.title}」`
			: isRoom
				? "建一个群"
				: "发起聊天";
	const action = remote
		? room
			? "邀请 TA"
			: "找到 TA"
		: room
			? picked.length
				? `拉进来，${picked.length} 个人`
				: "选要拉进来的人"
			: isRoom
				? `建群，连你 ${picked.length + 1} 个人`
				: picked.length
					? `和 ${picked[0].display_name || picked[0].username} 聊天`
					: "选一个人开始";
	const ready = remote ? address.trim() !== "" : picked.length > 0;

	return (
		<SpillPanel
			label={room ? "拉人进来" : "发起聊天"}
			origin={origin}
			className={className}
			onClose={onClose}
		>
			<div className="flex h-12 shrink-0 items-center gap-1 pr-4.5 pl-3.5">
				<WaterButton
					iconOnly
					variant="ghost"
					aria-label={remote ? "返回选人" : "关闭"}
					onClick={() => {
						if (!remote) return onClose();
						setRemote(false);
						setError("");
					}}
				>
					{remote || room ? <ChevronLeft className="size-6" /> : <X />}
				</WaterButton>
				<h2
					ref={headingRef}
					key={heading}
					tabIndex={-1}
					aria-live="polite"
					className="min-w-0 flex-1 animate-in truncate text-xl font-bold outline-none fade-in motion-reduce:animate-none"
				>
					{heading}
				</h2>
			</div>
			<PickedDrops users={picked} onRemove={toggle} />
			{!remote && (
				<WaterSearch
					ref={searchRef}
					className="mx-4.5 my-2 shrink-0"
					aria-label="搜名字或用户名"
					placeholder="搜名字或用户名"
					value={search}
					onValueChange={setSearch}
				/>
			)}
			<ScrollArea
				aria-label={remote ? "跨站地址" : "可以选的人"}
				className="min-h-0 flex-1 [--v-scroll-area-padding:0_0.625rem_0.625rem] [--v-scroll-area-surface:var(--card)]"
			>
				{remote ? (
					<RemoteAddress
						value={address}
						error={error}
						onChange={(value) => {
							setAddress(value);
							setError("");
						}}
						onSubmit={send}
					/>
				) : (
					<PeopleList
						query={query}
						recent={recent}
						picked={picked}
						memberIDs={room?.memberIDs}
						onToggle={toggle}
						onUseAddress={canUseAddress ? useAddress : undefined}
						entries={
							<>
								{!room && (
									<EntryRow
										icon={<Bookmark />}
										title="写给自己"
										detail="收藏的消息和便签都放在一起"
										onClick={() => openSaved.mutate()}
									/>
								)}
								{onBrowseChannels && (
									<EntryRow
										icon={<Hash />}
										title="逛公开频道"
										detail="不用邀请，进去就能聊"
										onClick={onBrowseChannels}
									/>
								)}
								{canUseAddress && (
									<EntryRow
										icon={<Globe />}
										title="用跨站地址找人"
										detail="别的站点上的朋友"
										onClick={useAddress}
									/>
								)}
							</>
						}
					/>
				)}
			</ScrollArea>
			<div className="grid shrink-0 gap-2 px-4.5 pt-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
				{isRoom && !remote && (
					<WaterInput
						aria-label="群名"
						className="animate-in fade-in motion-reduce:animate-none"
						maxLength={80}
						placeholder="给群起个名字，可以不填"
						value={title}
						onChange={(event) => setTitle(event.target.value)}
					/>
				)}
				<WaterButton
					className="w-full"
					disabled={!ready}
					loading={submit.isPending}
					onClick={send}
				>
					{action}
				</WaterButton>
			</div>
		</SpillPanel>
	);
}
