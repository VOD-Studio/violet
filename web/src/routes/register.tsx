import { useRegister, useVerifyEmail } from "@features/auth/api/mutations";
import { useCsrfToken, useInvitePreview } from "@features/auth/api/queries";
import { useFinishLogin } from "@features/auth/hooks/use-finish-login";
import { parseAuthEntrySearch } from "@features/auth/lib/auth-entry-search";
import { inviteRoleLabel } from "@features/auth/lib/invite-role";
import { forgetInvite, pendingInvite, rememberInvite } from "@features/auth/lib/pending-invite";
import { type RegisterFormData, registerSchema } from "@features/auth/model/schemas";
import { AuthPageLayout } from "@features/auth/ui/AuthPageLayout";
import {
	AuthClosed,
	AuthExits,
	AuthFailure,
	AuthNote,
	AuthSubmit,
} from "@features/auth/ui/AuthParts";
import { OAuthEntry } from "@features/auth/ui/OAuthEntry";
import { useSettings } from "@features/settings/api/queries";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@shared/api/error";
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
	InputOTP,
	ResendButton,
	WaterButton,
	WaterField,
	WaterInput,
	WaterPassword,
} from "@violet/ui";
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
	const finishLogin = useFinishLogin(redirect);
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

	if (registeredEmail) {
		return (
			<AuthPageLayout title="看一眼邮箱" description={`6 位数发到了 ${registeredEmail}。`}>
				<WaterField
					label="邮箱里的 6 位数"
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
				</WaterField>
				{verificationError && !invalidCode && code.length === 6 && (
					<WaterButton
						className="mt-2"
						onClick={() => submitVerify(code)}
						disabled={verifyMutation.isPending}
					>
						再验证一次
					</WaterButton>
				)}
				<AuthFailure>{submitError}</AuthFailure>
				<AuthExits>
					{registrationToken && (
						<button
							type="button"
							disabled={verifyMutation.isPending || registerMutation.isPending}
							onClick={() => {
								setRegisteredEmail(null);
								setCode("");
								setVerificationError("");
								setInvalidCode(false);
								setSubmitError("");
							}}
						>
							换个邮箱
						</button>
					)}
					<ResendButton
						label="再发一次"
						onResend={handleResend}
						resetKey={registeredEmail}
						disabled={verifyMutation.isPending || !csrfToken}
					/>
				</AuthExits>
			</AuthPageLayout>
		);
	}

	const loginLink = (
		<Link to="/login" search={{ redirect, email }}>
			已经有账号，去登录
		</Link>
	);

	if (registrationClosed) {
		return (
			<AuthPageLayout
				title="现在不开放注册"
				description="这阵子只收邀请来的人。没有账号也能看所有公开的内容。"
			>
				<AuthClosed alert={!!inviteReason} exit={loginLink}>
					{inviteReason
						? `${inviteReason}，不能用它注册了。找站长要一个新的。`
						: "手上有邀请链接的话，从链接点进来就能注册。"}
				</AuthClosed>
			</AuthPageLayout>
		);
	}

	return (
		<AuthPageLayout title="第一次来" description="评论、批注和聊天需要一个账号。">
			<InviteNotice
				valid={inviteValid}
				role={invitePreview.data?.role}
				reason={inviteReason}
				checkFailed={inviteCheckFailed}
				onRetry={() => void invitePreview.refetch()}
			/>
			<OAuthEntry
				csrfToken={csrfToken}
				redirectTo={redirect}
				disabled={registerMutation.isPending || checkingInvite}
				or="或者用邮箱"
				onSuccess={finishLogin}
				onError={setSubmitError}
			/>
			<form onSubmit={onSubmitRegister} noValidate>
				<WaterField label="邮箱" error={errors.email?.message}>
					<WaterInput
						type="email"
						controlSize="lg"
						autoComplete="email"
						{...registerField("email")}
					/>
				</WaterField>
				<WaterField
					label="用户名"
					hint="字母、数字、下划线和连字符，别人用它提到你"
					error={errors.username?.message}
				>
					<WaterInput
						controlSize="lg"
						autoComplete="username"
						autoCapitalize="off"
						maxLength={32}
						{...registerField("username")}
					/>
				</WaterField>
				<WaterField label="密码" hint="至少 8 位" error={errors.password?.message}>
					<WaterPassword
						controlSize="lg"
						autoComplete="new-password"
						{...registerField("password")}
					/>
				</WaterField>
				<WaterField label="再写一遍密码" error={errors.confirmPassword?.message}>
					<WaterPassword
						controlSize="lg"
						autoComplete="new-password"
						{...registerField("confirmPassword")}
					/>
				</WaterField>
				<AuthFailure>{submitError}</AuthFailure>
				<AuthSubmit
					disabled={!csrfToken || checkingInvite}
					loading={registerMutation.isPending}
				>
					{checkingInvite ? "正在核对邀请…" : "下一步"}
				</AuthSubmit>
			</form>
			<AuthExits>{loginLink}</AuthExits>
		</AuthPageLayout>
	);
}

/** 表单上面那句关于邀请的话：有效时说明身份，失效时说明原因，没核对成可以重试。 */
function InviteNotice({
	valid,
	role,
	reason,
	checkFailed,
	onRetry,
}: {
	valid: boolean;
	role?: string;
	reason?: string;
	checkFailed: boolean;
	onRetry: () => void;
}) {
	if (valid) {
		return (
			<AuthNote role="status">
				{`你是被邀请来的，验证邮箱后身份是${inviteRoleLabel(role)}。`}
			</AuthNote>
		);
	}
	if (reason) {
		return (
			<AuthNote role="alert">
				{`${reason}，不能用它注册。`}
				<p>你仍可以直接注册，注册后是读者。</p>
			</AuthNote>
		);
	}
	if (checkFailed) {
		return (
			<AuthNote role="alert">
				这个邀请暂时没能核对。
				<p>直接注册也会带上它，由服务器再核对一次。</p>
				<WaterButton variant="soft" size="sm" onClick={onRetry}>
					再核对一次
				</WaterButton>
			</AuthNote>
		);
	}
	return null;
}
