import { ApiError } from "@shared/api/error";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Skeleton } from "@violet/ui";
import { cn } from "cn";
import {
	Check,
	CircleAlert,
	Clock,
	LockKeyhole,
	type LucideIcon,
	Pause,
	Play,
	Send,
	ShieldCheck,
	Trash2,
	UserPlus,
	Volume2,
	X,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
	type MofuBotActionCardResult,
	type MofuBotActionKind,
	mofuBotActionCardQuery,
	useSubmitMofuBotAction,
} from "../api/actions";

const KIND_ICON: Record<MofuBotActionKind, LucideIcon> = {
	pick_send: Send,
	pick_unmute: Volume2,
	pick_invite: UserPlus,
	pick_task: ShieldCheck,
	manage_task: ShieldCheck,
};

const RESULT_STYLE: Record<
	MofuBotActionCardResult["status"],
	{ icon: LucideIcon; tint: string; panel: string }
> = {
	ok: {
		icon: Check,
		tint: "bg-success/12 text-success",
		panel: "bg-success/10 text-success",
	},
	rejected: {
		icon: X,
		tint: "bg-muted text-muted-foreground",
		panel: "bg-muted text-muted-foreground",
	},
	error: {
		icon: CircleAlert,
		tint: "bg-destructive/10 text-destructive",
		panel: "bg-destructive/10 text-destructive",
	},
};

const TRIGGER_ITEMS = [
	{ id: "on_muted", label: "被禁言时自动解禁", hint: "检测到你在群里被禁言后立刻尝试解除" },
	{ id: "on_kicked", label: "被踢出时自动邀请回群", hint: "检测到你被移出群聊后立刻重新邀请" },
] as const;

const clock = new Intl.DateTimeFormat("zh-CN", {
	hour: "2-digit",
	minute: "2-digit",
	hour12: false,
});

