import { Link } from "@tanstack/react-router";
import { iconProps } from "@violet/ui";
import { ArrowRight } from "lucide-react";
import type { SectionAction } from "../lib/section-action";

interface AdminPanelActionProps extends SectionAction {
	caption?: string;
	search?: { status: string };
	onNavigate?: () => void;
}

/** 常驻面板与浮卡共用同一条真实快捷入口。 */
export function AdminPanelAction({
	label,
	to,
	detail,
	caption = "快捷操作",
	search,
	onNavigate,
}: AdminPanelActionProps) {
	return (
		<div className="mt-auto shrink-0 p-3">
			<Link
				to={to}
				search={search}
				onClick={onNavigate}
				className="grid gap-1.5 rounded-lg bg-accent/60 p-3 text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
			>
				<span className="text-xs text-muted-foreground">{caption}</span>
				{detail && <strong className="line-clamp-2 font-medium">{detail}</strong>}
				<span className="flex items-center justify-between gap-2 font-medium text-link">
					{label}
					<ArrowRight {...iconProps(14)} />
				</span>
			</Link>
		</div>
	);
}
