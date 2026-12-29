import type { MofuBotWindow } from "@entities/mofubot/model/types";
import { useQuery } from "@tanstack/react-query";
import { Button, Card } from "@violet/ui";
import { AppWindow, Gamepad2, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const AUDIENCE_LABEL: Record<string, string> = {
	room: "群聊应用",
	site: "站内应用",
	user: "个人应用",
};

function pathSegments(path: string): string[] {
	return path.split("?", 1)[0]?.split("/").filter(Boolean) ?? [];
}

function fallbackTitle(path: string): string {
	const segments = pathSegments(path);
	const ui = segments[1]?.split("~", 1)[0];
	return ui || segments[0] || "互动应用";
}

function isRoomPath(path: string): boolean {
	return Boolean(pathSegments(path)[1]?.includes("~"));
}

function FallbackIcon({ icon }: { icon?: string }) {
	if (icon === "game") return <Gamepad2 aria-hidden="true" className="size-5" />;
	if (icon === "toolbox") return <Wrench aria-hidden="true" className="size-5" />;
	return <AppWindow aria-hidden="true" className="size-5" />;
}

/** 站内聊天中展示 MofuBot 插件应用的原生卡片，点击后呼出 MofuBot 统一顶层运行层。 */
export function MofuBotAppCard({ path }: { path: string }) {
	const [bot, setBot] = useState<MofuBotWindow | null>(null);
	const [opening, setOpening] = useState(false);
	const [failedIconUrl, setFailedIconUrl] = useState<string | null>(null);

	useEffect(() => {
		const sync = () => {
			if (window.MofuBot) setBot(window.MofuBot);
		};
		sync();
		window.addEventListener("mofubot:ready", sync);
		return () => window.removeEventListener("mofubot:ready", sync);
	}, []);

	const infoQuery = useQuery({
		queryKey: ["mofubot", "app-info", path],
		queryFn: () => bot?.appInfo?.(path) ?? Promise.resolve(null),
		enabled: Boolean(bot?.appInfo),
		staleTime: (query) => (query.state.data ? 60_000 : 0),
		retry: false,
	});

	const info = infoQuery.data ?? null;
	const title = info?.title || fallbackTitle(path);
	const audience = info?.audience
		? AUDIENCE_LABEL[info.audience]
		: isRoomPath(path)
			? "群聊应用"
			: "";
	const iconUrl = info?.iconUrl && info.iconUrl !== failedIconUrl ? info.iconUrl : "";

	const handleOpen = async () => {
		if (bot?.openApp) {
			setOpening(true);
			try {
				await bot.openApp(path, info?.title ? { title: info.title } : undefined);
			} catch {
				toast.error("暂时打不开这个应用，请稍后重试");
			} finally {
				setOpening(false);
			}
			return;
		}
		window.location.assign(
			`${window.location.origin}/#mofubot-app=${encodeURIComponent(path)}`,
		);
	};

	return (
		<Card className="w-80 max-w-full gap-3 p-3.5">
			<div className="flex items-center gap-3">
				<span
					aria-hidden="true"
					className="grid size-10 shrink-0 place-content-center rounded-xl bg-muted text-foreground"
				>
					{iconUrl ? (
						<img
							src={iconUrl}
							alt=""
							className="size-7 object-contain"
							onError={() => setFailedIconUrl(iconUrl)}
						/>
					) : (
						<FallbackIcon icon={info?.icon} />
					)}
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-1.5">
						<h3 className="truncate text-base/6 font-semibold">{title}</h3>
						{audience && (
							<span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs/4 text-muted-foreground">
								{audience}
							</span>
						)}
					</div>
					{info?.description && (
						<p className="mt-0.5 line-clamp-2 text-xs/5 text-muted-foreground">
							{info.description}
						</p>
					)}
				</div>
			</div>
			<Button
				type="button"
				variant="primary"
				className="h-10 w-full"
				loading={opening}
				onClick={() => void handleOpen()}
			>
				{audience === "群聊应用" ? "进入应用" : "打开应用"}
			</Button>
		</Card>
	);
}
