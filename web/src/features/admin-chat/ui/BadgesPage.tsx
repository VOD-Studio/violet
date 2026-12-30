import {
	type BadgeAsset,
	CHAT_BADGES,
	useGrantBadges,
	useRevokeBadge,
	useUserBadges,
} from "@entities/chat-badge";
import { useAdminUser, useAdminUsers } from "@features/admin-users/api/queries";
import type { AdminUserDTO } from "@features/admin-users/model/types";
import { fetchAppearances } from "@features/chat/api/appearance";
import { AppearanceBadgeStrip } from "@features/chat/ui/appearance/AppearanceBadgeStrip";
import { ChatAvatar } from "@features/chat/ui/ChatAvatar";
import { ListBones, ListNote } from "@features/chat/ui/ListStates";
import { springSet, springTo } from "@shared/lib/spring";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { WaterSearch } from "@violet/ui";
import { cn } from "cn";
import { useDeferredValue, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminNote, ChatAdminPage, SHEET } from "./ChatAdminPage";

export interface BadgesPageProps {
	/** 正在看的人，写在地址里，从用户页能直接跳到某个人。 */
	userID?: string;
	onSelect: (userID: string) => void;
}

/** 给人徽章：左边挑人，右边点一下给，再点一下收回。 */
export function BadgesPage({ userID, onSelect }: BadgesPageProps) {
	const [search, setSearch] = useState("");
	const keyword = useDeferredValue(search.trim());
	const users = useAdminUsers({ page: 1, limit: 50, keyword: keyword || undefined });
	const people = users.data?.data ?? [];
	const wanted = people.find(({ id }) => id === userID);
	const detail = useAdminUser(userID && !wanted ? userID : "");
	const selected = wanted ?? detail.data ?? (userID ? undefined : people[0]);
	return (
		<ChatAdminPage page="badges">
			{users.isError ? (
				<AdminNote
					title="成员没加载出来"
					detail={users.error.message}
					onRetry={() => void users.refetch()}
				/>
			) : (
				<div className="grid items-start gap-3 md:grid-cols-[16.875rem_minmax(0,1fr)] md:gap-5">
					<div className={cn(SHEET, "min-w-0 px-2.5 py-3.5")}>
						<WaterSearch
							className="mx-1 mb-2"
							aria-label="搜名字或用户名"
							placeholder="搜名字或用户名"
							value={search}
							onValueChange={setSearch}
						/>
						{users.isPending ? (
							<ListBones count={4} small />
						) : people.length === 0 ? (
							<ListNote title={`没有叫「${keyword}」的人`} detail="换个名字再搜" />
						) : (
							<ul
								aria-label="成员"
								className="flex overflow-x-auto [scrollbar-width:none] md:max-h-[60vh] md:flex-col md:overflow-y-auto"
							>
								{people.map((person) => (
									<li key={person.id} className="shrink-0">
										<PersonButton
											user={person}
											current={person.id === selected?.id}
											onClick={() => onSelect(person.id)}
										/>
									</li>
								))}
							</ul>
						)}
					</div>
					{selected && <BadgeBoard key={selected.id} user={selected} />}
				</div>
			)}
		</ChatAdminPage>
	);
}

const asChatUser = ({ id, username, display_name, avatar_url }: AdminUserDTO) => ({
	id,
	username,
	display_name: display_name || username,
	avatar_url: avatar_url ?? "",
});

function PersonButton({
	user,
	current,
	onClick,
}: {
	user: AdminUserDTO;
	current: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-current={current || undefined}
			className="grid w-19.5 justify-items-center gap-1 rounded-[20px] px-1 py-2 text-center hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-current:bg-selected md:flex md:h-16 md:w-full md:items-center md:gap-3.25 md:px-3 md:text-left"
			onClick={onClick}
		>
			<ChatAvatar user={asChatUser(user)} linked={false} className="size-11.5 shrink-0" />
			<span className="min-w-0 max-w-full leading-snug md:flex-1">
				<b className="block truncate text-sm font-semibold md:text-base">
					{user.display_name || user.username}
				</b>
				<span className="hidden truncate text-[13px] text-muted-foreground md:block">
					@{user.username}
				</span>
			</span>
		</button>
	);
}

