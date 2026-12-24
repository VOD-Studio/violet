import { useEffect, useRef, useState } from "react";
import { encode } from "uqr";
import { when } from "../shared/format.ts";
import { api, type Platform, type PlatformAccount, type PlatformKind, type Platforms, type Scan } from "./api.ts";
import { served } from "./i18n.ts";
import { Icon, type IconName } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Column, Columns } from "./scroll.tsx";
import {
	Button,
	Card,
	Check,
	Copyable,
	Dialog,
	Empty,
	Field,
	Hint,
	Mini,
	Problem,
	report,
	Seg,
	Strip,
	Tag,
	Text,
} from "./ui.tsx";

const ICONS: Record<string, IconName> = { telegram: "plane", qq: "penguin", weixin: "bubbles", api: "program" };
const iconOf = (kind: string) => ICONS[kind] ?? "chat";

const STATES = {
	off: { tone: "off", label: "已停用" },
	connecting: { tone: "lemon", label: "连接中" },
	online: { tone: "mint", label: "已连接" },
	error: { tone: "pink", label: "没连上" },
} as const;

/** 正在进行的操作：填写账号、扫码，或显示刚生成的密钥 */
type Doing =
	| { type: "edit"; kind: PlatformKind; value: PlatformAccount; existing?: Platform }
	| { type: "scan"; kind: PlatformKind; platform?: Platform }
	| { type: "key"; name: string; key: string };

const blank = (kind: PlatformKind): PlatformAccount => ({
	id: "",
	kind: kind.id,
	name: kind.label,
	enabled: true,
	direct: "all",
	groups: true,
	config: Object.fromEntries(kind.fields.map((f) => [f.id, ""])),
});

export function PlatformsTab({ base }: { base: string }) {
	const { kinds, platforms } = useData<Platforms>(`${base}/platforms`, ({ platforms }) =>
		platforms.some((p) => p.status.state === "connecting") ? 2000 : 10_000,
	);
	const [doing, setDoing] = useState<Doing | null>(null);
	const close = () => setDoing(null);
	const add = (kind: PlatformKind) => setDoing(kind.scan ? { type: "scan", kind } : { type: "edit", kind, value: blank(kind) });
	return (
		<>
			<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
				<Column>
					{platforms.length === 0 ? (
						<Empty title="还只在网站上">选一个平台，它会用同一个人设在那里聊天。</Empty>
					) : (
						<ul aria-label="平台账号" className="flex flex-col gap-3">
							{platforms.map((p) => {
								const kind = kinds.find((k) => k.id === p.kind);
								const { tone, label } = STATES[p.status.state];
								if (!kind) return null;
								return (
									<Strip
										key={p.id}
										tone={tone}
										media={<Icon name={iconOf(p.kind)} size={50} className="-rotate-5" />}
										title={p.name}
										hint={[kind.label !== p.name && kind.label, p.status.name !== kind.label && p.status.name, whoCan(p, kind)]
											.filter(Boolean)
											.join(" · ")}
										actions={
											<>
												<Tag tone={tone === "off" ? "paper" : tone}>
													{p.status.state === "connecting" && kind.key ? "等程序来取" : label}
												</Tag>
												<Mini
													icon="edit"
													label={`设置 ${p.name}`}
													onClick={() => setDoing({ type: "edit", kind, value: p, existing: p })}
												/>
											</>
										}
									>
										{p.status.state === "error" && <Problem>{p.status.error}</Problem>}
									</Strip>
								);
							})}
						</ul>
					)}
				</Column>
				<Column>
					<Card dotted tape title="接到别的平台" hint="同一个平台可以接多个账号。">
						<ul className="flex flex-col gap-2">
							{kinds.map((k) => (
								<li key={k.id}>
									<button
										type="button"
										onClick={() => add(k)}
										className="group flex w-full items-center gap-3.5 rounded-3xl bg-paper px-3.5 py-2.5 text-left transition-colors hover:bg-lilac"
									>
										<Icon
											name={iconOf(k.id)}
											size={46}
											className="-rotate-5 transition-transform duration-300 ease-spring group-hover:rotate-5"
										/>
										<span className="min-w-0 flex-1">
											<span className="block font-cute text-lg/6.5">{k.label}</span>
											<span className="block text-mut text-sm">{k.help}</span>
										</span>
									</button>
								</li>
							))}
						</ul>
					</Card>
				</Column>
			</Columns>
			{doing?.type === "edit" && (
				<EditDialog
					key={doing.existing?.id}
					{...doing}
					base={base}
					onClose={close}
					onKey={(name, key) => setDoing({ type: "key", name, key })}
					onScan={() => setDoing({ type: "scan", kind: doing.kind, platform: doing.existing })}
				/>
			)}
			{doing?.type === "scan" && <ScanDialog base={base} platform={doing.platform} onClose={close} />}
			{doing?.type === "key" && (
				<Dialog title={doing.name} onClose={close}>
					<Hint>密钥只显示这一次。程序带着它向 /v1/platform/chat 转交消息，从 /v1/platform/events 领取要说的话。</Hint>
					<Copyable text={doing.key} label="复制密钥" />
				</Dialog>
			)}
		</>
	);
}

