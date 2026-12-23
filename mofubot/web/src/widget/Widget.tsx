import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Avatar } from "../shared/Avatar.tsx";
import { when } from "../shared/format.ts";
import { Markdown } from "../shared/Markdown.tsx";
import { ADD, BACK, CLOCK, CLOSE, DOC, HEART, MORE, outlined, PICTURE, SEND, TRASH } from "../shared/shapes.ts";
import type { Command, Config, Conversation, Memories } from "./api.ts";
import type { Chat, Message, PendingConfirmation } from "./chat.ts";
import { shrink } from "./picture.ts";

const ICONS = {
	add: outlined(ADD),
	back: outlined(BACK),
	clock: outlined(CLOCK),
	close: outlined(CLOSE),
	doc: outlined(DOC),
	heart: outlined(HEART),
	more: outlined(MORE),
	picture: outlined(PICTURE),
	send: outlined(SEND),
	trash: outlined(TRASH),
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
	<svg class="ico" viewBox="-5 -5 74 74" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
);
const Line = ({ d }: { d: string }) => (
	<svg class="line" viewBox="0 0 24 24" aria-hidden="true">
		<path d={d} />
	</svg>
);
const Dots = () => (
	<span class="dots" aria-hidden="true">
		<i />
		<i />
		<i />
	</span>
);

export interface WidgetProps {
	config: Config;
	chat: Chat;
	open: boolean;
	launcher: boolean;
	setOpen: (open: boolean) => void;
	navigate?: (url: string) => boolean | undefined;
}

type Guard = (action: Promise<unknown>) => void;

const MARKS: Record<string, string> = { error: "M12 6v8M12 18.5v.01", unknown: "M12 6v8M12 18.5v.01", rejected: "M6 12h12" };
const STATUS: Record<string, string> = { error: "失败", rejected: "已取消", unknown: "结果未知" };

function ConfirmCard({ value, chat }: { value: PendingConfirmation; chat: Chat }) {
	const [answer, setAnswer] = useState<boolean>();
	const sending = value.state === "sending";
	const decide = (approve: boolean) => {
		setAnswer(approve);
		void chat.decide(value.id, approve);
	};
	return (
		<section class={`confirm ${value.danger ? "danger" : ""}`} aria-label={value.title}>
			<span class="tape" aria-hidden="true" />
			<h3>{value.title}</h3>
			{value.summary && <p>{value.summary}</p>}
			{value.details && value.details.length > 0 && (
				<dl>{value.details.map((d) => [<dt key={`${d.label}-t`}>{d.label}</dt>, <dd key={`${d.label}-d`}>{d.value}</dd>])}</dl>
			)}
			{value.error && (
				<p class="error-text" role="alert">
					{value.error}
				</p>
			)}
			<div class="buttons">
				<button type="button" class="button main" disabled={sending} onClick={() => decide(true)}>
					{sending && answer ? <span class="spinner" /> : "确认"}
				</button>
				<button type="button" class="button" disabled={sending} onClick={() => decide(false)}>
					{sending && answer === false ? <span class="spinner" /> : "取消"}
				</button>
			</div>
		</section>
	);
}

/** 对话里的图片要带身份读取。刚发出的还是 data URL，浏览器不允许直接打开，只显示 */
function Picture({ path, alt, chat }: { path: string; alt: string; chat: Chat }) {
	const local = path.startsWith("data:");
	const [url, setUrl] = useState("");
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (local) return;
		let made = "";
		let gone = false;
		chat.picture(path).then(
			(blob) => {
				if (gone) return;
				made = URL.createObjectURL(blob);
				setUrl(made);
			},
			() => !gone && setFailed(true),
		);
		return () => {
			gone = true;
			if (made) URL.revokeObjectURL(made);
		};
	}, [path, local, chat]);
	if (local)
		return (
			<span class="picture">
				<img src={path} alt={alt} />
			</span>
		);
	if (!url)
		return (
			<span class="picture waiting" role="status">
				{failed ? "图片打不开" : <span class="spinner" />}
				{!failed && <span class="sr">正在读取图片</span>}
			</span>
		);
	return (
		<a class="picture" href={url} target="_blank" rel="noopener noreferrer">
			<img src={url} alt={alt} />
		</a>
	);
}

