import { useSharedResume, useVerifySharedResumePasscode } from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import { ApiError } from "@shared/api/error";
import { Link } from "@tanstack/react-router";
import { Button, Input, PageShell, Skeleton } from "@violet/ui";
import { Eye, EyeOff, Lock } from "lucide-react";
import { type FormEvent, useState } from "react";
import { PublicResumeView } from "./PublicResumeView";

export interface SharedResumeViewProps {
	/** URL 中的私密分享短链 token */
	token: string;
}

/**
 * 私密短链访客浏览页（`/r/$token`）：处理访问码门禁、404 失效态与解锁后的脱敏简历展示及 PDF 导出。
 */
export function SharedResumeView({ token }: SharedResumeViewProps) {
	const sharedQuery = useSharedResume(token, Boolean(token));
	const verifyPasscode = useVerifySharedResumePasscode(token);

	const [passcode, setPasscode] = useState("");
	const [showPasscode, setShowPasscode] = useState(false);
	const [verifyError, setVerifyError] = useState<string | null>(null);

	if (sharedQuery.isLoading) {
		return (
			<PageShell className="max-w-280 py-10">
				<div className="grid grid-cols-1 gap-12 lg:grid-cols-[248px_minmax(0,794px)] lg:justify-center">
					<div className="space-y-4">
						<Skeleton className="h-12 w-48" />
						<Skeleton className="h-28 w-full" />
						<Skeleton className="h-10 w-full" />
					</div>
					<Skeleton className="h-220 w-full max-w-[794px]" />
				</div>
			</PageShell>
		);
	}

	if (sharedQuery.isError || !sharedQuery.data) {
		const isNotFound =
			sharedQuery.error instanceof ApiError && sharedQuery.error.status === 404;
		return (
			<PageShell className="max-w-xl py-24 text-center">
				<div
					aria-hidden="true"
					className="rp-sheet-surface relative mx-auto mb-8 h-[186px] w-33 -rotate-3 rounded-[3px]"
				>
					<span className="rp-sheet-surface absolute -right-3.5 -bottom-3 -z-10 h-[186px] w-33 rotate-6 rounded-[3px]" />
				</div>
				<h1 className="font-semibold text-2xl">
					{isNotFound ? "该分享链接不存在或已失效" : "简历加载失败"}
				</h1>
				<p className="mt-2.5 text-sm text-muted-foreground">
					{isNotFound
						? "链接可能已过期、被作者吊销，或对应简历尚未发布。"
						: "服务暂时不可用，请稍后重试。"}
				</p>
				<div className="mt-7">
					<Button variant="secondary" asChild>
						<Link to="/">回到首页</Link>
					</Button>
				</div>
			</PageShell>
		);
	}

	const data = sharedQuery.data;

	// 访问码门禁态：后端未下发任何简历正文与姓名，先完成验证下发作用域受限 HttpOnly Cookie
	if (data.requires_passcode || !data.resume) {
		const handleSubmit = async (e: FormEvent) => {
			e.preventDefault();
			const trimmed = passcode.trim();
			if (!trimmed) {
				setVerifyError("请输入访问码");
				return;
			}
			setVerifyError(null);
			try {
				await verifyPasscode.mutateAsync(trimmed);
				setPasscode("");
			} catch (err) {
				if (err instanceof ApiError && err.status === 429) {
					setVerifyError("尝试次数过多，请 1 分钟后再试");
				} else if (err instanceof ApiError && err.status === 401) {
					setVerifyError("访问码错误，请核对后重试");
				} else {
					setVerifyError(resumeErrorMessage(err, "验证失败，请稍后重试"));
				}
			}
		};

		return (
			<PageShell className="max-w-md py-24">
				<div className="rounded-2xl bg-card p-7 shadow-sm ring-1 ring-border/70 sm:p-9">
					<div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Lock className="size-5" />
					</div>
					<h1 className="mt-5 text-center font-semibold text-xl">输入访问码查看简历</h1>
					<p className="mt-2 text-center text-sm text-muted-foreground">
						{data.label
							? `这份「${data.label}」私密简历受访问码保护`
							: "这份私密分享的简历受访问码保护，验证通过后方可阅读"}
					</p>

					<form className="mt-6 space-y-4" onSubmit={(e) => void handleSubmit(e)}>
						<div className="relative">
							<Input
								type={showPasscode ? "text" : "password"}
								value={passcode}
								autoFocus
								autoComplete="off"
								maxLength={64}
								placeholder="请输入访问码"
								aria-label="分享链接访问码"
								aria-invalid={Boolean(verifyError)}
								className="pr-10"
								onChange={(e) => {
									setPasscode(e.target.value);
									if (verifyError) setVerifyError(null);
								}}
							/>
							<button
								type="button"
								aria-label={showPasscode ? "隐藏访问码" : "显示访问码"}
								onClick={() => setShowPasscode((v) => !v)}
								className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
							>
								{showPasscode ? (
									<EyeOff className="size-4" />
								) : (
									<Eye className="size-4" />
								)}
							</button>
						</div>

						{verifyError && (
							<p role="alert" className="text-xs text-destructive">
								{verifyError}
							</p>
						)}

						<Button
							type="submit"
							className="w-full"
							disabled={verifyPasscode.isPending}
						>
							{verifyPasscode.isPending ? "验证中…" : "验证并查看简历"}
						</Button>
					</form>
				</div>
			</PageShell>
		);
	}

	return (
		<PublicResumeView
			data={data.resume}
			isLoading={false}
			isError={false}
			pdfEndpoint={`/resumes/shared/${encodeURIComponent(token)}/pdf`}
			watermark={data.watermark}
			shareLabel={data.label}
			shareExpiresAt={data.expires_at}
		/>
	);
}
