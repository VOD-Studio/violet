import { useMe } from "@features/auth/api/queries";
import { DropPair } from "@features/chat/ui/lake/DropPair";
import { useNavigate } from "@tanstack/react-router";
import { WaterButton, WaterSegments } from "@violet/ui";
import { cn } from "cn";
import type { ReactNode } from "react";
import "@features/chat/ui/lake/lake-theme.css";

const PAGES = {
	channels: {
		to: "/admin/chat-channels",
		title: "频道",
		detail: "登录的人都能进，不用邀请",
		permission: "chat:channel-manage",
	},
	federation: {
		to: "/admin/chat-federation",
		title: "跨站",
		detail: "定好和哪些站点互通。两边都加上对方，才能一起聊",
		permission: "chat:federation-view",
	},
	mofu: {
		to: "/admin/mofubot",
		title: "灵伴",
		detail: "Mofu 用自己的账号在站里说话，也能替人做事",
		permission: "settings:view",
	},
	badges: {
		to: "/admin/chat-badges",
		title: "徽章",
		detail: "给了以后，对方可以在聊天外观里戴，最多三枚",
		permission: "chat:manage",
	},
} as const;

type PageID = keyof typeof PAGES;

/** 白底圆角的一块，后台里的内容都放在上面。 */
export const SHEET = "rounded-[30px] bg-card text-card-foreground";

export interface ChatAdminPageProps {
	page: PageID;
	action?: ReactNode;
	children: ReactNode;
}

/** 聊天后台四页共用的湖面底、标题和窄屏上的切换。 */
export function ChatAdminPage({ page, action, children }: ChatAdminPageProps) {
	const { detail } = PAGES[page];
	const navigate = useNavigate();
	const grants = useMe().data?.permissions ?? [];
	const segments = (Object.keys(PAGES) as PageID[])
		.filter((id) => grants.includes("*") || grants.includes(PAGES[id].permission))
		.map((id) => ({ value: id, label: PAGES[id].title }));
	return (
		<div
			data-scene="lake"
			className="chat-lake relative isolate flex h-full min-h-0 flex-col text-foreground"
		>
			<div
				aria-hidden="true"
				className="chat-lake-scene chat-lake-scene-lake absolute inset-0 -z-10"
			/>
			{segments.length > 1 && (
				<div className="shrink-0 rounded-b-[30px] bg-card px-3.5 pt-1 pb-3 md:hidden">
					<WaterSegments
						label="聊天后台"
						segments={segments}
						value={page}
						onValueChange={(id) => void navigate({ to: PAGES[id].to })}
					/>
				</div>
			)}
			<div className="min-h-0 flex-1 overflow-y-auto px-3 pt-5 pb-10 [scrollbar-width:none] md:px-6 md:pt-6 md:pb-15 lg:px-12">
				<div className="mx-auto max-w-260">
					<div className="mb-4 flex items-center gap-3 px-2 md:min-h-11 md:gap-5">
						{/* 标题由后台布局渲染，换页时焦点也落在那里 */}
						<p className="flex-1 text-sm text-muted-foreground md:text-base">
							{detail}
						</p>
						{action}
					</div>
					{children}
				</div>
			</div>
		</div>
	);
}

/** 没有内容或没加载出来时，整块只说一句话。 */
export function AdminNote({
	title,
	detail,
	action,
	onRetry,
}: {
	title: string;
	detail?: string;
	action?: ReactNode;
	onRetry?: () => void;
}) {
	return (
		<div
			role={onRetry ? "alert" : undefined}
			className={cn(SHEET, "grid justify-items-center gap-1 px-6 py-14 text-center")}
		>
			<DropPair className="mb-3" />
			<b className="text-[17px] font-semibold">{title}</b>
			{detail && <span className="text-sm text-muted-foreground">{detail}</span>}
			{(action || onRetry) && (
				<div className="mt-3.5">
					{action ?? (
						<WaterButton size="sm" variant="soft" onClick={onRetry}>
							再试一次
						</WaterButton>
					)}
				</div>
			)}
		</div>
	);
}
