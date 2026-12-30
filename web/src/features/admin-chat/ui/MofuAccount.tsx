import { AvatarPicker } from "@entities/media/ui/AvatarPicker";
import { SpringHeight } from "@shared/ui/spring-height";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import { type FormEvent, useState } from "react";
import { type MofuBotAccountInfo, useUpdateMofuBotAccount } from "../api/mofubot";
import { AdminField } from "./AdminField";
import { SHEET } from "./ChatAdminPage";
import { CopyLine } from "./CopyLine";

const NAME_MAX = 32;
const DESCRIPTION_MAX = 80;

export interface MofuAccountProps {
	account: MofuBotAccountInfo;
	/** 正在改的名字，预览跟着换。 */
	name: string;
	onNameChange: (name: string) => void;
}

/** Mofu 在站里的资料。头像选好就存，文字改过以后出现保存。 */
export function MofuAccount({ account, name, onNameChange }: MofuAccountProps) {
	const [description, setDescription] = useState(account.description);
	const [errors, setErrors] = useState<{ name?: string; description?: string }>({});
	const update = useUpdateMofuBotAccount();
	const changed = name !== account.name || description !== account.description;

	const submit = (event: FormEvent) => {
		event.preventDefault();
		const nextName = name.trim();
		const about = description.trim();
		const next = !nextName
			? { name: "昵称不能空着" }
			: [...nextName].length > NAME_MAX
				? { name: `昵称最多 ${NAME_MAX} 字` }
				: [...about].length > DESCRIPTION_MAX
					? { description: `简介最多 ${DESCRIPTION_MAX} 字` }
					: null;
		setErrors(next ?? {});
		if (next || !changed || update.isPending) return;
		update.mutate(
			{ name: nextName, description: about },
			{
				onSuccess: (saved) => {
					onNameChange(saved.name);
					setDescription(saved.description);
				},
			},
		);
	};

	return (
		<form aria-label="资料" className={cn(SHEET, "p-4 md:px-5.5 md:py-5")} onSubmit={submit}>
			<h2 className="mb-3 text-[17px] font-bold">资料</h2>
			<div className="flex items-center gap-4.5">
				<AvatarPicker
					value={account.avatar_url}
					alt={account.name}
					pickerTitle={`给 ${account.name} 换头像`}
					disabled={update.isPending}
					onChange={(file) => update.mutate({ avatar_id: file?.id ?? "" })}
				/>
				<div className="min-w-0 flex-1">
					<AdminField
						label="昵称"
						value={name}
						max={NAME_MAX}
						error={errors.name}
						onChange={(value) => {
							onNameChange(value);
							setErrors({});
						}}
					/>
				</div>
			</div>
			<AdminField
				label="简介"
				note="显示在会话资料里"
				value={description}
				max={DESCRIPTION_MAX}
				error={errors.description}
				onChange={(value) => {
					setDescription(value);
					setErrors({});
				}}
			/>
			{account.federation_address && (
				<>
					<p className="px-1 pb-1.75 text-sm">
						<b className="mr-2 font-semibold">跨站地址</b>
						<span className="text-[13px] text-muted-foreground">
							别的站点用它来邀请
						</span>
					</p>
					<CopyLine label="复制跨站地址" value={account.federation_address} />
				</>
			)}
			<SpringHeight>
				{changed && (
					<div className="flex animate-in justify-end gap-2 pt-3.5 fade-in motion-reduce:animate-none">
						<WaterButton
							size="sm"
							variant="soft"
							disabled={update.isPending}
							onClick={() => {
								onNameChange(account.name);
								setDescription(account.description);
								setErrors({});
							}}
						>
							不改了
						</WaterButton>
						<WaterButton size="sm" type="submit" loading={update.isPending}>
							保存
						</WaterButton>
					</div>
				)}
			</SpringHeight>
		</form>
	);
}
