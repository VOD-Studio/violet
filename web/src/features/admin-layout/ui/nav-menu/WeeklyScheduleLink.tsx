import { usePublicationWeek } from "@entities/post/api/publication-week";
import { Link } from "@tanstack/react-router";
import { Tooltip, TooltipContent, TooltipTrigger } from "@violet/ui";
import { CalendarClock } from "lucide-react";
import { NAV_ITEM_BASE } from "./NavMenuLink";

interface WeeklyScheduleLinkProps {
	collapsed: boolean;
	onNavigate?: () => void;
}

/** 由导航按 post:view 挂载；未取到总数时不显示虚假的零篇。 */
export function WeeklyScheduleLink({ collapsed, onNavigate }: WeeklyScheduleLinkProps) {
	const { query } = usePublicationWeek();
	const total = query.isError ? undefined : query.data?.pagination.total;
	const label = total === undefined ? "本周定时发布" : `本周定时发布 ${total} 篇`;
	const link = (
		<Link
			to="/admin/posts"
			search={{ status: "scheduled" }}
			aria-label={label}
			className={NAV_ITEM_BASE}
			onClick={onNavigate}
		>
			<CalendarClock className="size-4 shrink-0" aria-hidden />
			{!collapsed && (
				<>
					<span>本周定时发布</span>
					<span className="ml-auto text-xs tabular-nums" aria-hidden>
						{total ?? "—"}
					</span>
				</>
			)}
		</Link>
	);
	return collapsed ? (
		<Tooltip>
			<TooltipTrigger asChild>{link}</TooltipTrigger>
			<TooltipContent side="right">{label}</TooltipContent>
		</Tooltip>
	) : (
		link
	);
}
