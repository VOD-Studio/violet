import { useVerifyOAuth } from "@features/admin-settings/api/queries";
import type { OAuthProviderStatus } from "@features/admin-settings/model/types";
import { CopyableValue, Field, SettingsSection, SwitchField } from "@shared/ui/settings-form";
import { Button, Input, useFieldControl } from "@violet/ui";
import { useState } from "react";

/** 第三方登录一节的属性。 */
export interface OAuthProviderSectionProps {
	/** provider 展示名（Google / GitHub），小标题写成「{name} 登录」 */
	name: string;
	/** provider 标识（google/github），检测端点入参 */
	provider: string;
	/** 小标题后的一句补充 */
	note?: string;
	/** 开关的表单实时值；关着时只留开关这一行 */
	enabled: boolean;
	onEnabledChange: (v: boolean) => void;
	/** 服务端凭据状态；未配置时在 Client ID 下写原因 */
	status?: OAuthProviderStatus;
	/** 凭据获取入口（console/oauth apps），未配置时给出链接 */
	docsUrl?: string;
	/** Client ID 输入框的值与回调 */
	clientId: string;
	onClientIdChange: (value: string) => void;
	clientIdPlaceholder?: string;
	/** Client ID 一行的说明 */
	clientIdDescription?: string;
	/** Client Secret 一行；Google 只用 Client ID，不传 */
	secret?: { value: string; onChange: (value: string) => void };
	/** 要填到 provider 控制台的地址：一行只读、可复制 */
	callback: { label: string; description: string; value: string };
}

/**
 * 第三方登录的一节：启用开关、Client ID、Client Secret 与回调地址各占一行。
 *
 * 关着时只留开关。已配置时 Client ID 显示脱敏预览和「更换」，点了才换成输入框；
 * 输入框留空保存会保留原值。「检测」测的是已保存的凭据，所以只在没有改动时出现。
 */
export function OAuthProviderSection({
	name,
	provider,
	note,
	enabled,
	onEnabledChange,
	status,
	docsUrl,
	clientId,
	onClientIdChange,
	clientIdPlaceholder,
	clientIdDescription,
	secret,
	callback,
}: OAuthProviderSectionProps) {
	const verify = useVerifyOAuth();
	const [result, setResult] = useState<{ valid: boolean; detail: string } | null>(null);
	const [editing, setEditing] = useState(false);
	const configured = Boolean(status?.configured);
	const showInputs = editing || !configured;
	const untouched = !clientId.trim() && !secret?.value.trim();
	const keepHint = configured ? "留空保存会保留原来的值。" : undefined;

	const issue =
		status && !status.configured && status.issue ? (
			<>
				{status.issue}
				{docsUrl ? (
					<>
						，
						<a
							href={docsUrl}
							target="_blank"
							rel="noreferrer"
							className="underline underline-offset-2"
						>
							去获取
						</a>
					</>
				) : null}
			</>
		) : undefined;

	return (
		<SettingsSection title={`${name} 登录`} note={note}>
			<SwitchField
				label={`启用 ${name} 登录`}
				description={`登录页显示「用 ${name} 登录」按钮`}
				checked={enabled}
				onCheckedChange={onEnabledChange}
				extra={
					enabled && configured && untouched && !editing ? (
						<Button
							type="button"
							variant="secondary"
							size="sm"
							loading={verify.isPending}
							loadingText="检测中…"
							onClick={() => verify.mutate(provider, { onSuccess: setResult })}
						>
							检测
						</Button>
					) : null
				}
			/>
			{enabled && result ? (
				<p
					role="status"
					className={result.valid ? "text-sm text-success" : "text-sm text-warning"}
				>
					{result.detail}
				</p>
			) : null}
			{enabled ? (
				<>
					<Field
						label="Client ID"
						description={clientIdDescription}
						hint={showInputs ? keepHint : undefined}
						error={showInputs ? issue : undefined}
					>
						{showInputs ? (
							<Input
								placeholder={clientIdPlaceholder}
								value={clientId}
								onChange={(event) => onClientIdChange(event.target.value)}
								autoComplete="off"
								className="font-mono"
							/>
						) : (
							<PreviewWithChange
								value={status?.client_id_preview ?? ""}
								onChange={() => setEditing(true)}
							/>
						)}
					</Field>
					{secret ? (
						<Field
							label="Client Secret"
							description="不回显已保存的值"
							hint={showInputs ? keepHint : undefined}
						>
							{showInputs ? (
								<Input
									type="password"
									passwordToggle
									value={secret.value}
									onChange={(event) => secret.onChange(event.target.value)}
									autoComplete="new-password"
								/>
							) : (
								<PreviewWithChange
									value="••••••••"
									onChange={() => setEditing(true)}
								/>
							)}
						</Field>
					) : null}
					<Field label={callback.label} description={callback.description}>
						<CopyableValue value={callback.value} copyLabel={`复制${callback.label}`} />
					</Field>
				</>
			) : null}
		</SettingsSection>
	);
}

/** 已保存值的只读预览加「更换」；id 与 aria-* 由外层 Field 注入到只读框。 */
function PreviewWithChange({ value, onChange }: { value: string; onChange: () => void }) {
	const wiring = useFieldControl();
	return (
		<div className="flex items-center gap-2">
			<div className="min-w-0 flex-1">
				<Input {...wiring} readOnly value={value} className="font-mono" />
			</div>
			<Button type="button" variant="secondary" size="sm" onClick={onChange}>
				更换
			</Button>
		</div>
	);
}