function BadgeBoard({ user }: { user: AdminUserDTO }) {
	const client = useQueryClient();
	const grants = useUserBadges(user.id, true);
	const appearance = useQuery({
		queryKey: ["chat", "appearance", "admin", user.id],
		queryFn: ({ signal }) => fetchAppearances([user.id], signal),
	}).data;
	const grant = useGrantBadges(user.id);
	const revoke = useRevokeBadge(user.id);
	const pending = grant.isPending || revoke.isPending;
	const owned = new Set(grants.data?.map(({ badge_id }) => badge_id));
	const worn = (appearance?.[user.id.toLowerCase()]?.badge_ids ?? []).filter((id) =>
		owned.has(id),
	);
	const name = user.display_name || user.username;

	const change = (badge: BadgeAsset, give: boolean, undoable: boolean) => {
		const options = {
			onSuccess: () => {
				// 收回以后，名字旁边戴着的也要摘掉
				void client.invalidateQueries({ queryKey: ["chat", "appearance"] });
				if (!undoable) return;
				toast.success(
					give
						? `给了 ${name}「${badge.name}」`
						: `收回了 ${name} 的「${badge.name}」${worn.includes(badge.id) ? "，也从名字旁边摘下来了" : ""}`,
					{ action: { label: "撤销", onClick: () => change(badge, !give, false) } },
				);
			},
			onError: (error: Error) =>
				toast.error(give ? "没给成" : "没收回", { description: error.message }),
		};
		if (give) grant.mutate([badge.id], options);
		else revoke.mutate(badge.id, options);
	};

	return (
		<section
			aria-label={`${name} 的徽章`}
			className={cn(
				SHEET,
				"min-w-0 animate-in p-4 duration-200 fade-in motion-reduce:animate-none md:px-5.5 md:py-5",
			)}
		>
			<div className="mb-4.5 flex items-center gap-4">
				<ChatAvatar user={asChatUser(user)} linked={false} className="size-14.5 shrink-0" />
				<div className="min-w-0">
					<b className="flex flex-wrap items-center gap-x-2.25 gap-y-1 text-lg font-bold wrap-anywhere">
						{name}
						<AppearanceBadgeStrip badgeIDs={worn} className="[&_img]:h-5" />
					</b>
					<span className="text-sm text-muted-foreground">
						{grants.isSuccess
							? `有 ${owned.size} 枚，${worn.length ? `正戴着 ${worn.length} 枚` : "一枚都没戴"}`
							: `@${user.username}`}
					</span>
				</div>
			</div>
			{grants.isPending ? (
				<ListBones count={3} small />
			) : grants.isError ? (
				<ListNote
					title="有哪些徽章没读到"
					action={
						<button
							type="button"
							className="font-semibold text-primary"
							onClick={() => void grants.refetch()}
						>
							再试一次
						</button>
					}
				/>
			) : (
				<div className="grid grid-cols-3 gap-x-2.5 gap-y-3.5 xl:grid-cols-4">
					{CHAT_BADGES.map((badge) => (
						<BadgeButton
							key={badge.id}
							badge={badge}
							owned={owned.has(badge.id)}
							worn={worn.includes(badge.id)}
							disabled={pending}
							onClick={() => change(badge, !owned.has(badge.id), true)}
						/>
					))}
				</div>
			)}
		</section>
	);
}

function BadgeButton({
	badge,
	owned,
	worn,
	disabled,
	onClick,
}: {
	badge: BadgeAsset;
	owned: boolean;
	worn: boolean;
	disabled: boolean;
	onClick: () => void;
}) {
	const tile = useRef<HTMLSpanElement>(null);
	const before = useRef(owned);
	useLayoutEffect(() => {
		const element = tile.current;
		if (before.current === owned || !element) return;
		before.current = owned;
		const target = {
			scale: owned ? 0.7 : 1.12,
			paint() {
				element.style.transform =
					Math.abs(target.scale - 1) < 0.002 ? "" : `scale(${target.scale.toFixed(3)})`;
			},
		};
		target.paint();
		springTo(target, "scale", 1, { stiffness: 420, damping: 15 });
		return () => springSet(target, "scale", 1);
	}, [owned]);
	return (
		<button
			type="button"
			aria-pressed={owned}
			aria-label={badge.name}
			// 不用 disabled：等结果时焦点要留在这里
			aria-disabled={disabled}
			className="group grid justify-items-center rounded-[22px] text-[13px] text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			onClick={() => !disabled && onClick()}
		>
			<span
				ref={tile}
				className="mb-1.75 grid h-16.5 w-full place-items-center rounded-[22px] group-aria-pressed:rounded-[33px] group-aria-pressed:bg-selected"
			>
				<img
					alt=""
					src={badge.image}
					loading="lazy"
					decoding="async"
					draggable={false}
					className={cn(
						"h-6.5 w-auto max-w-[90%] object-contain transition-[filter,opacity]",
						!owned &&
							"opacity-45 grayscale group-hover:opacity-100 group-hover:grayscale-0",
					)}
				/>
			</span>
			{worn ? "戴着" : owned ? "有了" : "点一下给"}
		</button>
	);
}
