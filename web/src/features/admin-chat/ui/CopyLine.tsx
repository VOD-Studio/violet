import { copyText } from "@shared/lib/clipboard";
import { cn } from "cn";
import { Copy } from "lucide-react";
import { toast } from "sonner";

/** 点一下就复制的地址。 */
export function CopyLine({
	value,
	label,
	className,
}: {
	value: string;
	label: string;
	className?: string;
}) {
	return (
		<button
			type="button"
			aria-label={`${label} ${value}`}
			className={cn(
				"flex h-11.5 w-full items-center gap-2.5 rounded-2xl bg-secondary px-3.5 text-left font-semibold focus-visible:outline-2 focus-visible:outline-ring",
				className,
			)}
			onClick={async () => {
				if (await copyText(value)) toast.success("复制好了");
				else toast.error("没复制成，长按选中再复制");
			}}
		>
			<span className="min-w-0 flex-1 truncate">{value}</span>
			<Copy aria-hidden="true" className="size-4.5 text-muted-foreground" />
		</button>
	);
}
