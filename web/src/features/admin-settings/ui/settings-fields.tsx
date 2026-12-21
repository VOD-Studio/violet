import { Label, Switch, Field as UiField } from "@violet/ui";
import { type ComponentProps, type ReactElement, type ReactNode, useId } from "react";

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
 * 和其它表单项同一套横排：标签在左列，开关在控件列开头，挨着标签而不是被推到行尾；
 * 开关后面跟一句当前状态，说明写在 hint 里。窄容器下与其它项一起回到纵向。
 */
export function SwitchField({
	label,
	hint,
	checked,
	onCheckedChange,
	onText = "开启",
	offText = "关闭",
}: {
	label: string;
	hint?: string;
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
	/** 开着时开关后的文字 */
	onText?: string;
	/** 关着时开关后的文字 */
	offText?: string;
}) {
	return (
		<Field label={label} hint={hint}>
			<SwitchWithState
				checked={checked}
				onCheckedChange={onCheckedChange}
				onText={onText}
				offText={offText}
			/>
		</Field>
	);
}

/** 开关加一句状态；id 与 aria-* 由外层 Field 注入到开关本身。 */
function SwitchWithState({
	checked,
	onCheckedChange,
	onText,
	offText,
	...wired
}: {
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
	onText: string;
	offText: string;
} & ComponentProps<typeof Switch>) {
	return (
		<span className="inline-flex h-9 items-center gap-2.5">
			<Switch {...wired} checked={checked} onCheckedChange={onCheckedChange} />
			<span aria-hidden="true" className="text-sm text-muted-foreground">
				{checked ? onText : offText}
			</span>
		</span>
	);
}

/**
 * SettingsSection - 设置页里的一节：小标题加一条细线，下面是这一节的表单项。
 */
export function SettingsSection({
	title,
	note,
	children,
}: {
	title: string;
	/** 标题后的一句补充，比如「只在页脚显示」 */
	note?: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-4">
			<h2 className="border-b border-edge-hairline pb-2.5 text-base font-semibold">
				{title}
				{note ? (
					<span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>
				) : null}
			</h2>
			{children}
		</section>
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
