import { CHAT_BADGES } from "@entities/chat-badge";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { useOwnChatBadges } from "../../api/appearance-queries";
import { MAX_EQUIPPED_BADGES } from "../../model/appearance";
import { ListNote } from "../ListStates";
import { WaterDots } from "../lake/WaterDots";

export interface BadgeChoicesProps {
	userID: string;
	/** 戴着的徽章，顺序就是展示的顺序。 */
	value: readonly string[];
	disabled: boolean;
	onChange: (ids: string[]) => void;
}

/** 徽章两列，得到过的排在前面；点一下戴上，再点取下。 */
export function BadgeChoices({ userID, value, disabled, onChange }: BadgeChoicesProps) {
	const grants = useOwnChatBadges(userID, true);
	if (grants.isError) {
		return (
			<ListNote
				title="徽章没加载出来"
				detail="可能是网络不好"
				action={
					<WaterButton size="sm" variant="soft" onClick={() => void grants.refetch()}>
						再试一次
					</WaterButton>
				}
			/>
		);
	}
	if (!grants.data) {
		return (
			<div role="status" className="flex justify-center py-10">
				<WaterDots />
				<span className="sr-only">正在读取徽章</span>
			</div>
		);
	}
	const owned = new Set(grants.data.map((grant) => grant.badge_id));
	const badges = [...CHAT_BADGES].sort(
		(a, b) => Number(owned.has(b.id)) - Number(owned.has(a.id)),
	);
	return (
		<fieldset disabled={disabled}>
			<legend className="px-1 pb-2.5 text-[13px] text-muted-foreground">
				最多戴三枚，按你点的顺序排。
			</legend>
			<div className="grid grid-cols-2 gap-2.5">
				{badges.map((badge) => {
					const has = owned.has(badge.id);
					const order = value.indexOf(badge.id);
					const worn = order >= 0;
					const full = !worn && value.length >= MAX_EQUIPPED_BADGES;
					return (
						<button
							key={badge.id}
							type="button"
							aria-pressed={worn}
							disabled={!worn && (!has || full)}
							onClick={() =>
								onChange(
									worn
										? value.filter((id) => id !== badge.id)
										: [...value, badge.id],
								)
							}
							className="group grid content-start justify-items-center gap-1.5 text-[13px]/snug text-muted-foreground outline-none disabled:opacity-50 aria-pressed:font-bold aria-pressed:text-foreground"
						>
							<span
								className={cn(
									"grid h-15 w-full place-items-center rounded-[20px] bg-(--lake) px-2 transition-[border-radius,background-color] duration-250 group-aria-pressed:rounded-[38px] group-aria-pressed:bg-(--lake-soft-strong) group-focus-visible:outline-2 group-focus-visible:outline-ring motion-reduce:transition-none",
									!has && "grayscale",
								)}
							>
								<img
									src={badge.image}
									alt={badge.name}
									className="max-h-9 max-w-full object-contain"
									loading="lazy"
									decoding="async"
									draggable={false}
								/>
							</span>
							{worn
								? `第 ${order + 1} 枚`
								: !has
									? "还没得到"
									: full
										? "已经戴满"
										: "点一下戴上"}
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
