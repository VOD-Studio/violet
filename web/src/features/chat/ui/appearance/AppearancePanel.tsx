import { ApiError } from "@shared/api/error";
import { springTo } from "@shared/lib/spring";
import { ScrollArea, WaterButton, WaterSegments } from "@violet/ui";
import { useIsPresent } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { toast } from "sonner";
import { fetchOwnAppearance } from "../../api/appearance";
import { useOwnChatAppearance, useSaveChatAppearance } from "../../api/appearance-queries";
import { sameAppearance } from "../../lib/appearance";
import type { ChatAppearance, ChatAppearanceState } from "../../model/appearance";
import { DEFAULT_CHAT_BACKGROUND, useChatBackgroundStore } from "../../model/appearance-background";
import { EMPTY_APPEARANCE } from "../../model/appearance-catalog";
import { useAppearancePreview } from "../../model/appearance-preview";
import type { ChatUser } from "../../model/types";
import { ChatAvatar } from "../ChatAvatar";
import { ListNote } from "../ListStates";
import { LAKE_TINT_ROOT } from "../lake/lake-tint";
import { WaterDots } from "../lake/WaterDots";
import { SidePanel } from "../SidePanel";
import { AppearanceBadgeStrip } from "./AppearanceBadgeStrip";
import { BubbleChoices, CharmChoices, FrameChoices, SceneChoices } from "./AppearanceChoices";
import { BadgeChoices } from "./BadgeChoices";
import { useSavedChatBackground } from "./useChatBackground";

export interface AppearancePanelProps {
	user: ChatUser;
	/** 旁边正开着的对话，用来把自己的消息滚到看得见的地方。 */
	conversationRef: RefObject<HTMLElement | null>;
	onClose: () => void;
}

/**
 * 聊天外观：开着的时候，旁边的真对话就是预览。没点保存，关掉就回到原来。
 *
 * @remarks 放进 `AnimatePresence`；草稿写进 `useAppearancePreview`，开始收起时撤掉。
 */
export function AppearancePanel({ user, conversationRef, onClose }: AppearancePanelProps) {
	const saved = useOwnChatAppearance(user.id);
	const [busy, setBusy] = useState(false);
	useShowOwnMessage(conversationRef);
	return (
		<SidePanel title="聊天外观" half onClose={() => !busy && onClose()}>
			{saved.data ? (
				<AppearanceEditor
					initial={saved.data}
					user={user}
					onClose={onClose}
					onBusyChange={setBusy}
				/>
			) : saved.isError ? (
				<ListNote
					alone
					title="外观没加载出来"
					detail="可能是网络不好"
					action={
						<WaterButton variant="soft" onClick={() => void saved.refetch()}>
							再试一次
						</WaterButton>
					}
				/>
			) : (
				<div role="status" className="flex flex-1 items-center justify-center">
					<WaterDots />
					<span className="sr-only">正在读取你的外观</span>
				</div>
			)}
		</SidePanel>
	);
}

/** 打开时把自己最近一条消息滚进视野，换气泡才看得见。 */
function useShowOwnMessage(conversationRef: RefObject<HTMLElement | null>) {
	useEffect(() => {
		// 等对话让出宽度、改完高度再量
		const frame = requestAnimationFrame(() => {
			const host = conversationRef.current;
			const mine = host?.querySelectorAll<HTMLElement>(
				'[data-chat-group="mine"] [data-chat-bubble]',
			);
			const bubble = mine?.[mine.length - 1];
			const list = bubble?.closest<HTMLElement>(`[${LAKE_TINT_ROOT}]`);
			if (!bubble || !list) return;
			const y = bubble.getBoundingClientRect().top - list.getBoundingClientRect().top;
			if (y > 90 && y < list.clientHeight - 120) return;
			const position = {
				top: list.scrollTop,
				paint: () => {
					list.scrollTop = position.top;
				},
			};
			const target = Math.max(
				0,
				Math.min(
					list.scrollHeight - list.clientHeight,
					list.scrollTop + y - list.clientHeight / 2,
				),
			);
			springTo(position, "top", target, { stiffness: 150, damping: 24 });
		});
		return () => cancelAnimationFrame(frame);
	}, [conversationRef]);
}

const TABS = [
	{ value: "bubble", label: "气泡" },
	{ value: "scene", label: "背景" },
	{ value: "avatar", label: "头像" },
	{ value: "badge", label: "徽章" },
] as const;

type Tab = (typeof TABS)[number]["value"];

interface AppearanceEditorProps {
	/** 打开那一刻存着的外观；之后的后台刷新不打断正在挑的样子。 */
	initial: ChatAppearanceState;
	user: ChatUser;
	onClose: () => void;
	onBusyChange: (busy: boolean) => void;
}

