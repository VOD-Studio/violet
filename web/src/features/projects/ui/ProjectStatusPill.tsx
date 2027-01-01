import { PROJECT_STATUS_LABELS, type ProjectStatus } from "@entities/project/model/types";
import { cn } from "cn";

const TONES: Record<ProjectStatus, string> = {
	active: "bg-(--lake-soft) text-(--lake-deep) dark:bg-(--lake-soft-strong)",
	stable: "bg-(--prose-tip-soft) text-(--prose-tip)",
	archived: "bg-(--lake-soft) text-muted-foreground dark:bg-(--lake-soft-strong)",
};

/** 项目的维护状态。 */
export function ProjectStatusPill({
	status,
	className,
}: {
	status: ProjectStatus;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"h-7 rounded-full px-3 text-sm leading-7 font-semibold whitespace-nowrap",
				TONES[status],
				className,
			)}
		>
			{PROJECT_STATUS_LABELS[status]}
		</span>
	);
}
