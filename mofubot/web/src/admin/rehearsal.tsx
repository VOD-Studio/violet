import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { api, type Persona, type Rehearsal, type Site, siteName } from "./api.ts";
import { Face } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { Scroll } from "./scroll.tsx";
import { Button, Choice, Empty, report } from "./ui.tsx";

type Entry = { self: false; text: string } | ({ self: true } & Rehearsal);

/** 试着聊几句。内容不保存，也不会发到网站上。target 决定和谁聊：一个人设，或者一个聊天室 */
export function useRehearsal(target: { site: string } & ({ persona: Persona } | { room: string })) {
	const [entries, setEntries] = useState<Entry[]>([]);
	const [busy, setBusy] = useState(false);
	/** 没有得到回复时返回 false，这句话不留在记录里 */
	const send = async (text: string) => {
		const next: Entry[] = [...entries, { self: false, text }];
		setEntries(next);
		setBusy(true);
		try {
			const messages = next
				.filter((v) => !(v.self && v.silent))
				.map((v) => ({
					self: v.self,
					text: v.self ? [...v.texts, v.voice_text].filter(Boolean).join("\n") || "（发了一张图）" : v.text,
				}))
				.slice(-40);
			const reply = await api<Rehearsal>("POST", "rehearsals", { ...target, messages });
			setEntries([...next, { self: true, ...reply }]);
			return true;
		} catch (error) {
			setEntries(entries);
			report(error);
			return false;
		} finally {
			setBusy(false);
		}
	};
	return { entries, busy, send, clear: () => setEntries([]) };
}

/** 它说的话。mine 时靠右，用在聊天室里 */
export function Said({ texts, sticker, pictures, voice, voice_text, mine, why }: Partial<Rehearsal> & { mine?: boolean }) {
	return (
		<div className={cn("pop flex min-w-0 flex-col gap-1.5", mine ? "items-end pl-12" : "items-start")}>
			{texts?.map((text, i) => (
				<p key={i} className={cn("bubble", mine && "mine")}>
					{text}
				</p>
			))}
			{voice && (
				<div>
					{/* biome-ignore lint/a11y/useMediaCaption: 说的内容写在下面 */}
					<audio controls src={voice} className="h-10 max-w-full" aria-label="语音" />
					<p className="text-mut text-sm">{voice_text}</p>
				</div>
			)}
			{pictures?.map((src) => (
				<img key={src} src={src} alt="它画的图" className="max-h-56 rounded-3xl" />
			))}
			{sticker && (
				// 自己的表情是服务内的路径，插件给的是完整地址
				<img src={sticker.startsWith("/") ? `..${sticker}` : sticker} alt="表情" className="size-28 object-contain" />
			)}
			{why && <p className="text-right text-mut text-sm">{why}</p>}
		</div>
	);
}

export const Typing = ({ children }: { children: ReactNode }) => (
	<p role="status" className="pop flex items-center gap-2 text-mut text-sm">
		<span aria-hidden="true" className="typing">
			<i />
			<i />
			<i />
		</span>
		{children}
	</p>
);

/** 可以滚动的对话。newest 变化时滚到最下面，正在往上翻看时不打扰 */
export function Feed({ label, newest, children }: { label: string; newest: unknown; children: ReactNode }) {
	const box = useRef<HTMLDivElement>(null);
	const following = useRef(true);
	useLayoutEffect(() => {
		if (box.current && following.current) box.current.scrollTop = box.current.scrollHeight;
	}, [newest]);
	return (
		<Scroll
			viewport={box}
			role="log"
			aria-label={label}
			// 里面没有可以聚焦的内容，自己不能聚焦时 Safari 里用键盘滚不动
			tabIndex={0}
			onScroll={(el) => {
				following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
			}}
			className="grow basis-0"
			inner="flex flex-col gap-3.5 px-2.5 py-3"
		>
			{children}
		</Scroll>
	);
}

/** 对话底部的输入框 */
export function Say({
	placeholder,
	busy,
	onSend,
}: {
	placeholder: string;
	busy: boolean;
	onSend: (text: string) => Promise<boolean>;
}) {
	const [text, setText] = useState("");
	const send = async () => {
		const said = text.trim();
		if (!said || busy) return;
		setText("");
		// 没有发成功时放回输入框，方便重发
		if (!(await onSend(said))) setText(said);
	};
	return (
		<form
			className="field flex shrink-0 items-center gap-1.5 py-2 pr-2 pl-5"
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void send();
			}}
		>
			<input
				aria-label={placeholder}
				placeholder={placeholder}
				autoComplete="off"
				value={text}
				onChange={(e) => setText(e.currentTarget.value)}
				className="h-11 min-w-0 flex-1 bg-transparent text-base"
			/>
			<Button type="submit" kind="primary" icon="send" label="发送" state={busy ? "busy" : ""} />
		</form>
	);
}

/** 和一个人设试聊，回复里能用到所选网站的内容 */
export function PersonaTalk({ sites, persona }: { sites: Site[]; persona: Persona }) {
	const [chosen, setChosen] = useState("");
	const site = sites.find((s) => s.id === chosen) ?? sites.find((s) => s.online) ?? sites[0];
	const { entries, busy, send } = useRehearsal({ site: site?.id ?? "", persona });
	const face = <Face src={persona.avatar} name={persona.name} className="size-9 border-2" />;
	return (
		<section
			aria-label="试聊"
			className="sheet-dots flex min-h-110 min-w-0 flex-col gap-2 rounded-[34px] p-3 max-lg:h-[60dvh] lg:max-xl:h-[calc(100dvh-10rem)] xl:grow xl:basis-0"
		>
			<div className="flex min-h-12 items-center justify-between gap-3 pl-2.5">
				<h2 className="min-w-0 truncate font-cute text-xl">和{persona.name || "它"}试聊</h2>
				{sites.length > 1 && (
					<div className="w-36 shrink-0">
						<Choice
							label="用哪个网站的内容"
							value={site?.id ?? ""}
							onChange={setChosen}
							options={sites.map((s) => ({ value: s.id, label: siteName(s) }))}
						/>
					</div>
				)}
			</div>
			{!site ? (
				<Empty>先接入一个网站，才能试聊。</Empty>
			) : (
				<>
					<Feed label="试聊内容" newest={entries.length + Number(busy)}>
						{persona.greeting && (
							<div className="flex items-end gap-2">
								{face}
								<Said texts={[persona.greeting]} />
							</div>
						)}
						{entries.map((v, i) =>
							v.self ? (
								<div key={i} className="flex items-end gap-2">
									{face}
									<Said {...v} />
								</div>
							) : (
								<p key={i} className="bubble mine pop ml-auto shrink-0">
									{v.text}
								</p>
							),
						)}
						{busy && <Typing>正在输入</Typing>}
					</Feed>
					<Say placeholder="说点什么" busy={busy} onSend={send} />
				</>
			)}
		</section>
	);
}
