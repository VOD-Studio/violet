import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import { Field, SettingsSection, SwitchField } from "@shared/ui/settings-form";
import { Input, Skeleton } from "@violet/ui";
import { useMofuBotAccount, useUpdateMofuBotAccount } from "../api/queries";

/** 助手在群聊、评论和推文里使用的账号：头像、昵称、简介与是否参与聊天。 */
export function MofuBotAccount() {
	const { data: account, isError } = useMofuBotAccount();
	const update = useUpdateMofuBotAccount();
	if (isError) {
		return (
			<SettingsSection title="站内账号">
				<p className="text-sm text-destructive">读取账号资料失败，请刷新重试。</p>
			</SettingsSection>
		);
	}
	if (!account) {
		return (
			<SettingsSection title="站内账号">
				<Skeleton className="h-56 rounded-xl" />
			</SettingsSection>
		);
	}
	return (
		<SettingsSection title="站内账号" note={`@${account.username}`}>
			<Field label="头像">
				<AvatarPicker
					value={account.avatar_url}
					alt={account.name}
					sizeClassName="size-14"
					pickerTitle="选择助手的头像"
					disabled={update.isPending}
					onChange={(file) => update.mutate({ avatar_id: file?.id ?? "" })}
				/>
			</Field>
			<TextField
				label="昵称"
				value={account.name}
				maxLength={32}
				required
				onCommit={(name) => update.mutate({ name })}
			/>
			<TextField
				label="简介"
				description="显示在房间详情的「在场的角色」里"
				value={account.description}
				maxLength={80}
				onCommit={(description) => update.mutate({ description })}
			/>
			<SwitchField
				label="参与聊天"
				description="关闭后它不再接收和发送站内消息，历史消息仍会显示"
				checked={account.enabled}
				onCheckedChange={(enabled) => update.mutate({ enabled })}
			/>
			{account.federation_address && (
				<Field label="联邦地址" description="其他站点的房主用这个地址邀请它">
					<Input
						value={account.federation_address}
						readOnly
						copyable
						copyLabel="复制联邦地址"
					/>
				</Field>
			)}
		</SettingsSection>
	);
}

/** 离开输入框或按 Enter 时保存；Esc 和不允许的空值会恢复原文。 */
function TextField({
	label,
	description,
	value,
	maxLength,
	required = false,
	onCommit,
}: {
	label: string;
	description?: string;
	value: string;
	maxLength: number;
	required?: boolean;
	onCommit: (value: string) => void;
}) {
	return (
		<Field label={label} description={description}>
			<Input
				key={value}
				defaultValue={value}
				maxLength={maxLength}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === "Escape") event.currentTarget.value = value;
					if (event.key === "Escape" || event.key === "Enter") event.currentTarget.blur();
				}}
				onBlur={(event) => {
					const next = event.currentTarget.value.trim();
					if (next === value || (required && !next)) event.currentTarget.value = value;
					else onCommit(next);
				}}
			/>
		</Field>
	);
}