function MessageView({
	message,
	live,
	chat,
	onLink,
}: {
	message: Message;
	live: boolean;
	chat: Chat;
	onLink: (e: MouseEvent, href: string) => void;
}) {
	const { sources, pictures, sticker, sticker_credit: credit } = message.extra;
	if (message.role === "user")
		return (
			<div class="mine">
				{pictures && pictures.length > 0 && (
					<div class="shots">
						{pictures.map((path) => (
							<Picture key={path} path={path} alt="我发的图片" chat={chat} />
						))}
					</div>
				)}
				{message.text && <div class="bubble user">{message.text}</div>}
			</div>
		);
	const running = message.steps.some((s) => s.status === "running");
	return (
		<div class="assistant">
			{message.steps.length > 0 && (
				<ul class="steps">
					{message.steps.map((s) => (
						<li key={s.id} class={s.status === "running" && !live ? "stopped" : s.status}>
							<span class="mark" aria-hidden="true">
								<span class="spinner" />
								<Line d={MARKS[s.status] ?? "M5 13l5 5L19 7"} />
							</span>
							<span class="what">
								{s.title}
								{STATUS[s.status] && `（${STATUS[s.status]}）`}
								{live && s.note && `：${s.note}`}
							</span>
						</li>
					))}
				</ul>
			)}
			{message.text && (
				<div class="bubble">
					<Markdown text={message.text} onLink={onLink} />
				</div>
			)}
			{live && !message.text && !running && (
				<div class="bubble typing" role="status">
					<Dots />
					<span class="sr">正在回答</span>
				</div>
			)}
			{message.confirmations
				.filter((c) => c.state === "waiting" || c.state === "sending")
				.map((c) => (
					<ConfirmCard key={c.id} value={c} chat={chat} />
				))}
			{pictures?.map((path) => (
				<Picture key={path} path={path} alt="生成的图片" chat={chat} />
			))}
			{sources && sources.length > 0 && (
				<nav class="sources" aria-label="引用内容">
					{sources.map((s) => (
						<a key={s.url} href={s.url} onClick={(event) => onLink(event, s.url)}>
							<Icon name="doc" />
							<span>{s.title}</span>
						</a>
					))}
				</nav>
			)}
			{sticker && <img class="sticker" src={chat.image(sticker)} alt="表情" />}
			{sticker && credit && (
				<a class="credit" href={credit.url} target="_blank" rel="noopener noreferrer">
					表情作者：{credit.title}
				</a>
			)}
			{message.error && <p class="bubble error-text">{message.error}</p>}
		</div>
	);
}

/** 一页内容。收起时保留原来的内容，滑出去之后再清掉 */
function Pane({ shown, children }: { shown: boolean; children: ComponentChildren }) {
	const kept = useRef<ComponentChildren>(null);
	const [, redraw] = useState(0);
	if (shown) kept.current = children;
	return (
		<div
			class="pane"
			data-shown={shown}
			inert={!shown}
			onTransitionEnd={(event) => {
				if (shown || event.target !== event.currentTarget) return;
				kept.current = null;
				redraw((n) => n + 1);
			}}
		>
			{kept.current}
		</div>
	);
}

function HistoryList({ value, chat, guard }: { value: Conversation[]; chat: Chat; guard: Guard }) {
	if (value.length === 0) return <p class="empty">还没有聊过</p>;
	return (
		<ul class="list">
			{value.map((c) => (
				<li key={c.id}>
					<button type="button" class="open" onClick={() => guard(chat.open(c.id))}>
						<span>{c.title || "未命名对话"}</span>
						<small>{when(c.updated_at)}</small>
					</button>
					<button type="button" class="icon" aria-label={`删除“${c.title}”`} onClick={() => guard(chat.remove(c.id))}>
						<Icon name="trash" />
					</button>
				</li>
			))}
		</ul>
	);
}

