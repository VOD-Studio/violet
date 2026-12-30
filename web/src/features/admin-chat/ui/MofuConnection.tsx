import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { ExternalLink } from "lucide-react";
import {
	useMofuBotAccount,
	useMofuBotSiteModel,
	useMofuBotStatus,
	useOpenMofuBotAdmin,
} from "../api/mofubot";
import { SHEET } from "./ChatAdminPage";
import { MofuFace } from "./MofuFace";

/** 连上以后的样子，以及去 MofuBot 自己后台的入口。模型、人设和用量都在那里设置。 */
export function MofuConnection({ scriptURL }: { scriptURL: string }) {
	const canManage = useHasPermission("system:manage");
	const status = useMofuBotStatus(canManage).data;
	const account = useMofuBotAccount(canManage).data;
	const siteModel = useMofuBotSiteModel();
	const openAdmin = useOpenMofuBotAdmin();
	const silent = status?.chat_configured === false;
	const offer = silent && status.site_model;
	return (
		<section aria-label="连接" className={cn(SHEET, "p-4 md:px-5.5 md:py-5")}>
			<div className="mb-4 flex items-center gap-3.75">
				<MofuFace account={account} dim={silent} className="size-12.5" />
				<div className="min-w-0 flex-1 leading-normal">
					<b className="block text-[17px] font-bold">
						{silent ? "连上了，还不会说话" : "已经连上"}
					</b>
					<span className="block text-sm text-muted-foreground">
						{!silent
							? "模型、人设和说话有多积极，在 MofuBot 自己的后台里改"
							: offer
								? `先给它一个对话模型。可以直接用网站现在的 ${status.site_model}，聊天会用掉它的额度`
								: "先给它一个对话模型。网站还没填 AI 模型，要到 MofuBot 后台里加"}
					</span>
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				{offer && (
					<WaterButton loading={siteModel.isPending} onClick={() => siteModel.mutate()}>
						用网站的模型
					</WaterButton>
				)}
				{canManage ? (
					<WaterButton
						variant={silent && !offer ? "solid" : "soft"}
						loading={openAdmin.isPending}
						onClick={() => openAdmin.mutate(scriptURL)}
					>
						{silent ? "去 MofuBot 后台加" : "打开 MofuBot 后台"}
						<ExternalLink />
					</WaterButton>
				) : (
					<span className="text-[13px] text-muted-foreground">
						要有系统管理权限才能进 MofuBot 后台、改它的资料
					</span>
				)}
			</div>
		</section>
	);
}
