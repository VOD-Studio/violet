import { useRegister, useVerifyEmail } from "@features/auth/api/mutations";
import { useCsrfToken, useInvitePreview } from "@features/auth/api/queries";
import { parseAuthEntrySearch } from "@features/auth/lib/auth-entry-search";
import { inviteRoleLabel } from "@features/auth/lib/invite-role";
import { forgetInvite, pendingInvite, rememberInvite } from "@features/auth/lib/pending-invite";
import { type RegisterFormData, registerSchema } from "@features/auth/model/schemas";
import { AuthPageLayout } from "@features/auth/ui/AuthPageLayout";
import { useSettings } from "@features/settings/api/queries";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@shared/api/error";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Alert, Button, Field, Input, InputOTP, ResendButton } from "@violet/ui";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

export const Route = createFileRoute("/register")({
	ssr: false,
	validateSearch: parseAuthEntrySearch,
	head: () => ({ meta: [{ title: "注册" }] }),
	component: RegisterPage,
});

function RegisterPage() {
	const navigate = useNavigate();
	const { redirect, email, invite: inviteFromLink } = useSearch({ from: "/register" });
	const csrfToken = useCsrfToken();
	const { data: settings } = useSettings();
	// 地址栏里的邀请优先；从登录页绕回来时沿用本标签页暂存的那一个。
	const [inviteToken, setInviteToken] = useState(() => inviteFromLink ?? pendingInvite());
	const invitePreview = useInvitePreview(inviteToken);
	const inviteValid = invitePreview.data?.valid === true;
	const inviteReason =
		invitePreview.data?.valid === false ? invitePreview.data.reason : undefined;
	const inviteOnly = settings?.registration_invite_only === true;
	// 核对请求本身失败（网络、限流、服务异常）不等于邀请无效：提示可重试，表单照常给出。
	const inviteCheckFailed = !!inviteToken && invitePreview.isError;
	// 仅限邀请且没有可用邀请时不给表单，免得填完才被拒。
	const checkingInvite = !!inviteToken && invitePreview.isPending;
	const registrationClosed = inviteOnly && !inviteValid && !checkingInvite && !inviteCheckFailed;

	useEffect(() => {
		if (inviteFromLink) setInviteToken(inviteFromLink);
	}, [inviteFromLink]);

	// 一拿到邀请就暂存，不等核对结果：访客可能在核对完成前就点去登录页改用第三方登录，
	// 那条路径读的是暂存的邀请，服务端建号时会再核对。确认失效后再清掉。
	useEffect(() => {
		if (inviteReason) forgetInvite();
		else if (inviteToken) rememberInvite(inviteToken);
	}, [inviteReason, inviteToken]);

	// 已确认失效的邀请不再提交（上方已提示原因）；其余情况带上令牌交给服务端再核对一次，
	// 免得核对未完成或失败时注册成没有邀请角色的读者。
	const submittedInvite = inviteToken && !inviteReason ? inviteToken : undefined;
	const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
	const [registrationToken, setRegistrationToken] = useState<string>();
	const [code, setCode] = useState("");
	const [verificationError, setVerificationError] = useState("");
	const [submitError, setSubmitError] = useState("");
	const [invalidCode, setInvalidCode] = useState(false);
	const verifying = useRef(false);

	const {
		register: registerField,
		handleSubmit,
		getValues,
		formState: { errors },
	} = useForm<RegisterFormData>({
		resolver: zodResolver(registerSchema),
		defaultValues: { email: email ?? "", username: "", password: "", confirmPassword: "" },
	});

	const registerMutation = useRegister();
	const verifyMutation = useVerifyEmail();

	// 步骤 1：提交注册
	const onSubmitRegister = handleSubmit((data) => {
		setSubmitError("");
		registerMutation.mutate(
			{
				email: data.email,
				username: data.username,
				password: data.password,
				registration_token: registrationToken,
				invite_token: submittedInvite,
			},
			{
				onSuccess: ({ registration_token }) => {
					if (registration_token) setRegistrationToken(registration_token);
					setRegisteredEmail(data.email);
					setCode("");
					setVerificationError("");
				},
				onError: (err) => {
					const msg =
						err instanceof ApiError
							? err.message || "注册失败，请稍后重试"
							: err.message || "注册失败";
					setSubmitError(msg);
				},
			},
		);
	});

	const submitVerify = (codeValue: string) => {
		if (!registeredEmail || codeValue.length !== 6 || verifying.current) return;
		verifying.current = true;
		setVerificationError("");
		setInvalidCode(false);
		verifyMutation.mutate(
			{ email: registeredEmail, code: codeValue },
			{
				onSuccess: () => {
					forgetInvite();
					toast.success("邮箱验证成功，请登录");
					navigate({
						to: "/login",
						replace: true,
						search: { email: registeredEmail, ...(redirect ? { redirect } : {}) },
					});
				},
				onError: (err) => {
					const message = err.message || "验证失败，请稍后重试";
					setVerificationError(message);
					// 此端点仅在验证码不匹配时返回 UNAUTHORIZED，网络与服务异常保留已填验证码。
					setInvalidCode(err instanceof ApiError && err.code === "UNAUTHORIZED");
				},
				onSettled: () => {
					verifying.current = false;
				},
			},
		);
	};

	const handleCodeChange = (value: string) => {
		setCode(value);
		setInvalidCode(false);
		if (value) setVerificationError("");
	};

	// 重发验证码（重新调 register，后端会覆盖旧码）。
	// 返回 false 表示未生效（ResendButton 不进入冷却），让用户能立即修正后重试。
	const handleResend = async (): Promise<boolean> => {
		const values = getValues();
		if (!registeredEmail) return false;
		setSubmitError("");
		try {
			const { registration_token } = await registerMutation.mutateAsync({
				email: registeredEmail,
				username: values.username,
				password: values.password,
				registration_token: registrationToken,
				invite_token: submittedInvite,
			});
			if (registration_token) setRegistrationToken(registration_token);
			setCode("");
			setInvalidCode(false);
			setVerificationError("");
			toast.success("验证码已重新发送");
			return true;
		} catch (err) {
			const msg = err instanceof ApiError ? err.message : "重发失败";
			setSubmitError(msg);
			return false;
		}
	};

	return (
		<AuthPageLayout
			title={registeredEmail ? "检查收件箱" : "注册"}
			description={
				registeredEmail ? (
					<>
						请输入发往{" "}
						<span className="break-all font-medium text-foreground">
							{registeredEmail}
						</span>{" "}
						的六位号码。
					</>
				) : (
					"填写邮箱、用户名和密码，再验证邮箱。"
				)
			}
		>
			{registeredEmail ? (
				<div className="space-y-5">
					<Field
						label="邮箱验证码"
						error={verificationError}
						checking={verifyMutation.isPending ? "正在验证…" : undefined}
					>
						<InputOTP
							name="code"
							value={code}
							onChange={handleCodeChange}
							onComplete={submitVerify}
							invalid={invalidCode && !verifyMutation.isPending}
							valid={verifyMutation.isSuccess}
							required
							disabled={verifyMutation.isPending || registerMutation.isPending}
						/>
					</Field>
					{verificationError && !invalidCode && code.length === 6 ? (
						<Button
							onClick={() => submitVerify(code)}
							disabled={verifyMutation.isPending}
						>
							重新验证
						</Button>
					) : null}
					{submitError ? (
						<p role="alert" className="text-sm text-destructive">
							{submitError}
						</p>
					) : null}
					<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
						<ResendButton
							onResend={handleResend}
							resetKey={registeredEmail}
							disabled={verifyMutation.isPending || !csrfToken}
						/>
						{registrationToken ? (
							<Button
								variant="ghost"
								disabled={verifyMutation.isPending || registerMutation.isPending}
								onClick={() => {
									setRegisteredEmail(null);
									setCode("");
									setVerificationError("");
									setInvalidCode(false);
									setSubmitError("");
								}}
							>
								更改邮箱
							</Button>
						) : null}
					</div>
				</div>
			) : (
				<div className="space-y-4">
					<InviteNotice
						valid={inviteValid}
						role={invitePreview.data?.role}
						reason={inviteReason}
						inviteOnly={inviteOnly}
						hasInvite={!!inviteToken}
						checkFailed={inviteCheckFailed}
						onRetry={() => void invitePreview.refetch()}
					/>
					{registrationClosed ? null : (
						<form onSubmit={onSubmitRegister} className="space-y-2">
							<Field label="邮箱" error={errors.email?.message}>
								<Input
									type="email"
									autoComplete="email"
									{...registerField("email")}
								/>
							</Field>
							<Field label="用户名" error={errors.username?.message}>
								<Input autoComplete="username" {...registerField("username")} />
							</Field>
							<Field label="密码" error={errors.password?.message}>
								<Input
									type="password"
									passwordToggle
									autoComplete="new-password"
									{...registerField("password")}
								/>
							</Field>
							<Field label="确认密码" error={errors.confirmPassword?.message}>
								<Input
									type="password"
									passwordToggle
									autoComplete="new-password"
									{...registerField("confirmPassword")}
								/>
							</Field>
							{submitError ? (
								<p role="alert" className="text-sm text-destructive">
									{submitError}
								</p>
							) : null}
							<Button
								variant="primary"
								size="lg"
								type="submit"
								className="w-full"
								disabled={
									registerMutation.isPending || !csrfToken || checkingInvite
								}
							>
								{registerMutation.isPending
									? "正在发送验证码…"
									: checkingInvite
										? "正在核对邀请链接…"
										: "注册"}
							</Button>
						</form>
					)}
				</div>
			)}
			<p className="text-center text-sm text-muted-foreground">
				已有账号？{" "}
				<Link
					to="/login"
					search={{ redirect, email: registeredEmail ?? email }}
					className="font-semibold text-primary hover:underline"
				>
					去登录
				</Link>
			</p>
		</AuthPageLayout>
	);
}