function MemoryList({ value, chat, guard }: { value: Memories; chat: Chat; guard: Guard }) {
	const [sure, setSure] = useState(false);
	if (!value.available) return <p class="empty">登录后，我会记住你说过的重要的事。你可以在这里查看和删除。</p>;
	return (
		<>
			<button
				type="button"
				class="switch"
				role="switch"
				aria-checked={value.enabled}
				onClick={() => guard(chat.setMemories({ enabled: !value.enabled }))}
			>
				记住我说过的重要的事
				<i>
					<b />
				</i>
			</button>
			{value.enabled && value.rooms && (
				<>
					<button
						type="button"
						class="switch"
						role="switch"
						aria-checked={value.shared}
						aria-describedby="shared-hint"
						onClick={() => guard(chat.setMemories({ shared: !value.shared }))}
					>
						在聊天室里也记得我
						<i>
							<b />
						</i>
					</button>
					<p class="hint" id="shared-hint">
						打开后，我在聊天室里回你时会想起这里记住的事，群里的人可能看到；在这里也会想起你在聊天室说过的事。
					</p>
				</>
			)}
			<ul class="list">
				{value.memories.map((m) => (
					<li key={m.id}>
						<span class="text">{m.content}</span>
						<button type="button" class="icon" aria-label={`忘记“${m.content}”`} onClick={() => guard(chat.forget(m.id))}>
							<Icon name="trash" />
						</button>
					</li>
				))}
			</ul>
			{value.memories.length === 0 ? (
				<p class="hint">{value.enabled ? "还没有记住什么。" : "关掉了，不会再记，也不会用到以前记住的。"}</p>
			) : sure ? (
				<div class="buttons">
					<button
						type="button"
						class="button main bad"
						onClick={() => {
							setSure(false);
							guard(chat.forget());
						}}
					>
						全部忘记
					</button>
					<button type="button" class="button" onClick={() => setSure(false)}>
						先留着
					</button>
				</div>
			) : (
				<button type="button" class="button" onClick={() => setSure(true)}>
					全部忘记…
				</button>
			)}
		</>
	);
}