function AppearanceEditor({ initial, user, onClose, onBusyChange }: AppearanceEditorProps) {
	const [tab, setTab] = useState<Tab>("bubble");
	const [base, setBase] = useState(initial);
	const [draft, setDraft] = useState<ChatAppearance>(initial);
	const savedBackground = useSavedChatBackground(user.id);
	const setBackground = useChatBackgroundStore((state) => state.setBackground);
	const [background, setDraftBackground] = useState(savedBackground);
	const [failure, setFailure] = useState<{ conflict: boolean; text: string } | null>(null);
	const [busy, setBusy] = useState(false);
	const save = useSaveChatAppearance(user.id);
	const showPreview = useAppearancePreview((state) => state.show);
	const present = useIsPresent();

	useLayoutEffect(() => {
		showPreview(
			present ? { userID: user.id.toLowerCase(), appearance: draft, background } : null,
		);
	}, [present, showPreview, user.id, draft, background]);
	useLayoutEffect(() => () => showPreview(null), [showPreview]);

	const restyled = !sameAppearance(base, draft);
	const changed = restyled || background !== savedBackground;
	const plain = sameAppearance(draft, EMPTY_APPEARANCE) && background === DEFAULT_CHAT_BACKGROUND;
	const change = (next: Partial<ChatAppearance>) => {
		setDraft((old) => ({ ...old, ...next }));
		setFailure(null);
	};
	const run = async (work: () => Promise<void>) => {
		setBusy(true);
		onBusyChange(true);
		setFailure(null);
		try {
			await work();
		} catch (error) {
			const conflict = error instanceof ApiError && error.status === 409;
			setFailure({
				conflict,
				text: conflict
					? "你在别的设备上刚改过外观。这份还留着，没有存进去。"
					: "没存进去，看看网络再试一次。这份还留着。",
			});
		} finally {
			setBusy(false);
			onBusyChange(false);
		}
	};
	const submit = (force: boolean) =>
		run(async () => {
			if (restyled || force) {
				const { revision } = force ? await fetchOwnAppearance() : base;
				await save.mutateAsync({ ...draft, revision });
			}
			setBackground(user.id, background);
			toast.success(restyled || force ? "外观存好了，别人也看得到" : "背景换好了");
			onClose();
		});
	const reload = () =>
		run(async () => {
			const current = await fetchOwnAppearance();
			setBase(current);
			setDraft(current);
		});

	return (
		<>
			<div className="flex shrink-0 items-center gap-5 px-7 pt-3 pb-4">
				<ChatAvatar user={user} linked={false} className="size-13 shrink-0" />
				<div className="min-w-0">
					<b className="block truncate text-[17px] font-semibold">
						{user.display_name || user.username}
					</b>
					<span className="mt-0.75 flex flex-wrap items-center gap-1.25 text-[13px] text-muted-foreground [&_img]:h-5.5">
						{draft.badge_ids.length > 0 ? (
							<AppearanceBadgeStrip badgeIDs={draft.badge_ids} />
						) : (
							"别人看到的你"
						)}
					</span>
				</div>
			</div>
			<WaterSegments
				className="mx-5 mt-1 mb-3 shrink-0"
				label="外观分类"
				segments={TABS}
				value={tab}
				onValueChange={setTab}
			/>
			<ScrollArea
				key={tab}
				aria-label="可选的样子"
				className="min-h-0 flex-1 animate-in fade-in motion-reduce:animate-none [--v-scroll-area-padding:0.125rem_1.25rem_0.75rem] [--v-scroll-area-surface:var(--card)]"
			>
				{tab === "bubble" ? (
					<BubbleChoices
						value={draft.bubble_theme_id}
						disabled={busy}
						onChange={(id) => change({ bubble_theme_id: id })}
					/>
				) : tab === "scene" ? (
					<SceneChoices
						value={background}
						disabled={busy}
						onChange={(next) => {
							setDraftBackground(next);
							setFailure(null);
						}}
					/>
				) : tab === "avatar" ? (
					<>
						<FrameChoices
							value={draft.avatar_frame_id}
							disabled={busy}
							onChange={(id) => change({ avatar_frame_id: id })}
						/>
						<CharmChoices
							value={draft.avatar_charm_id}
							disabled={busy}
							onChange={(id) => change({ avatar_charm_id: id })}
						/>
					</>
				) : (
					<BadgeChoices
						userID={user.id}
						value={draft.badge_ids}
						disabled={busy}
						onChange={(ids) => change({ badge_ids: ids })}
					/>
				)}
			</ScrollArea>
			<div className="flex shrink-0 flex-wrap items-center gap-2 px-5 pt-3 pb-[max(1.125rem,env(safe-area-inset-bottom))]">
				{failure && (
					<p
						role="alert"
						className="w-full px-0.5 pb-1 text-sm/normal text-(--destructive-text)"
					>
						{failure.text}
					</p>
				)}
				{failure?.conflict ? (
					<>
						<WaterButton variant="soft" disabled={busy} onClick={() => void reload()}>
							读新的
						</WaterButton>
						<WaterButton
							className="ml-auto"
							loading={busy}
							onClick={() => void submit(true)}
						>
							用我这份
						</WaterButton>
					</>
				) : (
					<>
						<WaterButton
							variant="soft"
							disabled={busy || plain}
							onClick={() => {
								change({ ...EMPTY_APPEARANCE, badge_ids: [] });
								setDraftBackground(DEFAULT_CHAT_BACKGROUND);
							}}
						>
							恢复默认
						</WaterButton>
						<WaterButton
							className="ml-auto"
							disabled={!changed}
							loading={busy}
							onClick={() => void submit(false)}
						>
							保存
						</WaterButton>
					</>
				)}
			</div>
		</>
	);
}
