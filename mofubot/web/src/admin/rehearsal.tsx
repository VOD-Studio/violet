import { useQuery } from "@tanstack/react-query";
import { SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Persona, type Rehearsal, type Site } from "./api.ts";
import { cn } from "./lib/utils.ts";
import { read } from "./query.ts";
import { Button, Choice, Dialog, Empty, Face, Loading, report, Text } from "./ui.tsx";

type Entry = { self: false; text: string } | ({ self: true } & Rehearsal);

/** 与一个人设试着聊几句，内容不保存，也不会发到网站上 */
export function RehearsalDialog({ persona, onClose }: { persona: Persona; onClose: () => void }) {
	const { data } = useQuery(read<{ sites: Site[] }>("sites"));
	const [chosen, setChosen] = useState("");
	const [entries, setEntries] = useState<Entry[]>([]);
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const end = useRef<HTMLDivElement>(null);
	useEffect(() => {
		void end.current?.scrollIntoView({ block: "end" });
	}, [entries, busy]);
	const site = data?.sites.find((s) => s.id === chosen) ?? data?.sites.find((s) => s.online) ?? data?.sites[0];

	const send = async () => {
		if (!site || busy || !text.trim()) return;
		const next: Entry[] = [...entries, { self: false, text: text.trim() }];
		setEntries(next);
		setText("");
		setBusy(true);
		try {
			const messages = next
				.map((v) => ({
					self: v.self,
					text: v.self ? [...v.texts, v.voice_text].filter(Boolean).join("\n") || "（发了一张图）" : v.text,
				}))
				.slice(-40);
			const reply = await api<Rehearsal>("POST", "rehearsals", { site: site.id, persona, messages });
			setEntries([...next, { self: true, ...reply }]);
		} catch (error) {
			// 没有得到回复时把这句话放回输入框，方便重发。
			setEntries(entries);
			setText(text);
			report(error);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog title={`和${persona.name || "它"}试聊`} onClose={onClose}>
			{!data ? (
				<Loading />
			) : !site ? (
				<Empty>先接入一个网站，才能试聊。</Empty>
			) : (
				<>
					{data.sites.length > 1 && (
						<Choice
							label="网站"
							value={site.id}
							onChange={setChosen}
							options={data.sites.map((s) => ({ value: s.id, label: s.hello.name || s.name }))}
						/>
					)}
					<div role="log" aria-label="试聊内容" className="flex min-h-64 flex-col justify-end gap-3">
						{persona.greeting && <Bubble persona={persona} texts={[persona.greeting]} />}
						{entries.map((v, i) =>
							v.self ? (
								<Bubble key={i} persona={persona} texts={v.texts}>
									{v.voice && (
										<div>
											{/* biome-ignore lint/a11y/useMediaCaption: 说的内容写在下面 */}
											<audio controls src={v.voice} className="h-10 max-w-full" aria-label="语音" />
											<p className="text-muted-foreground text-sm">{v.voice_text}</p>
										</div>
									)}
									{v.pictures?.map((src) => (
										<img key={src} src={src} alt="它画的图" className="max-h-56 rounded-2xl" />
									))}
									{v.sticker && (
										// 自己的表情是服务内的路径，插件给的是完整地址
										<img
											src={v.sticker.startsWith("/") ? `..${v.sticker}` : v.sticker}
											alt="表情"
											className="size-28 rounded-2xl object-contain"
										/>
									)}
								</Bubble>
							) : (
								<p
									key={i}
									className="wrap-anywhere max-w-[80%] self-end whitespace-pre-wrap rounded-3xl rounded-br-lg bg-primary px-4 py-2 text-primary-foreground"
								>
									{v.text}
								</p>
							),
						)}
						{busy && (
							<p role="status" className="text-muted-foreground text-sm">
								正在输入…
							</p>
						)}
						<div ref={end} />
					</div>
					<div className="sticky bottom-0 flex items-center gap-2 bg-popover pt-2">
						<Text
							aria-label="说点什么"
							placeholder="说点什么"
							value={text}
							onChange={setText}
							onKeyDown={(e) => {
								if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
								e.preventDefault(); // 不提交外层表单
								void send();
							}}
						/>
						<Button kind="primary" icon={SendHorizontal} label="发送" disabled={busy || !text.trim()} onClick={send} />
					</div>
				</>
			)}
		</Dialog>
	);
}

function Bubble({ persona, texts, children }: { persona: Persona; texts: string[]; children?: React.ReactNode }) {
	return (
		<div className="flex max-w-[88%] items-end gap-2">
			<Face src={persona.avatar} name={persona.name} className="size-9 shrink-0" />
			<div className="flex min-w-0 flex-col items-start gap-1.5">
				{texts.map((text, i) => (
					<p
						key={i}
						className={cn("wrap-anywhere whitespace-pre-wrap rounded-3xl bg-secondary px-4 py-2", i === 0 && "rounded-bl-lg")}
					>
						{text}
					</p>
				))}
				{children}
			</div>
		</div>
	);
}
