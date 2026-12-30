import { WaterButton } from "@violet/ui";
import type { ReactNode } from "react";
import { useChatContacts } from "../../api/queries";
import type { ChatUser } from "../../model/types";
import { ListBones, ListNote } from "../ListStates";
import { PersonRow } from "./PersonRow";

/** 最近聊过的人，带在线状态。 */
export interface RecentPerson {
	user: ChatUser;
	online: boolean;
}

export interface PeopleListProps {
	query: string;
	recent: readonly RecentPerson[];
	picked: readonly ChatUser[];
	/** 已经在里面、不能再选的人。 */
	memberIDs?: ReadonlySet<string>;
	/** 没在搜索时排在最前面的入口。 */
	entries?: ReactNode;
	/** 找不到人时改用跨站地址，本站没开跨站时不给。 */
	onUseAddress?: () => void;
	onToggle: (user: ChatUser) => void;
}

/** 可以选的人：先是最近聊过的，再是其他人；搜索时只列搜到的。 */
export function PeopleList({
	query,
	recent,
	picked,
	memberIDs,
	entries,
	onUseAddress,
	onToggle,
}: PeopleListProps) {
	const contacts = useChatContacts(query);
	const found = contacts.data?.pages.flatMap((page) => page.data) ?? [];
	const recentIDs = new Set(recent.map(({ user }) => user.id));
	const others = query ? found : found.filter(({ id }) => !recentIDs.has(id));

	const row = (user: ChatUser, online = false) => (
		<PersonRow
			key={user.id}
			user={user}
			online={online}
			picked={picked.some(({ id }) => id === user.id)}
			blocked={memberIDs?.has(user.id) ? "已经在里面了" : undefined}
			onToggle={() => onToggle(user)}
		/>
	);

	return (
		<>
			{!query && entries}
			{!query && recent.length > 0 && (
				<PeopleGroup label="最近聊过">
					{recent.map(({ user, online }) => row(user, online))}
				</PeopleGroup>
			)}
			{contacts.isLoading ? (
				<ListBones count={4} small />
			) : contacts.isError ? (
				<ListNote
					title="成员没加载出来"
					action={
						<WaterButton
							size="sm"
							variant="soft"
							onClick={() => void contacts.refetch()}
						>
							再试一次
						</WaterButton>
					}
				/>
			) : others.length > 0 ? (
				<PeopleGroup label={query ? "搜到的人" : recent.length ? "其他人" : "站里的人"}>
					{others.map((user) => row(user))}
					{contacts.hasNextPage && (
						<WaterButton
							variant="ghost"
							size="sm"
							className="my-2 justify-self-center"
							loading={contacts.isFetchingNextPage}
							onClick={() => void contacts.fetchNextPage()}
						>
							再看一些
						</WaterButton>
					)}
				</PeopleGroup>
			) : (
				query && (
					<ListNote
						title={`没有叫「${query}」的人`}
						detail={onUseAddress ? "换个写法，或者用跨站地址找" : "换个写法试试"}
						action={
							onUseAddress && (
								<WaterButton size="sm" variant="soft" onClick={onUseAddress}>
									用跨站地址找
								</WaterButton>
							)
						}
					/>
				)
			)}
		</>
	);
}

function PeopleGroup({ label, children }: { label: string; children: ReactNode }) {
	return (
		<section aria-label={label} className="grid">
			<h3 className="px-3 pt-3.5 pb-1 text-[13px] text-muted-foreground">{label}</h3>
			{children}
		</section>
	);
}