/**
 * 注册表单上方的邀请提示：有效邀请说明注册后的角色；失效邀请写明原因；
 * 仅限邀请且没有邀请时说明怎么注册。普通开放注册不显示。
 */
function InviteNotice({
	valid,
	role,
	reason,
	inviteOnly,
	hasInvite,
	checkFailed,
	onRetry,
}: {
	valid: boolean;
	role?: string;
	reason?: string;
	inviteOnly: boolean;
	hasInvite: boolean;
	checkFailed: boolean;
	onRetry: () => void;
}) {
	if (valid) {
		return (
			<Alert
				tone="success"
				compact
				title={`你正在通过邀请链接注册，验证邮箱后身份是${inviteRoleLabel(role)}`}
			/>
		);
	}
	if (reason) {
		return (
			<Alert
				tone={inviteOnly ? "danger" : "warning"}
				title={`${reason}，不能用它注册`}
				description={
					inviteOnly ? "请向站长要一个新的邀请链接。" : "你仍可以直接注册，注册后是读者。"
				}
			/>
		);
	}
	if (checkFailed) {
		return (
			<Alert
				tone="warning"
				title="暂时没能核对这个邀请链接"
				description="可以重试；直接注册时也会带上邀请，由服务器再核对一次。"
				action={{ label: "重试", onClick: onRetry }}
			/>
		);
	}
	if (inviteOnly && !hasInvite) {
		return (
			<Alert
				tone="info"
				title="本站目前仅限邀请注册"
				description="请使用站长发给你的邀请链接打开注册页。"
			/>
		);
	}
	return null;
}
