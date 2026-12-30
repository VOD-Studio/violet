import { cn } from "cn";
import type { MofuBotAccountInfo } from "../api/mofubot";

/** Mofu 的头像，没设时是名字的第一个字。 */
export function MofuFace({
	account,
	dim = false,
	className,
}: {
	account?: MofuBotAccountInfo;
	/** 还不能说话时淡一些。 */
	dim?: boolean;
	className?: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-xl font-semibold text-primary-foreground transition-opacity",
				dim && "opacity-45",
				className,
			)}
		>
			{account?.avatar_url ? (
				<img alt="" src={account.avatar_url} className="size-full object-cover" />
			) : (
				(account?.name || "M").slice(0, 1).toUpperCase()
			)}
		</span>
	);
}