function whoCan(p: Platform, kind: PlatformKind) {
	const direct = { all: "谁都能私聊", linked: "绑定后能私聊", none: "不回私聊" }[p.direct];
	return kind.abilities.groups && !p.groups ? `${direct}，不进群` : direct;
}

function EditDialog({
	base,
	kind,
	value,
	existing,
	onClose,
	onKey,
	onScan,
}: {
	base: string;
	kind: PlatformKind;
	value: PlatformAccount;
	existing?: Platform;
	onClose: () => void;
	onKey: (name: string, key: string) => void;
	onScan: () => void;
}) {
	const [form, setForm] = useState(value);
	const patch = (v: Partial<PlatformAccount>) => setForm({ ...form, ...v });
	// 关闭对话框之后再显示密钥，否则会被关闭动作一起收掉
	const made = useRef("");
	const path = `${base}/platforms`;
	return (
		<Dialog
			title={existing ? existing.name : kind.key ? "新的对外接口" : `接到 ${kind.label}`}
			saveLabel={existing ? "保存" : kind.key ? "生成密钥" : "连接"}
			onClose={() => (made.current ? onKey(form.name, made.current) : onClose())}
			onSave={async () => {
				const { id, enabled, name, direct, groups, config } = form;
				const body = { id, kind: kind.id, name, enabled, direct, groups, config };
				made.current = (await change<{ key: string }>("PUT", path, body)).key;
			}}
			actions={
				existing && (
					<Button
						kind="danger"
						icon="trash"
						label="删除"
						confirm={`删除“${existing.name}”？它在那里的聊天记录和记忆会一起删除。`}
						onClick={async () => {
							await change("DELETE", `${path}/${existing.id}`);
							onClose();
						}}
					/>
				)
			}
		>
			{existing ? (
				<Check label="启用" value={form.enabled} onChange={(enabled) => patch({ enabled })} />
			) : (
				kind.steps.length > 0 && (
					<ol className="flex flex-col gap-2 rounded-3xl bg-lilac px-4 py-3.5">
						{kind.steps.map((step, i) => (
							<li key={step} className="flex gap-2.5">
								<span className="font-cute text-lg/6 text-plum">{i + 1}</span>
								<span className="wrap-anywhere min-w-0">{step}</span>
							</li>
						))}
					</ol>
				)
			)}
			{existing?.status.hint && existing.enabled && <Hint>{served(existing.status.hint)}</Hint>}
			{kind.fields.map((f) => (
				<Field key={f.id} label={f.optional ? `${f.label}（可以不填）` : f.label} help={f.help}>
					<Text
						type={f.secret ? "password" : "text"}
						required={!f.optional}
						value={form.config[f.id] ?? ""}
						onChange={(v) => patch({ config: { ...form.config, [f.id]: v } })}
					/>
				</Field>
			))}
			<Field label="名称" help={kind.key ? "说明消息从哪里来，它聊天时会知道。" : "只有你看得到，用来区分多个账号。"}>
				<Text required value={form.name} onChange={(name) => patch({ name })} />
			</Field>
			<div className="flex flex-col gap-1.5">
				<span className="font-cute text-lg/6.5">谁可以私聊</span>
				<Seg
					label="谁可以私聊"
					value={form.direct}
					onChange={(direct) => patch({ direct })}
					items={[
						["all", "所有人"],
						["linked", "绑定过的人"],
						["none", "不回私聊"],
					]}
				/>
				<Hint>在网站上私聊它，发送 /bind 拿到验证码，再到这里私聊发给它，就绑好了。</Hint>
			</div>
			{kind.abilities.groups && <Check label="在群里说话" value={form.groups} onChange={(groups) => patch({ groups })} />}
			{existing && kind.scan && <Button onClick={onScan}>重新扫码</Button>}
			{existing && kind.key && (
				<Button
					icon="key"
					confirm="换一把密钥？旧的马上不能用。"
					onClick={async () => {
						const { key } = await change<{ key: string }>("POST", `${path}/${existing.id}/key`);
						onKey(existing.name, key);
					}}
				>
					换一把密钥
				</Button>
			)}
			{existing && existing.links.length > 0 && <Links path={`${path}/${existing.id}/links`} links={existing.links} />}
		</Dialog>
	);
}

