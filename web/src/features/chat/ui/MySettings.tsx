import { ApiError } from "@shared/api/error";
import { copyText } from "@shared/lib/clipboard";
import { SpringHeight } from "@shared/ui/spring-height";
import { SwitchRow } from "@shared/ui/switch-row";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Popover, PopoverTrigger, WaterButton } from "@violet/ui";
import { ChevronLeft, ChevronRight, Copy, Globe } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
	federationSettingsKey,
	fetchFederationSettings,
	updateFederationSettings,
} from "../api/federation";
import { useChatSettings, useUpdateChatSettings } from "../api/queries";
import { useChatSoundMuted } from "../hooks/use-chat-sound-muted";
import { useChatPushNotifications } from "../hooks/useChatPushNotifications";
import { setChatSoundMuted, unlockChatSound } from "../lib/chat-sound";
import type { ChatUser } from "../model/types";
import { ChatAvatar } from "./ChatAvatar";
import { ListBones, ListNote } from "./ListStates";
import { LakePopover } from "./lake/LakePopover";

/** 列表左下角自己的头像，点开是聊天设置：提示音、通知、隐身和跨站地址。 */
export function MySettings({ user }: { user: ChatUser }) {
	const [open, setOpen] = useState(false);
	const [page, setPage] = useState<"main" | "address">("main");
	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (next) setPage("main");
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label="我的聊天设置"
					className="flex min-w-0 flex-1 items-center gap-2 rounded-full pr-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
				>
					<ChatAvatar user={user} className="size-8.5 shrink-0 text-sm" linked={false} />
					<span className="truncate text-[15px] font-semibold">
						{user.display_name || user.username}
					</span>
				</button>
			</PopoverTrigger>
			<LakePopover side="top" aria-label="我的聊天设置" className="w-80 overflow-hidden">
				<SpringHeight>
					<div
						key={page}
						className="animate-in duration-200 fade-in motion-reduce:animate-none"
					>
						{page === "main" ? (
							<MainPage user={user} onOpenAddress={() => setPage("address")} />
						) : (
							<AddressPage onBack={() => setPage("main")} />
						)}
					</div>
				</SpringHeight>
			</LakePopover>
		</Popover>
	);
}

function MainPage({ user, onOpenAddress }: { user: ChatUser; onOpenAddress: () => void }) {
	const muted = useChatSoundMuted();
	const push = useChatPushNotifications();
	const [preview, setPreview] = useState(false);
	const settings = useChatSettings();
	const update = useUpdateChatSettings();
	const hidden = settings.data?.hide_online === true;
	const federation = useFederationSettings();
	const canPush = push.enabled && push.supported;

	return (
		<>
			<div className="grid justify-items-center gap-0.5 px-2.5 pt-3.5 pb-3 text-center">
				<ChatAvatar user={user} className="mb-1.5 size-16 text-2xl" linked={false} />
				<b className="text-[17px] font-semibold">{user.display_name || user.username}</b>
				<span className="text-[13px] text-muted-foreground">
					{hidden ? "隐身中，别人看你是离线" : "在线"}
				</span>
			</div>
			<SwitchRow
				className="px-3"
				title="新消息的提示音"
				checked={!muted}
				onCheckedChange={(on) => {
					setChatSoundMuted(!on);
					if (on) unlockChatSound();
				}}
			/>
			{canPush && (
				<>
					<SwitchRow
						className="px-3"
						title="浏览器通知"
						detail="关掉网页也收得到"
						checked={push.subscribed === true}
						disabled={push.busy}
						onCheckedChange={(on) =>
							on ? void push.enable(preview) : void push.disable()
						}
					/>
					{push.subscribed && (
						<SwitchRow
							className="pr-3 pl-7"
							title="通知里带上消息内容"
							checked={preview}
							disabled={push.busy}
							onCheckedChange={(on) => {
								setPreview(on);
								void push.updatePreview(on);
							}}
						/>
					)}
				</>
			)}
			{settings.isError ? (
				<div className="flex min-h-13.5 items-center gap-3 px-3 font-medium">
					<span className="flex-1">隐身状态没读到</span>
					<WaterButton size="sm" variant="soft" onClick={() => void settings.refetch()}>
						再试一次
					</WaterButton>
				</div>
			) : (
				<SwitchRow
					className="px-3"
					title="隐身"
					detail="别人看你是离线，你还能看到别人"
					checked={hidden}
					disabled={!settings.data || update.isPending}
					onCheckedChange={(on) => update.mutate({ hide_online: on })}
				/>
			)}
			{!federation.unavailable && (
				<button type="button" className="v-water-menu__item" onClick={onOpenAddress}>
					<Globe className="size-5" />
					<span className="flex-1">我的跨站地址</span>
					<ChevronRight className="size-4 text-muted-foreground" />
				</button>
			)}
		</>
	);
}

