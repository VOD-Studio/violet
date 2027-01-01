import { useCsrfToken } from "@features/auth/api/queries";
import {
	Avatar,
	focusField,
	ResendButton,
	WaterButton,
	WaterField,
	WaterInput,
	type WaterInputProps,
} from "@violet/ui";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useApplyFriendLink } from "../api/queries";
import {
	type ApplicationErrors,
	type ApplicationField,
	urlError,
	validateApplication,
} from "../lib/validate-application";
import type { FriendLinkForm } from "../model/application-form";
import styles from "./Friends.module.css";
import { useApplicationVerification } from "./use-application-verification";

/** 申请的账号；没登录时要留邮箱并验证。 */
export interface Applicant {
	username: string;
	avatar?: string;
}

export interface ApplyFormProps {
	form: FriendLinkForm;
	onFormChange: (form: FriendLinkForm) => void;
	applicant?: Applicant;
	onSent: () => void;
}

interface Row extends Pick<WaterInputProps, "maxLength" | "type" | "autoComplete" | "inputMode"> {
	label: string;
	hint?: string;
}

const ROWS: Record<Exclude<keyof FriendLinkForm, "contact_email">, Row> = {
	name: { label: "站名", maxLength: 30, autoComplete: "off" },
	url: { label: "地址", inputMode: "url", autoComplete: "url" },
	description: { label: "一句话简介", maxLength: 80, hint: "最多 80 个字" },
	avatar_url: { label: "头像地址", inputMode: "url" },
	rss_url: {
		label: "RSS 地址",
		inputMode: "url",
		maxLength: 2048,
		hint: "填了就能显示你最近写的",
	},
	owner_name: { label: "怎么称呼你" },
	linkback_url: { label: "放了友链的那一页", inputMode: "url" },
};

/** 申请表。登录的人用账号邮箱，其他人要先证明邮箱是自己的。 */
export function ApplyForm({ form, onFormChange, applicant, onSent }: ApplyFormProps) {
	const [errors, setErrors] = useState<ApplicationErrors>({});
	const [failure, setFailure] = useState("");
	const apply = useApplyFriendLink();
	const prefix = useId();
	useCsrfToken({ enabled: true });

	const setError = (key: ApplicationField, message: string | undefined) =>
		setErrors((current) => ({ ...current, [key]: message }));
	const set = (key: keyof FriendLinkForm, value: string) => {
		setFailure("");
		setError(key, undefined);
		onFormChange({ ...form, [key]: value });
	};
	const verification = useApplicationVerification(form.contact_email, (email) =>
		set("contact_email", email),
	);

	// 提交时整张表停用，要等它恢复了光标才放得回去
	const rejected = verification.invalid && !apply.isPending;
	useEffect(() => {
		if (rejected) focusField(`${prefix}code`);
	}, [rejected, prefix]);

	const submit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (apply.isPending) return;
		const found = validateApplication(form, applicant ? undefined : verification.code);
		setErrors(found);
		const [first] = Object.keys(found);
		if (first) {
			focusField(`${prefix}${first}`);
			return;
		}
		setFailure("");
		apply.mutate(
			{
				name: form.name.trim(),
				url: form.url.trim(),
				avatar_url: form.avatar_url.trim(),
				description: form.description.trim(),
				rss_url: form.rss_url.trim(),
				owner_name: form.owner_name.trim(),
				linkback_url: form.linkback_url.trim(),
				contact_email: applicant ? "" : form.contact_email.trim(),
				code: applicant ? undefined : verification.code,
			},
			{
				onSuccess: onSent,
				onError: (reason) => {
					if (!verification.onReject(reason))
						setFailure(reason.message || "没送出去，再试一次");
				},
			},
		);
	};

	const row = (key: keyof typeof ROWS) => {
		const { label, hint, ...input } = ROWS[key];
		const isUrl = input.inputMode === "url";
		return (
			<WaterField label={label} hint={hint} error={errors[key]}>
				<WaterInput
					{...input}
					id={`${prefix}${key}`}
					name={key}
					controlSize="lg"
					placeholder={isUrl ? "https://" : undefined}
					value={form[key]}
					onChange={(event) => set(key, event.target.value)}
					onBlur={isUrl ? () => setError(key, urlError(form[key])) : undefined}
				/>
			</WaterField>
		);
	};

	return (
		<form aria-labelledby={`${prefix}title`} noValidate onSubmit={submit}>
			<h2 id={`${prefix}title`}>说说你的站</h2>
			{applicant && (
				<p className={styles.applicant}>
					<Avatar src={applicant.avatar} name={applicant.username} alt="" size={32} />以 @
					{applicant.username} 的账号申请
				</p>
			)}
			<fieldset disabled={apply.isPending} className={styles.fields}>
				<legend className="sr-only">站点信息</legend>
				{row("name")}
				{row("url")}
				<div className={styles.wide}>{row("description")}</div>
				{row("avatar_url")}
				{row("rss_url")}
				{row("owner_name")}
				{row("linkback_url")}
				{!applicant && (
					<>
						<WaterField
							label="邮箱"
							hint="只用来联系你，不会公开"
							error={errors.contact_email}
						>
							<WaterInput
								id={`${prefix}contact_email`}
								name="contact_email"
								type="email"
								autoComplete="email"
								controlSize="lg"
								value={form.contact_email}
								onChange={(event) => verification.changeEmail(event.target.value)}
							/>
						</WaterField>
						<WaterField
							label="邮箱里的 6 位数"
							hint={verification.sent ? "发过去了，去邮箱看看" : undefined}
							error={verification.error || errors.code}
						>
							<WaterInput
								id={`${prefix}code`}
								name="code"
								inputMode="numeric"
								maxLength={6}
								autoComplete="one-time-code"
								controlSize="lg"
								className={styles.code}
								value={verification.code}
								onChange={(event) => {
									setError("code", undefined);
									verification.onChange(event.target.value.replace(/\D/g, ""));
								}}
								end={
									<ResendButton
										label={verification.sent ? "再发一次" : "发给我"}
										resetKey={form.contact_email}
										onResend={() => {
											if (/^\S+@\S+\.\S+$/.test(form.contact_email.trim()))
												return verification.onResend();
											setError("contact_email", "邮箱不对");
											focusField(`${prefix}contact_email`);
											return false;
										}}
										className={styles.send}
									/>
								}
							/>
						</WaterField>
					</>
				)}
			</fieldset>
			{failure && (
				<p role="alert" className={styles.failure}>
					{failure}
				</p>
			)}
			<WaterButton type="submit" loading={apply.isPending}>
				送出申请
			</WaterButton>
		</form>
	);
}
