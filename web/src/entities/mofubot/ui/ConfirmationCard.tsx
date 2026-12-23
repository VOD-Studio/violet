import { ApiError } from "@shared/api/error";
import { useQuery } from "@tanstack/react-query";
import {
	Button,
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
	Skeleton,
} from "@violet/ui";
import {
	mofuBotConfirmationQuery,
	mofuBotDecisionQuery,
	useDecideMofuBotConfirmation,
} from "../api/confirmations";

const RESULT = { ok: "已完成", rejected: "已取消，没有执行", error: "没有完成" } as const;

/** 请本人确认 MofuBot 代办的操作。其他人看不到内容，也不能操作。 */
export function ConfirmationCard({ id }: { id: string }) {
	const { data: decision } = useQuery(mofuBotDecisionQuery(id));
	const query = useQuery({ ...mofuBotConfirmationQuery(id), enabled: !decision });
	const decide = useDecideMofuBotConfirmation(id);

	if (query.isPending && !decision) {
		return <Skeleton className="h-28 w-80 max-w-full" aria-label="正在读取确认内容" />;
	}
	const gone = [query.error, decide.error].some(
		(error) => error instanceof ApiError && error.status === 404,
	);
	if (!decision && (gone || !query.data)) {
		const text = gone
			? "这次确认已处理或已过期"
			: query.error instanceof ApiError && query.error.status === 403
				? "只有提出要求的人可以确认"
				: "暂时读取不到确认内容";
		return (
			<Card className="w-80 max-w-full">
				<p className="text-sm text-muted-foreground" role="status">
					{text}
				</p>
				{text.startsWith("暂时") && (
					<CardFooter>
						<Button
							size="sm"
							loading={query.isFetching}
							onClick={() => void query.refetch()}
						>
							重试
						</Button>
					</CardFooter>
				)}
			</Card>
		);
	}

	const confirmation = query.data;
	return (
		<Card className="w-80 max-w-full">
			<CardHeader>
				<CardTitle>{confirmation?.title ?? "代办"}</CardTitle>
				<CardDescription role="status">
					{decision
						? [RESULT[decision.status], decision.message].filter(Boolean).join("：")
						: confirmation?.danger
							? "同意后很难撤销，请核对"
							: "同意后会以你的身份执行"}
				</CardDescription>
			</CardHeader>
			{!!confirmation?.details?.length && (
				<CardContent>
					<dl
						// 内容可能很长，键盘也要能滚动。
						tabIndex={0}
						className="grid max-h-60 gap-2 overflow-y-auto rounded-md text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
					>
						{confirmation.details.map(({ label, value }) => (
							<div key={label}>
								<dt className="text-xs text-muted-foreground">{label}</dt>
								<dd className="whitespace-pre-wrap wrap-anywhere">{value}</dd>
							</div>
						))}
					</dl>
				</CardContent>
			)}
			{!decision && (
				<>
					{decide.error && (
						<p role="alert" className="text-sm text-destructive">
							{decide.error.message}
						</p>
					)}
					<CardFooter>
						<Button
							size="sm"
							variant="ghost"
							disabled={decide.isPending}
							onClick={() => decide.mutate(false)}
						>
							取消
						</Button>
						<Button
							size="sm"
							variant={confirmation?.danger ? "destructive" : "primary"}
							loading={decide.isPending && decide.variables}
							disabled={decide.isPending}
							onClick={() => decide.mutate(true)}
						>
							同意
						</Button>
					</CardFooter>
				</>
			)}
		</Card>
	);
}