function Notice({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
	return (
		<Card className="w-96 max-w-full flex-row items-center gap-2.5 px-3.5 py-3">
			<Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			{children}
		</Card>
	);
}

/** 私聊指令弹出的可点击选群或守护任务交互卡片，仅发起人本人可见和操作。 */
export function ActionCard({ id }: { id: string }) {
	const query = useQuery(mofuBotActionCardQuery(id));
	const submit = useSubmitMofuBotAction(id);
	const card = query.data;

	const [selected, setSelected] = useState("");
	const [message, setMessage] = useState("");
	const [triggers, setTriggers] = useState<string[]>(["on_muted", "on_kicked"]);
	const [initialized, setInitialized] = useState(false);

	useEffect(() => {
		if (!card || initialized) return;
		setSelected(card.default_option ?? (card.options.length === 1 ? card.options[0].id : ""));
		setMessage(card.message ?? "");
		setTriggers(
			card.triggers && card.triggers.length > 0 ? card.triggers : ["on_muted", "on_kicked"],
		);
		setInitialized(true);
	}, [card, initialized]);

	if (query.isPending) {
		return <Skeleton className="h-48 w-96 max-w-full" aria-label="正在读取交互卡片" />;
	}

	const gone = query.error instanceof ApiError && query.error.status === 404;
	if (gone || !card) {
		const others = query.error instanceof ApiError && query.error.status === 403;
		return (
			<Notice icon={gone ? Clock : others ? LockKeyhole : CircleAlert}>
				<p role="status" className="min-w-0 flex-1 text-sm text-muted-foreground">
					{gone
						? "这张交互卡片已过期或不存在"
						: others
							? "只有发起指令的人可以查看和操作这张卡片"
							: "暂时读取不到卡片内容"}
				</p>
				{!gone && !others && (
					<Button
						size="sm"
						loading={query.isFetching}
						onClick={() => void query.refetch()}
					>
						重试
					</Button>
				)}
			</Notice>
		);
	}

	const result = card.result ?? null;
	const resultStyle = result ? RESULT_STYLE[result.status] : null;
	const Icon = resultStyle?.icon ?? KIND_ICON[card.kind];

	const toggleTrigger = (triggerId: string) => {
		setTriggers((prev) =>
			prev.includes(triggerId)
				? prev.filter((item) => item !== triggerId)
				: [...prev, triggerId],
		);
	};

	const canSubmit =
		!submit.isPending &&
		selected !== "" &&
		(!card.needs_message || message.trim() !== "") &&
		(card.kind !== "pick_task" || triggers.length > 0);

	const handleSubmit = () => {
		if (!canSubmit) return;
		submit.mutate({
			option_id: selected,
			message: card.needs_message ? message.trim() : undefined,
			triggers: card.kind === "pick_task" ? triggers : undefined,
		});
	};

	return (
		<Card className="w-96 max-w-full gap-3 p-4">
			<div className="flex items-start gap-3">
				<span
					aria-hidden="true"
					className={cn(
						"grid size-10 shrink-0 place-content-center rounded-full transition-colors",
						resultStyle?.tint ?? "bg-ring/12 text-ring",
					)}
				>
					<Icon className="size-5" />
				</span>
				<div className="min-w-0 flex-1">
					<h3 className="text-base/6 font-semibold wrap-break-word">{card.title}</h3>
					{card.description && (
						<p className="mt-0.5 text-xs/5 text-muted-foreground wrap-break-word">
							{card.description}
						</p>
					)}
				</div>
			</div>

			{result && resultStyle ? (
				<p
					role="status"
					className={cn(
						"grid min-h-11 place-content-center rounded-xl px-3 py-2 text-center text-sm font-medium wrap-break-word",
						resultStyle.panel,
					)}
				>
					{result.message}
				</p>
			) : card.kind === "manage_task" ? (
				<div className="flex flex-col gap-2">
					{card.options.length === 0 ? (
						<p className="rounded-xl bg-muted px-3 py-4 text-center text-sm text-muted-foreground">
							当前没有群守护任务
						</p>
					) : (
						<ul className="flex max-h-64 flex-col gap-2 overflow-y-auto p-0.5">
							{card.options.map((opt) => {
								const active = opt.active ?? true;
								return (
									<li
										key={opt.id}
										className="flex items-center gap-2 rounded-xl bg-muted/60 px-3 py-2.5"
									>
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-center gap-1.5">
												<span className="text-sm font-medium wrap-break-word">
													{opt.label}
												</span>
												{opt.badge && (
													<span className="rounded-md bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
														{opt.badge}
													</span>
												)}
												<span
													className={cn(
														"rounded-md px-1.5 py-0.5 text-[11px] font-medium",
														active
															? "bg-success/12 text-success"
															: "bg-muted text-muted-foreground",
													)}
												>
													{active ? "运行中" : "已暂停"}
												</span>
											</div>
											{opt.description && (
												<p className="mt-0.5 text-xs/5 text-muted-foreground wrap-break-word">
													{opt.description}
												</p>
											)}
										</div>
										<div className="flex shrink-0 items-center gap-1">
											<Button
												size="sm"
												variant="secondary"
												disabled={submit.isPending}
												aria-label={active ? "暂停任务" : "恢复任务"}
												onClick={() =>
													submit.mutate({
														option_id: opt.id,
														sub_action: "toggle",
													})
												}
											>
												{active ? (
													<Pause className="size-3.5" />
												) : (
													<Play className="size-3.5" />
												)}
											</Button>
											<Button
												size="sm"
												variant="secondary"
												disabled={submit.isPending}
												aria-label="删除任务"
												onClick={() =>
													submit.mutate({
														option_id: opt.id,
														sub_action: "delete",
													})
												}
											>
												<Trash2 className="size-3.5 text-destructive" />
											</Button>
										</div>
									</li>
								);
							})}
						</ul>
					)}
					{submit.error && (
						<p role="alert" className="text-sm text-destructive">
							{submit.error.message}
						</p>
					)}
				</div>
			) : (
				<>
					<div
						role="radiogroup"
						aria-label={card.title}
						className="flex max-h-60 flex-col gap-1.5 overflow-y-auto p-0.5"
					>
						{card.options.map((opt) => {
							const checked = selected === opt.id;
							return (
								<button
									key={opt.id}
									type="button"
									role="radio"
									aria-checked={checked}
									disabled={submit.isPending}
									onClick={() => setSelected(opt.id)}
									className={cn(
										"flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
										checked
											? "bg-ring/12 ring-1 ring-inset ring-ring/45"
											: "bg-muted/60 hover:bg-muted",
									)}
								>
									<div className="min-w-0 flex-1">
										<div className="flex flex-wrap items-center gap-1.5">
											<span className="text-sm font-medium wrap-break-word">
												{opt.label}
											</span>
											{opt.badge && (
												<span className="rounded-md bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
													{opt.badge}
												</span>
											)}
										</div>
										{opt.meta && (
											<p className="mt-0.5 text-xs text-muted-foreground">
												{opt.meta}
											</p>
										)}
									</div>
									<span
										aria-hidden="true"
										className={cn(
											"grid size-5 shrink-0 place-content-center rounded-full border transition-colors",
											checked
												? "border-ring bg-ring text-primary-foreground"
												: "border-muted-foreground/35 bg-transparent",
										)}
									>
										{checked && <Check className="size-3" />}
									</span>
								</button>
							);
						})}
					</div>

					{card.needs_message && (
						<label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
							<span>要发送的消息内容</span>
							<textarea
								rows={3}
								value={message}
								disabled={submit.isPending}
								placeholder="输入要让机器人发送到群里的文字…"
								onChange={(event) => setMessage(event.target.value)}
								className="w-full resize-y rounded-xl bg-muted/70 px-3 py-2 text-sm/6 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
							/>
						</label>
					)}

					{card.kind === "pick_task" && (
						<div className="flex flex-col gap-1.5 rounded-xl bg-muted/50 p-2.5">
							<span className="text-xs font-medium text-muted-foreground">
								触发条件与自动动作
							</span>
							{TRIGGER_ITEMS.map((item) => {
								const on = triggers.includes(item.id);
								return (
									<button
										key={item.id}
										type="button"
										role="checkbox"
										aria-checked={on}
										disabled={submit.isPending}
										onClick={() => toggleTrigger(item.id)}
										className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
									>
										<span
											aria-hidden="true"
											className={cn(
												"grid size-4.5 shrink-0 place-content-center rounded-md border transition-colors",
												on
													? "border-ring bg-ring text-primary-foreground"
													: "border-muted-foreground/40 bg-transparent",
											)}
										>
											{on && <Check className="size-3" />}
										</span>
										<span className="min-w-0 flex-1">
											<span className="block text-sm font-medium text-foreground">
												{item.label}
											</span>
											<span className="block text-xs text-muted-foreground">
												{item.hint}
											</span>
										</span>
									</button>
								);
							})}
						</div>
					)}

					{submit.error && (
						<p role="alert" className="text-sm text-destructive">
							{submit.error.message}
						</p>
					)}

					<div className="grid grid-cols-2 gap-2">
						<Button
							variant="secondary"
							className="h-11"
							disabled={submit.isPending}
							onClick={() => submit.mutate({ cancel: true })}
						>
							取消
						</Button>
						<Button
							variant="primary"
							className="h-11"
							loading={submit.isPending && !submit.variables?.cancel}
							disabled={!canSubmit}
							onClick={handleSubmit}
						>
							{card.submit_text ?? "确认执行"}
						</Button>
					</div>
				</>
			)}

			<p className="-mt-1 text-center text-xs text-muted-foreground">
				只有你能看到
				{!result && `，${clock.format(new Date(card.expires_at))} 前有效`}
			</p>
		</Card>
	);
}