function Links({ path, links }: { path: string; links: Platform["links"] }) {
	const [gone, setGone] = useState<string[]>([]);
	return (
		<section className="flex flex-col gap-1.5">
			<h3 className="font-cute text-lg/6.5">绑定过的人</h3>
			<ul className="flex flex-col gap-2">
				{links
					.filter((l) => !gone.includes(l.person))
					.map((l) => (
						<Strip
							key={l.person}
							tone="sky"
							title={l.name || l.person}
							hint={`网站用户 ${l.owner.replace(/^user:/, "")} · ${when(l.created_at)}`}
							actions={
								<Mini
									icon="close"
									label={`解除 ${l.name || l.person} 的绑定`}
									confirm={`解除“${l.name || l.person}”的绑定？`}
									onClick={async () => {
										await change("DELETE", `${path}?person=${encodeURIComponent(l.person)}`);
										setGone([...gone, l.person]);
									}}
								/>
							}
						/>
					))}
			</ul>
		</section>
	);
}

/** 二维码。四周留白不随深色模式变化，否则手机认不出来 */
function QR({ text }: { text: string }) {
	const { data, size } = encode(text, { border: 2 });
	const path = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("");
	return (
		<svg
			viewBox={`0 0 ${size} ${size}`}
			role="img"
			aria-label="二维码"
			className="size-full bg-white"
			shapeRendering="crispEdges"
		>
			<path d={path} fill="#2b2140" />
		</svg>
	);
}

const TIPS: Record<Scan["state"] | "loading", string> = {
	loading: "正在取二维码",
	waiting: "用微信扫一扫，在手机上确认",
	scanned: "扫到了，在手机上点确认",
	code: "填上手机里显示的数字",
	done: "接上了",
	expired: "二维码过期了",
};

function ScanDialog({ base, platform, onClose }: { base: string; platform?: Platform; onClose: () => void }) {
	const [scan, setScan] = useState<Scan | null>(null);
	const [round, setRound] = useState(0);
	const [code, setCode] = useState("");
	const state = scan?.state ?? "loading";
	useEffect(() => {
		let live = true;
		setScan(null);
		setCode("");
		api<Scan>("POST", `${base}/scans`, { platform: platform?.id ?? "" }).then(
			(v) => live && setScan(v),
			(error) => {
				if (!live) return;
				report(error);
				setScan({ id: "", state: "expired" });
			},
		);
		return () => {
			live = false;
		};
	}, [base, platform?.id, round]);
	const id = scan?.id;
	// 需要数字时先停下来，等填好再问
	const asking = Boolean(id) && (state === "waiting" || state === "scanned");
	useEffect(() => {
		if (!asking) return;
		let live = true;
		const ask = async () => {
			while (live) {
				const next = await api<Scan>("POST", `${base}/scans/${id}`, { code: "" });
				if (!live) return;
				if (next.state === "done") void refresh();
				setScan((now) => now && { ...now, state: next.state });
				await new Promise((resolve) => setTimeout(resolve, 1000));
			}
		};
		ask().catch((error) => {
			if (!live) return;
			report(error);
			setScan((now) => now && { ...now, state: "expired" });
		});
		return () => {
			live = false;
		};
	}, [asking, base, id]);
	return (
		<Dialog
			title="接到微信"
			onClose={onClose}
			actions={state === "expired" && <Button onClick={() => setRound(round + 1)}>再来一张</Button>}
		>
			<div className="flex flex-col items-center gap-4">
				<div className="relative size-60 overflow-hidden rounded-[28px] bg-white p-2.5">
					{scan?.image && <QR text={scan.image} />}
					<div
						className={cn(
							"absolute inset-0 grid place-items-center bg-white/90 transition-opacity duration-300",
							(state === "waiting" || state === "code") && "opacity-0",
						)}
					>
						{state === "loading" ? (
							<span className="acting" data-state="busy">
								<span className="spinner text-plum" aria-hidden="true" />
							</span>
						) : (
							<Icon name={state === "expired" ? "refresh" : state === "done" ? "check" : "bubbles"} size={84} />
						)}
					</div>
				</div>
				<p role="status" className="font-cute text-lg">
					{TIPS[state]}
				</p>
				<div className="h-12 w-60">
					{state === "code" && (
						<div className="flex gap-2">
							<Text aria-label="手机上的数字" inputMode="numeric" value={code} onChange={setCode} />
							<Button
								kind="primary"
								className="shrink-0"
								onClick={async () => {
									const next = await api<Scan>("POST", `${base}/scans/${id}`, { code: code.trim() });
									if (next.state === "done") void refresh();
									setScan((now) => now && { ...now, state: next.state });
								}}
							>
								确定
							</Button>
						</div>
					)}
				</div>
				<Hint>只能私聊。对方先跟它说过话，它才能回。</Hint>
			</div>
		</Dialog>
	);
}
