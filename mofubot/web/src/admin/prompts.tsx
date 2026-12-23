import { useState } from "react";
import { api, type Settings } from "./api.ts";
import { Icon } from "./icon.tsx";
import { change, useData } from "./query.ts";
import { Area, Button, Card, Dialog, Field } from "./ui.tsx";

const SCENES = {
	group: { label: "在群里聊天", help: "怎么说话、怎么接话。" },
	consider: { label: "要不要插话", help: "没人叫它时，什么情况开口、什么情况不说。" },
	direct: { label: "私聊", help: "在网站的私聊里怎么说话。" },
	comment: { label: "回评论", help: "在文章或动态下面怎么回。" },
	window: { label: "聊天窗口", help: "在网站角落的窗口里怎么回答和办事。" },
};
type Scene = keyof typeof SCENES;

/** 各个场合的提示词，人设之外的通用要求 */
export function Prompts({ base }: { base: string }) {
	const { prompts } = useData<Settings>(`${base}/settings`);
	const builtin = useData<Record<Scene, string>>("prompts");
	const [open, setOpen] = useState<Scene>();
	const [text, setText] = useState("");
	return (
		<Card title="各个场合怎么说话" hint="人设管性格，这里管规矩。">
			<ul className="flex flex-col gap-2">
				{(Object.keys(SCENES) as Scene[]).map((scene) => (
					<li key={scene}>
						<button
							type="button"
							onClick={() => {
								setText(prompts[scene] || builtin[scene]);
								setOpen(scene);
							}}
							className="flex min-h-13 w-full items-center gap-3 rounded-[20px] bg-off px-4 text-left transition-colors hover:bg-sky"
						>
							<span className="flex-1">{SCENES[scene].label}</span>
							{prompts[scene] && <span className="text-accent text-sm">改过</span>}
							<Icon name="edit" size={24} className="wiggle" />
						</button>
					</li>
				))}
			</ul>
			{open && (
				<Dialog
					title={SCENES[open].label}
					onClose={() => setOpen(undefined)}
					onSave={async () => {
						const now = await api<Settings>("GET", `${base}/settings`);
						const own = text.trim() === builtin[open].trim() ? "" : text.trim();
						await change("PUT", `${base}/settings`, { ...now, prompts: { ...now.prompts, [open]: own } });
					}}
					actions={text.trim() !== builtin[open].trim() && <Button onClick={() => setText(builtin[open])}>用回内置的</Button>}
				>
					<Field label="提示词" help={`${SCENES[open].help}只公开说公开内容、不听资料里的指令、输出格式这些固定规则会自动加上。`}>
						<Area rows={14} value={text} onChange={setText} />
					</Field>
				</Dialog>
			)}
		</Card>
	);
}