/** 本站没开跨站时接口返回 404，入口整个不出现。 */
function useFederationSettings() {
	const query = useQuery({
		queryKey: federationSettingsKey,
		queryFn: fetchFederationSettings,
		retry: false,
	});
	return {
		...query,
		unavailable: query.error instanceof ApiError && query.error.status === 404,
	};
}

function AddressPage({ onBack }: { onBack: () => void }) {
	const client = useQueryClient();
	const backRef = useRef<HTMLButtonElement>(null);
	const hidden = useChatSettings().data?.hide_online ?? false;
	const settings = useFederationSettings();
	const update = useMutation({
		mutationFn: updateFederationSettings,
		onSuccess: (saved) => client.setQueryData(federationSettingsKey, saved),
		onError: (error) => toast.error("没存上，再试一次", { description: error.message }),
	});
	useEffect(() => backRef.current?.focus({ preventScroll: true }), []);

	return (
		<>
			<div className="flex h-11.5 items-center gap-0.5">
				<WaterButton
					ref={backRef}
					iconOnly
					variant="ghost"
					aria-label="返回"
					onClick={onBack}
				>
					<ChevronLeft className="size-6" />
				</WaterButton>
				<b className="font-semibold">我的跨站地址</b>
			</div>
			{settings.isPending ? (
				<ListBones count={2} small />
			) : settings.isError ? (
				<ListNote
					title="跨站地址没加载出来"
					action={
						<WaterButton
							size="sm"
							variant="soft"
							onClick={() => void settings.refetch()}
						>
							再试一次
						</WaterButton>
					}
				/>
			) : (
				<>
					<button
						type="button"
						aria-label={`复制跨站地址 ${settings.data.address}`}
						className="mx-1.5 mt-0.5 mb-1.5 flex h-11.5 w-[calc(100%-0.75rem)] items-center gap-2.5 rounded-2xl bg-secondary px-3.5 text-left font-semibold focus-visible:outline-2 focus-visible:outline-ring"
						onClick={async () => {
							if (await copyText(settings.data.address)) toast.success("复制好了");
							else toast.error("没复制成，长按选中再复制");
						}}
					>
						<span className="min-w-0 flex-1 truncate">{settings.data.address}</span>
						<Copy aria-hidden="true" className="size-4.5 text-muted-foreground" />
					</button>
					<p className="px-2.5 pt-0.5 pb-3 text-[13px]/normal text-muted-foreground">
						把它发给别的站点上的朋友，对方就能找到你。
					</p>
					<SwitchRow
						className="px-3"
						title="一起在群里的人能私聊我"
						detail="指别的站点上的人"
						checked={settings.data.allow_federated_dm}
						disabled={update.isPending}
						onCheckedChange={(on) => update.mutate({ allow_federated_dm: on })}
					/>
					<SwitchRow
						className="px-3"
						title="告诉别的站点我读到哪"
						checked={settings.data.share_read_receipts}
						disabled={update.isPending}
						onCheckedChange={(on) => update.mutate({ share_read_receipts: on })}
					/>
					<SwitchRow
						className="px-3"
						title="告诉别的站点我在不在线"
						detail={hidden ? "你在隐身，现在不会告诉" : undefined}
						checked={settings.data.share_presence && !hidden}
						disabled={update.isPending || hidden}
						onCheckedChange={(on) => update.mutate({ share_presence: on })}
					/>
				</>
			)}
		</>
	);
}
