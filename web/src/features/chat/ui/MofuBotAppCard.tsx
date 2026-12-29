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

function fallbackTitle(path: string): string {
	const segments = path.split("?", 1)[0]?.split("/").filter(Boolean) ?? [];
	const ui = segments[1]?.split("~", 1)[0];
	return ui || segments[0] || "互动应用";
}

function FallbackIcon({ icon }: { icon?: string }) {
	if (icon === "game") return <Gamepad2 aria-hidden="true" className="size-5" />;
	if (icon === "toolbox") return <Wrench aria-hidden="true" className="size-5" />;
	return <AppWindow aria-hidden="true" className="size-5" />;
}

/** 站内聊天中展示 MofuBot 插件应用的原生卡片，点击后呼出 MofuBot 统一顶层运行层。 */
export function MofuBotAppCard({ path, href }: { path: string; href: string }) {
	const [bot, setBot] = useState(() =>
		typeof window !== "undefined" ? (window.MofuBot ?? null) : null,
	);
	const [opening, setOpening] = useState(false);
	const [failedIconUrl, setFailedIconUrl] = useState<string | null>(null);

	useEffect(() => {
		if (bot) return;
		const onReady = () => {
			if (window.MofuBot) setBot(window.MofuBot);
		};
		onReady();
		window.addEventListener("mofubot:ready", onReady);
		return () => window.removeEventListener("mofubot:ready", onReady);
	}, [bot]);

	const infoQuery = useQuery({
		queryKey: ["mofubot", "app-info", path],
		queryFn: () => bot?.appInfo?.(path) ?? Promise.resolve(null),
		enabled: Boolean(bot?.appInfo),
		staleTime: 60_000,
		retry: false,
	});

	const info = infoQuery.data ?? null;
	const title = info?.title || fallbackTitle(path);
	const audience = info?.audience
		? AUDIENCE_LABEL[info.audience]
		: path.includes("~")
			? "群聊应用"
			: "";
	const iconUrl = info?.iconUrl && info.iconUrl !== failedIconUrl ? info.iconUrl : "";

	const handleOpen = async () => {
		if (bot?.openApp) {
			setOpening(true);
			try {
				await bot.openApp(path, { title });
			} catch {
				toast.error("暂时打不开这个应用，请稍后重试");
			} finally {
				setOpening(false);
			}
			return;
		}
		window.location.assign(href);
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