export function Widget({ config, chat, open, launcher, setOpen, navigate }: WidgetProps) {
	const { state } = chat;
	const side = state.history ? "聊过的" : state.memories ? "记住的事" : "";
	const { persona, widget } = config;
	const last = state.messages.at(-1);
	const asking = last?.confirmations.some((c) => c.state === "waiting");
	const doing = !state.busy ? config.site : asking ? "等你确认" : last?.text ? "正在说" : "在想怎么说";
	const [draft, setDraft] = useState("");
	const [chosen, setImages] = useState<string[]>([]);
	const limit = state.signedIn ? config.pictures : 0;
	const images = chosen.slice(0, limit);
	const [notice, setNotice] = useState("");
	const [menu, setMenu] = useState(false);
	const [commands, setCommands] = useState<Command[]>([]);
	const typingCommand = /^\/\S*$/.test(draft);
	const matches = typingCommand ? commands.filter((c) => `/${c.name}`.startsWith(draft)) : [];

	// 登录状态和插件都可能变化，因此每次开始输入命令时重新读取。
	useEffect(() => {
		if (!typingCommand) return;
		chat.loadCommands().then(setCommands, () => setCommands([]));
	}, [typingCommand, chat]);
	const panel = useRef<HTMLElement>(null);
	const scroll = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const files = useRef<HTMLInputElement>(null);
	const attach = useRef<HTMLButtonElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const more = useRef<HTMLButtonElement>(null);
	const pinned = useRef(true);
	const wasOpen = useRef(false);

	useEffect(() => {
		// 触屏上聚焦输入框会弹出键盘，挡住半个窗口
		if (open && !wasOpen.current) (matchMedia("(pointer: coarse)").matches ? panel : input).current?.focus();
		else if (!open && wasOpen.current) button.current?.focus();
		wasOpen.current = open;
	}, [open]);

	// 只有用户停在底部时才跟随新内容，往上翻看时不打断。
	const follow = () => {
		if (pinned.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
	};
	useLayoutEffect(follow, [state.messages, open]);

	const guard: Guard = (action) => {
		setNotice("");
		action.catch((error) => setNotice(error instanceof Error ? error.message : "操作失败"));
	};
	const send = (text: string, pictures: string[] = []) => {
		if (state.busy || (!text.trim() && pictures.length === 0)) return;
		pinned.current = true;
		setDraft("");
		if (pictures.length > 0) setImages([]);
		guard(chat.send(text, pictures));
	};
	const addImages = (list: File[]) => {
		const room = limit - images.length;
		guard(
			Promise.all(list.slice(0, room).map(shrink)).then((added) => {
				setImages((old) => [...new Set([...old, ...added])].slice(0, limit));
				if (list.length > room) throw new Error(`一次最多发 ${limit} 张图片`);
			}),
		);
	};
	/** 粘贴和拖入的内容里有图片时接下来，其余交给浏览器 */
	const take = (event: Event, data: DataTransfer | null) => {
		const list = [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
		if (limit === 0 || side || list.length === 0) return;
		event.preventDefault();
		addImages(list);
	};
	const pick = (action: () => void) => () => {
		setMenu(false);
		more.current?.focus();
		action();
	};
	const close = () => {
		setMenu(false);
		setOpen(false);
	};
	const onLink = (event: MouseEvent, href: string) => {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (navigate?.(new URL(href, location.href).href)) event.preventDefault();
	};

	return (
		<>
			{launcher && (
				<button
					ref={button}
					type="button"
					class={`launcher ${widget.position}`}
					data-shown={!open}
					inert={open}
					aria-label={state.unread ? `${persona.name}有新的提醒` : `和${persona.name}聊聊`}
					onClick={() => setOpen(true)}
				>
					<Avatar src={persona.avatar} name="" />
					{state.busy ? (
						<span class="speaking">
							<Dots />
						</span>
					) : (
						state.unread && (
							<span class="unread">
								<Icon name="heart" />
							</span>
						)
					)}
				</button>
			)}
			<section
				ref={panel}
				tabIndex={-1}
				class={`panel ${widget.position}`}
				role="dialog"
				aria-label={persona.name}
				data-shown={open}
				inert={!open}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key !== "Escape") return;
					if (menu) pick(() => undefined)();
					else close();
				}}
				onDragOver={(event) => {
					if (limit > 0 && event.dataTransfer?.types.includes("Files")) event.preventDefault();
				}}
				onDrop={(event) => take(event, event.dataTransfer)}
				onPointerDown={(event) => {
					if (menu && !(event.target as Element).closest(".menu, .more")) setMenu(false);
				}}
			>
				<div class="face" data-busy={state.busy && !asking} data-hidden={Boolean(side)}>
					<Avatar src={persona.avatar} name="" />
				</div>
				<header class={side ? "side" : ""}>
					{side && (
						<button type="button" class="icon" aria-label="返回对话" onClick={() => chat.closeHistory()}>
							<Icon name="back" />
						</button>
					)}
					<div class="title">
						<h2>{side || persona.name}</h2>
						<p>{state.history ? "点开可以接着聊" : side ? "只有你能看到" : doing}</p>
					</div>
					{!side && (
						<button
							ref={more}
							type="button"
							class="icon more"
							aria-label="更多"
							aria-expanded={menu}
							onClick={() => setMenu(!menu)}
						>
							<Icon name="more" />
						</button>
					)}
					<button type="button" class="icon" aria-label="关闭" onClick={close}>
						<Icon name="close" />
					</button>
				</header>
				<div class="menu" data-shown={menu} inert={!menu}>
					<button type="button" disabled={state.messages.length === 0} onClick={pick(() => chat.reset())}>
						<Icon name="add" />
						新对话
					</button>
					<button type="button" onClick={pick(() => guard(chat.loadHistory()))}>
						<Icon name="clock" />
						聊过的
					</button>
					<button type="button" onClick={pick(() => guard(chat.loadMemories()))}>
						<Icon name="heart" />
						记住的事
					</button>
				</div>
				<div class="body">
					<div class="pane first" data-shown={!side} inert={Boolean(side)}>
						<div
							class="scroll"
							ref={scroll}
							role="log"
							aria-live="polite"
							aria-busy={state.busy}
							onLoadCapture={follow}
							onScroll={(event) => {
								const el = event.currentTarget;
								pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
							}}
						>
							{persona.greeting && <p class="bubble">{persona.greeting}</p>}
							{state.messages.length === 0 && (persona.suggestions ?? []).length > 0 && (
								<div class="suggestions">
									{(persona.suggestions ?? []).map((s, i) => (
										<button key={s} type="button" style={{ animationDelay: `${120 + i * 70}ms` }} onClick={() => send(s)}>
											{s}
										</button>
									))}
								</div>
							)}
							{state.messages.map((m, i) => (
								<MessageView
									key={m.key}
									message={m}
									live={state.busy && i === state.messages.length - 1}
									chat={chat}
									onLink={onLink}
								/>
							))}
						</div>
						{state.unread && !state.busy && (
							<button type="button" class="notice" onClick={() => guard(chat.openUnread())}>
								<Icon name="heart" />
								有新的提醒，点开看看
							</button>
						)}
						{matches.length > 0 && (
							<ul class="commands" aria-label="可用的命令">
								{matches.map((c) => (
									<li key={c.name}>
										<button
											type="button"
											onClick={() => {
												setDraft(`/${c.name} `);
												input.current?.focus();
											}}
										>
											<b>/{c.name}</b> {c.description}
										</button>
									</li>
								))}
							</ul>
						)}
						{notice && !side && (
							<p class="notice error-text" role="alert">
								{notice}
							</p>
						)}
						<form
							onSubmit={(event) => {
								event.preventDefault();
								send(draft, images);
							}}
						>
							{images.length > 0 && (
								<ul class="attached" aria-label="要发的图片">
									{images.map((src, i) => (
										<li key={src}>
											<button
												type="button"
												aria-label={`去掉第 ${i + 1} 张图片`}
												onClick={() => {
													setImages(images.filter((_, n) => n !== i));
													attach.current?.focus();
												}}
											>
												<img src={src} alt="" />
												<Icon name="close" />
											</button>
										</li>
									))}
								</ul>
							)}
							<textarea
								ref={input}
								rows={1}
								value={draft}
								maxLength={config.max_length}
								placeholder="说点什么"
								aria-label="消息"
								onInput={(event) => setDraft(event.currentTarget.value)}
								onKeyDown={(event) => {
									// 输入法选词时的回车不发送。
									if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
										event.preventDefault();
										send(draft, images);
									}
								}}
								onPaste={(event) => take(event, event.clipboardData)}
							/>
							{limit > 0 && (
								<>
									<input
										ref={files}
										type="file"
										accept="image/*"
										multiple
										hidden
										onChange={(event) => {
											addImages([...(event.currentTarget.files ?? [])]);
											// 清空后再选同一张也会触发
											event.currentTarget.value = "";
										}}
									/>
									<button
										ref={attach}
										type="button"
										class="icon"
										aria-label="发图片"
										aria-disabled={images.length >= limit}
										onClick={() => images.length < limit && files.current?.click()}
									>
										<Icon name="picture" />
									</button>
								</>
							)}
							{state.busy ? (
								<button type="button" class="button main send" aria-label="停止" onClick={() => guard(chat.stop())}>
									<span class="stop" />
								</button>
							) : (
								<button type="submit" class="button main send" aria-label="发送" disabled={!draft.trim() && images.length === 0}>
									<Icon name="send" />
								</button>
							)}
						</form>
					</div>
					<Pane shown={Boolean(side)}>
						<div class="sheet">
							{notice && (
								<p class="notice error-text" role="alert">
									{notice}
								</p>
							)}
							{state.history && <HistoryList value={state.history} chat={chat} guard={guard} />}
							{state.memories && !state.history && <MemoryList value={state.memories} chat={chat} guard={guard} />}
						</div>
					</Pane>
				</div>
			</section>
		</>
	);
}
