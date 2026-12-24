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
	ShieldAlert,
	ShieldQuestion,
	X,
} from "lucide-react";
import type { ReactNode } from "react";
import {
	type MofuBotDecision,
	mofuBotConfirmationQuery,
	mofuBotDecisionQuery,
	useDecideMofuBotConfirmation,
} from "../api/confirmations";

const RESULT: Record<
	MofuBotDecision["status"],
	{ text: string; icon: LucideIcon; tint: string; panel: string }
> = {
	ok: {
		text: "已同意，办好了",
		icon: Check,
		tint: "bg-success/12 text-success",
		panel: "bg-success/10 text-success",
	},
	rejected: {
		text: "已拒绝，没有执行",
		icon: X,
		tint: "bg-muted text-muted-foreground",
		panel: "bg-muted text-muted-foreground",
	},
	error: {
		text: "已同意，但没有办成",
		icon: CircleAlert,
		tint: "bg-destructive/10 text-destructive",
		panel: "bg-destructive/10 text-destructive",
	},
};

const clock = new Intl.DateTimeFormat("zh-CN", {
	hour: "2-digit",
	minute: "2-digit",
	hour12: false,
});

/** 没有内容可看时的一行说明。 */
function Notice({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
	return (
		<Card className="w-80 max-w-full flex-row items-center gap-2.5 px-3.5 py-3">
			<Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
			{children}
		</Card>
	);
}

/** 请本人确认 MofuBot 代办的操作。其他人看不到内容，也不能操作。 */
export function ConfirmationCard({ id }: { id: string }) {
	const { data: decision } = useQuery(mofuBotDecisionQuery(id));
	const query = useQuery({ ...mofuBotConfirmationQuery(id), enabled: !decision });
	const decide = useDecideMofuBotConfirmation(id);

	if (query.isPending && !decision) {
		return <Skeleton className="h-41 w-80 max-w-full" aria-label="正在读取确认内容" />;
	}
	const gone = [query.error, decide.error].some(
		(error) => error instanceof ApiError && error.status === 404,
	);
	if (!decision && (gone || !query.data)) {
		const others = query.error instanceof ApiError && query.error.status === 403;
		return (
			<Notice icon={gone ? Clock : others ? LockKeyhole : CircleAlert}>
				<p role="status" className="min-w-0 flex-1 text-sm text-muted-foreground">
					{gone
						? "这次确认已处理或已过期"
						: others
							? "只有提出要求的人可以确认"
							: "暂时读取不到确认内容"}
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

	const confirmation = query.data;
	const danger = confirmation?.danger;
	const result = decision && RESULT[decision.status];
	const Icon = result?.icon ?? (danger ? ShieldAlert : ShieldQuestion);
	return (
		<Card className="w-80 max-w-full gap-3 p-3.5">
			<div className="flex items-center gap-3">
				<span
					aria-hidden="true"
					className={cn(
						"grid size-10 shrink-0 place-content-center rounded-full transition-colors",
						result?.tint ??
							(danger
								? "bg-destructive/10 text-destructive"
								: "bg-ring/12 text-ring"),
					)}
				>
					<Icon className="size-5" />
				</span>
				<div className="min-w-0 flex-1">
					<h3 className="text-base/6 font-semibold wrap-anywhere">
						{confirmation?.title ?? "代办"}
					</h3>
					<p className="text-xs/5 text-muted-foreground">
						{danger ? "同意后很难撤销，请核对" : "同意后以你的身份执行"}
					</p>
				</div>
			</div>
			{!!confirmation?.details?.length && (
				<dl
					// 内容可能很长，键盘也要能滚动。
					tabIndex={0}
					className="grid max-h-60 gap-2.5 overflow-y-auto rounded-xl bg-muted px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
				>
					{confirmation.details.map(({ label, value }) => (
						<div key={label}>
							<dt className="text-xs/5 text-muted-foreground">{label}</dt>
							<dd className="whitespace-pre-wrap wrap-anywhere">{value}</dd>
						</div>
					))}
				</dl>
			)}
			{decision && result ? (
				<p
					role="status"
					// 与按钮同高，处理后卡片不跳动
					className={cn(
						"grid min-h-11 place-content-center rounded-xl px-3 py-2 text-center text-sm font-medium wrap-anywhere",
						result.panel,
					)}
				>
					{[result.text, decision.message].filter(Boolean).join("：")}
				</p>
			) : (
				<>
					{decide.error && (
						<p role="alert" className="text-sm text-destructive">
							{decide.error.message}
						</p>
					)}
					<div className="grid grid-cols-2 gap-2">
						<Button
							variant="secondary"
							className="h-11"
							disabled={decide.isPending}
							onClick={() => decide.mutate(false)}
						>
							拒绝
						</Button>
						<Button
							variant={danger ? "destructive" : "primary"}
							className="h-11"
							loading={decide.isPending && decide.variables}
							disabled={decide.isPending}
							onClick={() => decide.mutate(true)}
						>
							同意
						</Button>
					</div>
				</>
			)}
			{/* 处理后保留这一行，卡片高度不变 */}
			<p className="-mt-1 text-center text-xs text-muted-foreground">
				只有你能看到
				{!decision &&
					confirmation &&
					`，${clock.format(new Date(confirmation.expires_at))} 前有效`}
			</p>
		</Card>
	);
}
