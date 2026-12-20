import { Label, Switch, Field as UiField } from "@violet/ui";
import { type ComponentProps, type ReactElement, useId } from "react";

/**
 * Field - 设置页的「标签 + 控件」横排表单项
 *
 * 标签在左、控件在右；容器窄于 36rem（手机、分栏里的窄格）时由 @violet/ui 回到纵向。
 * `children` 必须是单个控件元素，由表单项自动接线 id 与 aria-*。
 */
export function Field(
	props: Pick<ComponentProps<typeof UiField>, "children" | "label" | "hint" | "error">,
) {
	return <UiField {...props} orientation="horizontal" />;
}

/**
 * SwitchField - 设置表单的「标签 + 开关」行
 *
 * 标签在左、开关在右的行布局，供各设置子页复用。
 */
export function SwitchField({
	label,
	checked,
	onCheckedChange,
}: {
	label: string;
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex items-center justify-between gap-4">
			<Label htmlFor={id}>{label}</Label>
			<Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
		</div>
	);
}

/**
 * CredentialField - 凭据输入：只显示是否已配置，不回显已保存的值。
 *
 * 输入框留空表示保留原值；勾选「清除」时保存为空。具体请求体由页面的 toRequest 组装。
 */
export function CredentialField({
	label,
	configured,
	hint,
	input,
	clear,
}: {
	label: string;
	configured: boolean;
	hint?: string;
	/** 新值输入框（type="password"） */
	input: ReactElement;
	/** 已配置时显示的「清除」开关 */
	clear?: { checked: boolean; onCheckedChange: (v: boolean) => void };
}) {
	const clearId = useId();
	const status = configured ? "已配置，出于安全不显示原值；留空保存会保留它。" : "未配置。";
	return (
		<div className="space-y-2">
			<Field label={label} hint={hint ? `${status}${hint}` : status}>
				{input}
			</Field>
			{configured && clear ? (
				<div className="flex items-center justify-end gap-2">
					<Label htmlFor={clearId} className="text-xs text-muted-foreground">
						保存时清除已配置的{label}
					</Label>
					<Switch
						id={clearId}
						checked={clear.checked}
						onCheckedChange={clear.onCheckedChange}
					/>
				</div>
			) : null}
		</div>
	);
}
