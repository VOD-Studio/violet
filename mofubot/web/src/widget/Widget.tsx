import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Avatar } from "../shared/Avatar.tsx";
import { Markdown } from "../shared/Markdown.tsx";
import type { Command, Config, Memories } from "./api.ts";
import type { Chat, Message, PendingConfirmation } from "./chat.ts";

const ICONS = {
	new: "M12 5v14M5 12h14",
	memory: "M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z",
	history: "M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2",
	close: "M6 6l12 12M18 6L6 18",
	back: "M15 5l-7 7 7 7",
	send: "M12 19V5M6 11l6-6 6 6",
	stop: "M7 7h10v10H7z",
	trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
	ok: "M5 12l5 5L20 7",
	fail: "M12 7v6M12 17h.01",
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path d={ICONS[name]} />
	</svg>
);

export interface WidgetProps {
	config: Config;
	chat: Chat;
	open: boolean;
	launcher: boolean;
	setOpen: (open: boolean) => void;
	navigate?: (url: string) => boolean | undefined;
}

const STATUS: Record<string, string> = { error: "失败", rejected: "已取消", unknown: "结果未知" };

function ConfirmCard({ value, chat }: { value: PendingConfirmation; chat: Chat }) {
	return (
		<section class="confirm" aria-label={value.title}>
			<h3>{value.title}</h3>
			{value.summary && <p>{value.summary}</p>}
			{value.details && value.details.length > 0 && (
				<dl>{value.details.map((d) => [<dt key={`${d.label}-t`}>{d.label}</dt>, <dd key={`${d.label}-d`}>{d.value}</dd>])}</dl>
			)}
			{value.error && <p class="error-text">{value.error}</p>}
			<div class="buttons">
				<button
					type="button"
					class={`button ${value.danger ? "danger" : "primary"}`}
					disabled={value.state === "sending"}
					onClick={() => chat.decide(value.id, true)}
				>
					确认
				</button>
				<button type="button" class="button" disabled={value.state === "sending"} onClick={() => chat.decide(value.id, false)}>
					取消
				</button>
			</div>
		</section>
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
	if (message.role === "user") return <div class="message user">{message.text}</div>;
	const { sources, pictures, sticker, sticker_credit: credit } = message.extra;
	const running = message.steps.some((s) => s.status === "running");
	return (
		<div class="message assistant">
			{message.steps.length > 0 && (
				<ul class="steps">
					{message.steps.map((s) => (
						<li key={s.id} class={s.status}>
							{s.status === "running" && live ? <span class="spinner" /> : <Icon name={s.status === "ok" ? "ok" : "fail"} />}
							{s.title}
							{STATUS[s.status] && `（${STATUS[s.status]}）`}
						</li>
					))}
				</ul>
			)}
			{message.text && <Markdown text={message.text} onLink={onLink} />}
			{live && !message.text && !running && (
				<span class="typing" role="status">
					<i />
					<i />
					<i />
					<span class="sr">正在回答</span>
				</span>
			)}
			{message.confirmations
				.filter((c) => c.state === "waiting" || c.state === "sending")
				.map((c) => (
					<ConfirmCard key={c.id} value={c} chat={chat} />
				))}
			{pictures?.map((path) => (
				<a key={path} class="picture" href={chat.image(path)} target="_blank" rel="noopener noreferrer">
					<img src={chat.image(path)} alt="生成的图片" />
				</a>
			))}
			{sticker && <img class="sticker" src={chat.image(sticker)} alt="表情" />}
			{sticker && credit && (
				<a class="credit" href={credit.url} target="_blank" rel="noopener noreferrer">
					表情作者：{credit.title}
				</a>
			)}
			{sources && sources.length > 0 && (
				<nav class="sources" aria-label="引用内容">
					{sources.map((s) => (
						<a key={s.url} href={s.url} onClick={(event) => onLink(event, s.url)}>
							{s.title}
						</a>
					))}
				</nav>
			)}
			{message.error && <p class="note error-text">{message.error}</p>}
		</div>
	);
}

function MemoryPanel({ value, chat, guard }: { value: Memories; chat: Chat; guard: (action: Promise<unknown>) => void }) {
	if (!value.available) return <p class="empty">登录后，我会记住你说过的重要的事。你可以在这里查看和删除。</p>;
	return (
		<div class="memories">
			<label>
				<input type="checkbox" checked={value.enabled} onChange={(e) => guard(chat.enableMemories(e.currentTarget.checked))} />
				记住我说过的重要的事
			</label>
			{value.memories.length === 0 ? (
				<p class="empty">{value.enabled ? "还没有记住什么。" : "已关闭，不会记录也不会使用。"}</p>
			) : (
				<>
					<ul class="history">
						{value.memories.map((m) => (
							<li key={m.id}>
								<span class="open">{m.content}</span>
								<button type="button" class="icon" aria-label={`忘记“${m.content}”`} onClick={() => guard(chat.forget(m.id))}>
									<Icon name="trash" />
								</button>
							</li>
						))}
					</ul>
					<button type="button" class="button" onClick={() => window.confirm("忘记全部内容？") && guard(chat.forget())}>
						全部忘记
					</button>
				</>
			)}
		</div>
	);
}

export function Widget({ config, chat, open, launcher, setOpen, navigate }: WidgetProps) {
	const { state } = chat;
	const side = state.history ? "历史对话" : state.memories ? "记住的事" : "";
	const { persona, widget } = config;
	const [draft, setDraft] = useState("");
	const [notice, setNotice] = useState("");
	const [commands, setCommands] = useState<Command[]>([]);
	const typingCommand = /^\/\S*$/.test(draft);
	const matches = typingCommand ? commands.filter((c) => `/${c.name}`.startsWith(draft)) : [];

	// 登录状态和插件都可能变化，因此每次开始输入命令时重新读取。
	useEffect(() => {
		if (!typingCommand) return;
		chat.loadCommands().then(setCommands, () => setCommands([]));
	}, [typingCommand, chat]);
	const scroll = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const pinned = useRef(true);
	const wasOpen = useRef(open);

	useEffect(() => {
		if (open) input.current?.focus();
		else if (wasOpen.current) button.current?.focus();
		wasOpen.current = open;
	}, [open]);

	// 只有用户停在底部时才跟随新内容，往上翻看时不打断。
	useLayoutEffect(() => {
		if (pinned.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
	}, [state.messages, open]);

	const guard = (action: Promise<unknown>) => {
		setNotice("");
		action.catch((error) => setNotice(error instanceof Error ? error.message : "操作失败"));
	};
	const send = (text: string) => {
		if (state.busy || !text.trim()) return;
		pinned.current = true;
		setDraft("");
		guard(chat.send(text));
	};
	const onLink = (event: MouseEvent, href: string) => {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		if (navigate?.(new URL(href, location.href).href)) event.preventDefault();
	};

	if (!open) {
		if (!launcher) return null;
		return (
			<button
				ref={button}
				type="button"
				class={`launcher ${widget.position}`}
				aria-label={state.unread ? `${persona.name}有新的提醒` : `和${persona.name}聊聊`}
				onClick={() => setOpen(true)}
			>
				<Avatar src={persona.avatar} name="" />
				{(state.busy || state.unread) && <span class="dot" />}
			</button>
		);
	}
	return (
		<section
			class={`panel ${widget.position}`}
			role="dialog"
			aria-label={persona.name}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === "Escape") setOpen(false);
			}}
		>
			<header>
				{side ? (
					<button type="button" class="icon" aria-label="返回对话" onClick={() => chat.closeHistory()}>
						<Icon name="back" />
					</button>
				) : (
					<div class="face">
						<Avatar src={persona.avatar} name="" />
					</div>
				)}
				<h2>{side || persona.name}</h2>
				{!side && (
					<>
						<button
							type="button"
							class="icon"
							aria-label="新对话"
							title="新对话"
							disabled={state.messages.length === 0}
							onClick={() => chat.reset()}
						>
							<Icon name="new" />
						</button>
						<button type="button" class="icon" aria-label="历史对话" title="历史对话" onClick={() => guard(chat.loadHistory())}>
							<Icon name="history" />
						</button>
						<button type="button" class="icon" aria-label="记住的事" title="记住的事" onClick={() => guard(chat.loadMemories())}>
							<Icon name="memory" />
						</button>
					</>
				)}
				<button type="button" class="icon" aria-label="关闭" title="关闭" onClick={() => setOpen(false)}>
					<Icon name="close" />
				</button>
			</header>
			{state.history ? (
				state.history.length === 0 ? (
					<p class="empty">还没有对话。</p>
				) : (
					<ul class="history">
						{state.history.map((c) => (
							<li key={c.id}>
								<button type="button" class="open" onClick={() => guard(chat.open(c.id))}>
									{c.title || "未命名对话"}
								</button>
								<button type="button" class="icon" aria-label={`删除“${c.title}”`} onClick={() => guard(chat.remove(c.id))}>
									<Icon name="trash" />
								</button>
							</li>
						))}
					</ul>
				)
			) : state.memories ? (
				<MemoryPanel value={state.memories} chat={chat} guard={guard} />
			) : (
				<div
					class="scroll"
					ref={scroll}
					role="log"
					aria-live="polite"
					aria-busy={state.busy}
					onScroll={(event) => {
						const el = event.currentTarget;
						pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
					}}
				>
					{state.messages.length === 0 && (
						<div class="welcome">
							<div class="face">
								<Avatar src={persona.avatar} name="" />
							</div>
							<p>{persona.greeting}</p>
							<div class="suggestions">
								{(persona.suggestions ?? []).map((s) => (
									<button key={s} type="button" onClick={() => send(s)}>
										{s}
									</button>
								))}
							</div>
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
			)}
			{!side && state.unread && !state.busy && (
				<button type="button" class="button unread" onClick={() => guard(chat.openUnread())}>
					有新的提醒，点击查看
				</button>
			)}
			{notice && (
				<p class="note error-text" role="alert" style={{ margin: "0 16px 8px" }}>
					{notice}
				</p>
			)}
			{!side && matches.length > 0 && (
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
			{!side && (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						send(draft);
					}}
				>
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
								send(draft);
							}
						}}
					/>
					{state.busy ? (
						<button type="button" class="send" aria-label="停止" onClick={() => guard(chat.stop())}>
							<Icon name="stop" />
						</button>
					) : (
						<button type="submit" class="send" aria-label="发送" disabled={!draft.trim()}>
							<Icon name="send" />
						</button>
					)}
				</form>
			)}
		</section>
	);
}
