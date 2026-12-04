import { downloadResumePDF } from "@entities/resume/api/client";
import { useSharedResume, useVerifySharedResumePasscode } from "@entities/resume/api/queries";
import { resumeErrorMessage } from "@entities/resume/model/helpers";
import { type ResumePaginationInfo, ResumePaper } from "@entities/resume/ui/ResumeDocumentView";
import { ApiError } from "@shared/api/error";
import { Avatar, Button, Input, InputOTP, Skeleton } from "@violet/ui";
import { Download, Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** 私密短链访客浏览页属性 */
export interface SharedResumeViewProps {
	/** URL 中的私密分享短链 token */
	token: string;
}

/**
 * 私密短链访客沉浸浏览页（`/r/$token`，对齐 UED `ResumeShareLink` / `Gate` / `Gone`）。
 *
 * - 独立极简顶栏（仅站点字标与「私密链接 · 到期日」胶囊），无主站导航与页脚；
 * - 失效/吊销/不存在统一展示撕裂纸张 404 状态，防枚举且不提供回主站跳转；
 * - 访问码门禁优先以 6 格 `InputOTP` 输入，同时支持一键切换自由输入兼容含字母或自定义长度访问码；
 * - 解锁后居中以单页/多页 `ResumePaper` 渲染服务端脱敏后的冻结发布版及页脚水印。
 */
export function SharedResumeView({ token }: SharedResumeViewProps) {
	const sharedQuery = useSharedResume(token, Boolean(token));
	const verifyPasscode = useVerifySharedResumePasscode(token);

	const [passcode, setPasscode] = useState("");
	const [inputMode, setInputMode] = useState<"otp" | "text">("otp");
	const [showPasscode, setShowPasscode] = useState(false);
	const [verifyError, setVerifyError] = useState<string | null>(null);
	const [downloadingPDF, setDownloadingPDF] = useState(false);
	const [pagination, setPagination] = useState<ResumePaginationInfo>({ count: 1, fill: 0.6 });
	const [paperZoom, setPaperZoom] = useState(1);
	const paperWrapRef = useRef<HTMLDivElement>(null);

	// 窄屏设备自动按容器宽度等比缩放 794px A4 纸面，桌面端保持 100% 原始清晰度
	const hasUnlockedResume = Boolean(
		sharedQuery.data && !sharedQuery.data.requires_passcode && sharedQuery.data.resume,
	);
	useEffect(() => {
		if (!hasUnlockedResume) return;
		const el = paperWrapRef.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const update = () => {
			const available = el.clientWidth;
			if (!available) return;
			setPaperZoom(available >= 794 ? 1 : Math.max(0.38, available / 794));
		};
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, [hasUnlockedResume]);

	const submitPasscode = useCallback(
		async (rawCode: string) => {
			const trimmed = rawCode.trim();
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
					setVerifyError("尝试次数过多，请稍后再试");
				} else if (err instanceof ApiError && err.status === 401) {
					setVerifyError("访问码错误，请核对后重试");
				} else {
					setVerifyError(resumeErrorMessage(err, "验证失败，请稍后重试"));
				}
			}
		},
		[verifyPasscode],
	);

	const expiresAt = sharedQuery.data?.expires_at ?? null;
	const expiryPillText = expiresAt
		? `私密链接 · ${formatMonthDayDot(expiresAt)} 到期`
		: "私密链接";

	// 1. 加载态
	if (sharedQuery.isLoading) {
		return (
			<ShareStandaloneShell pillText="私密链接">
				<div className="mx-auto w-full max-w-204 px-4 pt-4 pb-16">
					<div className="mx-auto mb-5 flex max-w-[794px] items-center justify-between">
						<div className="flex items-center gap-3">
							<Skeleton className="size-10 rounded-full" />
							<div className="space-y-1.5">
								<Skeleton className="h-4 w-28" />
								<Skeleton className="h-3 w-44" />
							</div>
						</div>
						<Skeleton className="h-9 w-28 rounded-full" />
					</div>
					<Skeleton className="mx-auto h-220 w-full max-w-[794px] rounded-md" />
				</div>
			</ShareStandaloneShell>
		);
	}

	// 2. 失效 / 404 / 错误态（对齐 `ResumeShareLinkGone`）
	if (sharedQuery.isError || !sharedQuery.data) {
		const isNotFound =
			sharedQuery.error instanceof ApiError && sharedQuery.error.status === 404;
		return (
			<ShareStandaloneShell pillText="私密链接">
				<div className="flex flex-1 flex-col items-center justify-center px-6 py-20 text-center">
					<TornPaperIllustration />
					<h1 className="mt-8 font-semibold text-2xl text-foreground">
						{isNotFound ? "链接不存在或已失效" : "简历加载失败"}
					</h1>
					<p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
						{isNotFound
							? "可能已经过期、被吊销，或者地址不完整。需要的话，请联系发给你链接的人重新发送。"
							: "服务暂时不可用，请稍后刷新页面重试。"}
					</p>
				</div>
			</ShareStandaloneShell>
		);
	}

	const data = sharedQuery.data;

	// 3. 访问码门禁态（对齐 `ResumeShareLinkGate`）
	if (data.requires_passcode || !data.resume) {
		const handleSubmit = (e: FormEvent) => {
			e.preventDefault();
			void submitPasscode(passcode);
		};

		return (
			<ShareStandaloneShell pillText={expiryPillText}>
				<div className="flex flex-1 items-center justify-center px-4 py-12">
					<div className="w-full max-w-108 rounded-2xl bg-card p-8 shadow-sm ring-1 ring-border/60 sm:p-9">
						<h1 className="font-semibold text-xl text-foreground">输入访问码</h1>
						<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
							{inputMode === "otp"
								? "这份简历需要 6 位访问码才能查看。访问码由发给你链接的人提供。"
								: "这份简历需要访问码才能查看。访问码由发给你链接的人提供。"}
						</p>

						<form className="mt-6 space-y-5" onSubmit={handleSubmit}>
							{inputMode === "otp" ? (
								<div className="flex justify-center">
									<InputOTP
										value={passcode}
										maxLength={6}
										disabled={verifyPasscode.isPending}
										invalid={Boolean(verifyError)}
										aria-label="6 位访问码"
										onChange={(next) => {
											setPasscode(next);
											if (verifyError) setVerifyError(null);
										}}
										onComplete={(code) => {
											void submitPasscode(code);
										}}
									/>
								</div>
							) : (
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
							)}

							{verifyError && (
								<p role="alert" className="text-xs text-destructive">
									{verifyError}
								</p>
							)}

							<Button
								type="submit"
								className="w-full rounded-full"
								disabled={verifyPasscode.isPending || passcode.trim().length === 0}
							>
								{verifyPasscode.isPending ? (
									<>
										<Loader2 className="size-4 animate-spin" />
										验证中…
									</>
								) : (
									"查看简历"
								)}
							</Button>

							<div className="text-center">
								<button
									type="button"
									onClick={() => {
										setPasscode("");
										setVerifyError(null);
										setInputMode((m) => (m === "otp" ? "text" : "otp"));
									}}
									className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
								>
									{inputMode === "otp"
										? "访问码含字母或非 6 位？切换普通输入"
										: "切回 6 位数字输入"}
								</button>
							</div>
						</form>

						<p className="mt-6 border-t border-border/60 pt-4 text-xs text-muted-foreground">
							连续输错 5 次会暂时锁定。
						</p>
					</div>
				</div>
			</ShareStandaloneShell>
		);
	}

	// 4. 解锁后的沉浸浏览态（对齐 `ResumeShareLink`）
	const resume = data.resume;
	const ownerName = resume.owner.display_name || resume.owner.username || "作者";
	const updatedDate = formatFullDateDot(resume.updated_at || resume.published_at);

	const handleDownloadPDF = async () => {
		setDownloadingPDF(true);
		try {
			const safe = (resume.title || "resume").replace(/[\\/:*?"<>|]/g, "-");
			const res = await downloadResumePDF(
				`/resumes/shared/${encodeURIComponent(token)}/pdf`,
				`${ownerName}-${safe}.pdf`,
			);
			toast.success(`已下载 PDF（${res.pageCount} 页）`);
		} catch (err) {
			if (err instanceof ApiError && err.status === 503) {
				toast.error("服务端 PDF 渲染服务暂不可用，请稍后重试");
			} else {
				toast.error(resumeErrorMessage(err, "下载 PDF 失败"));
			}
		} finally {
			setDownloadingPDF(false);
		}
	};

	return (
		<ShareStandaloneShell pillText={expiryPillText}>
			<div className="mx-auto w-full max-w-212 px-4 pt-2 pb-16 print:max-w-none print:p-0">
				{/* 纸面上方紧凑作者信息与下载操作条 */}
				<div className="mx-auto mb-5 flex max-w-[794px] flex-wrap items-center justify-between gap-4 print:hidden">
					<div className="flex min-w-0 items-center gap-3">
						<Avatar
							size={40}
							src={resume.owner.avatar_url || undefined}
							name={ownerName}
							alt={ownerName}
						/>
						<div className="min-w-0">
							<h1 className="truncate font-semibold text-sm text-foreground">
								{ownerName}的简历
							</h1>
							<p className="truncate font-mono text-xs text-muted-foreground">
								{resume.theme_config.paper_size || "A4"} · {pagination.count} 页
								{updatedDate ? ` · 更新于 ${updatedDate}` : ""}
							</p>
						</div>
					</div>

					{data.allow_pdf && (
						<Button
							type="button"
							size="sm"
							className="rounded-full px-4"
							disabled={downloadingPDF}
							onClick={() => void handleDownloadPDF()}
						>
							{downloadingPDF ? (
								<>
									<Loader2 className="size-3.5 animate-spin" />
									正在生成…
								</>
							) : (
								<>
									<Download className="size-3.5" />
									下载 PDF
								</>
							)}
						</Button>
					)}
				</div>

				{/* 纸面主体（单源 ResumePaper + 水印） */}
				<div ref={paperWrapRef} className="flex w-full justify-center print:block">
					<ResumePaper
						document={resume.document}
						templateId={resume.template_id}
						themeConfig={resume.theme_config}
						locale={resume.locale}
						watermark={data.watermark}
						zoom={paperZoom}
						gap={20}
						onPaginationChange={setPagination}
					/>
				</div>

				{/* 底部保密提示 */}
				<p className="mt-8 text-center text-xs text-muted-foreground print:hidden">
					这是一条私密链接，请不要转发。
				</p>
			</div>
		</ShareStandaloneShell>
	);
}

/** 私密短链页独立外壳：无主站导航与页脚，仅左上角站点字标与右上角私密链接胶囊 */
function ShareStandaloneShell({
	pillText,
	children,
}: {
	pillText: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex min-h-dvh flex-col bg-muted/40 print:bg-background">
			<header className="flex h-14 shrink-0 items-center justify-between px-6 print:hidden">
				<span className="font-mono font-semibold text-base tracking-tight text-foreground">
					Violet
				</span>
				<span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 font-mono text-xs text-muted-foreground">
					<Lock className="size-3" />
					{pillText}
				</span>
			</header>
			<main className="flex flex-1 flex-col">{children}</main>
		</div>
	);
}

/** 失效页极简撕裂纸张矢量插画（对齐 `ResumeShareLinkGone`） */
function TornPaperIllustration() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 120 132"
			className="h-32 w-28 drop-shadow-xs"
			fill="none"
		>
			<path
				d="M18 14 L96 8 L101 58 L84 52 L67 62 L51 54 L36 63 L22 57 Z"
				className="fill-card stroke-border/50"
				strokeWidth="1"
			/>
			<path
				d="M23 72 L37 78 L52 69 L68 77 L85 67 L102 73 L106 122 L28 126 Z"
				className="fill-card stroke-border/50"
				strokeWidth="1"
			/>
		</svg>
	);
}

function formatMonthDayDot(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function formatFullDateDot(iso?: string | null): string {
	if (!iso) return "";
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}.${m}.${day}`;
}
