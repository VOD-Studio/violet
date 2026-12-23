import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ModelConfig, Site } from "./api.ts";
import { Icon, type IconName } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { useData } from "./query.ts";
import { Button, Card, Mini, TONES } from "./ui.tsx";

const KEY = "mofubot:start";

/** 第一次使用时要做的三件事。前两件完成后，最后一件由管理员自己关掉；已经在用的部署不显示 */
export function Start({ sites }: { sites: Site[] }) {
	const { routes } = useData<ModelConfig>("models");
	const navigate = useNavigate();
	const model = (routes.chat ?? []).length > 0;
	const site = sites.some((s) => s.online);
	const [open, setOpen] = useState(() => localStorage.getItem(KEY) === "open");
	const ready = model && site;
	useEffect(() => {
		if (ready || sites.some((s) => s.documents > 0)) return;
		localStorage.setItem(KEY, "open");
		setOpen(true);
	}, [ready, sites]);
	if (!open) return null;
	const steps: { title: string; text: string; icon: IconName; done: boolean; action?: string; go?: () => unknown }[] = [
		{
			title: "接上模型",
			text: "粘贴一把密钥，它会自己挑好聊天、看图和检索用的模型。",
			icon: "model",
			done: model,
			action: "去添加",
			go: () => navigate({ to: "/models" }),
		},
		{
			title: "接上网站",
			text: sites.length > 0 ? "密钥生成好了，填进网站的配置里，等它连过来。" : "在“添加网站”里生成密钥，填进网站的配置里。",
			icon: "site",
			done: site,
		},
		{
			title: "挑个人设，聊一句",
			text: "每张人设都能试聊，喜欢的在“网站 → 设置”里选用。",
			icon: "persona",
			done: false,
			action: "去挑一个",
			go: () => navigate({ to: "/personas" }),
		},
	];
	const now = steps.findIndex((s) => !s.done);
	return (
		<Card
			title="三步就能聊起来"
			actions={
				ready && (
					<Mini
						icon="close"
						label="知道了"
						className="hover:bg-sky"
						onClick={() => {
							localStorage.removeItem(KEY);
							setOpen(false);
						}}
					/>
				)
			}
		>
			<ol className="grid gap-3 md:grid-cols-3">
				{steps.map(({ title, text, icon, done, action, go }, i) => (
					<li
						key={title}
						aria-current={i === now ? "step" : undefined}
						className={cn("flex min-h-52 flex-col gap-2 rounded-[28px] p-5", TONES[done ? "mint" : i === now ? "lemon" : "off"])}
					>
						<div className="flex items-center justify-between">
							<Icon name={icon} size={52} className="-rotate-4" />
							<span className="font-cute text-3xl opacity-60">{done ? <Icon name="check" size={34} /> : i + 1}</span>
						</div>
						<h3 className="font-cute text-xl">{title}</h3>
						<p className="text-sm">{text}</p>
						<div className="mt-auto flex min-h-11 items-center">
							{done ? (
								<span className="font-cute">好了</span>
							) : (
								action && (
									<Button kind={i === now ? "primary" : ""} onClick={go}>
										{action}
									</Button>
								)
							)}
						</div>
					</li>
				))}
			</ol>
		</Card>
	);
}
