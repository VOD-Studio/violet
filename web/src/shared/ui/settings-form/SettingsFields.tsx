import { copyText } from "@shared/lib/clipboard";
import {
	Button,
	type FieldControlProps,
	Input,
	iconProps,
	Switch,
	Field as UiField,
	useFieldControl,
} from "@violet/ui";
import { Check, Copy } from "lucide-react";
import {
	type ComponentProps,
	cloneElement,
	type ReactElement,
	type ReactNode,
	useState,
} from "react";
import { toast } from "sonner";

/** 设置页表单项的属性：标签在左列，说明收进标签旁的提示图标，控件在右列。 */
export type SettingsFieldProps = Pick<
	ComponentProps<typeof UiField>,
	"children" | "label" | "description" | "hint" | "error" | "labelEnd" | "htmlFor"
>;

/**
 * 设置页的一行：左列是标签，`description` 收进标签旁的提示图标（悬停、聚焦或点一下显示），
 * 右列是控件，随输入变化的提示与错误在控件下面。页面上只留名称和控件，字段多也不铺满说明文字。
 *
 * 容器窄于 36rem（手机、分栏里的窄格）时由 @violet/ui 回到纵向。
 * `children` 是单个控件元素时由表单项自动接线 id 与 aria-*。
 */
export function Field({ description, ...props }: SettingsFieldProps) {
	return <UiField {...props} tip={description} orientation="horizontal" />;
}

/** 开关行的属性。 */
export interface SwitchFieldProps {
	label: string;
	/** 这一项管什么，收进标签旁的提示图标 */
	description?: string;
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
	/** 开着时开关后的文字 */
	onText?: string;
	/** 关着时开关后的文字 */
	offText?: string;
	/** 开关后再跟的操作，比如一个链接 */
	extra?: ReactNode;
}

/**
 * 设置页的开关行：开关在控件列开头，挨着标签；开关后跟一句当前状态。
 */
export function SwitchField({
	label,
	description,
	checked,
	onCheckedChange,
	onText = "开启",
	offText = "关闭",
	extra,
}: SwitchFieldProps) {
	return (
		<Field label={label} description={description}>
			<SwitchWithState
				checked={checked}
				onCheckedChange={onCheckedChange}
				onText={onText}
				offText={offText}
				extra={extra}
			/>
		</Field>
	);
}

/** 开关加一句状态；id 与 aria-* 由外层 Field 注入到开关本身。 */
export function SwitchWithState({
	checked,
	onCheckedChange,
	onText = "开启",
	offText = "关闭",
	extra,
	...wired
}: {
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
	onText?: string;
	offText?: string;
	extra?: ReactNode;
} & ComponentProps<typeof Switch>) {
	return (
		<span className="inline-flex h-9 items-center gap-2.5">
			<Switch {...wired} checked={checked} onCheckedChange={onCheckedChange} />
			<span aria-hidden="true" className="text-sm text-muted-foreground">
				{checked ? onText : offText}
			</span>
			{extra}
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
		<section className="space-y-1">
			<h2 className="mb-3 border-b border-edge-hairline pb-2.5 text-base font-semibold">
				{title}
				{note ? (
					<span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>
				) : null}
			</h2>
			{children}
		</section>
	);
}

/** 凭据行的属性。 */
export interface CredentialFieldProps {
	label: string;
	configured: boolean;
	/** 这一项管什么，收进标签旁的提示图标 */
	description?: string;
	/** 新值输入框（type="password"），由页面注册到表单 */
	input: ReactElement<ComponentProps<"input">>;
	/** 已配置时的「清除」：打开后保存为空 */
	clear?: { checked: boolean; onCheckedChange: (v: boolean) => void };
}

/**
 * CredentialField - 凭据行：已配置时只显示一串圆点和「更换」「清除」，不回显已保存的值。
 *
 * 点「更换」后换成输入框；输入框留空保存会保留原值。具体请求体由页面的 toRequest 组装。
 */
export function CredentialField({
	label,
	configured,
	description,
	input,
	clear,
}: CredentialFieldProps) {
	const [editing, setEditing] = useState(false);
	const clearing = Boolean(configured && clear?.checked);
	const hint = clearing
		? "保存后会清除这项凭据。"
		: configured && editing
			? "留空保存会保留原来的值。"
			: configured
				? "已配置，出于安全不显示原值。"
				: "未配置。";
	return (
		<Field label={label} description={description} hint={hint}>
			<CredentialControl
				label={label}
				showInput={(!configured || editing) && !clearing}
				input={input}
				configured={configured}
				onEdit={() => setEditing(true)}
				clear={clear}
			/>
		</Field>
	);
}

function CredentialControl({
	label,
	showInput,
	input,
	configured,
	onEdit,
	clear,
}: {
	label: string;
	showInput: boolean;
	input: CredentialFieldProps["input"];
	configured: boolean;
	onEdit: () => void;
	clear?: CredentialFieldProps["clear"];
}) {
	const wiring = useFieldControl();
	return (
		<div className="flex flex-wrap items-center gap-2">
			<div className="min-w-0 flex-1">
				{showInput ? (
					cloneElement(input, wiring)
				) : (
					<Input
						{...wiring}
						readOnly
						value={clear?.checked ? "保存时清除" : "••••••••"}
						className="font-mono"
					/>
				)}
			</div>
			{configured && !showInput && !clear?.checked ? (
				<Button type="button" variant="secondary" size="sm" onClick={onEdit}>
					更换
				</Button>
			) : null}
			{configured && clear ? (
				<Button
					type="button"
					variant="ghost"
					size="sm"
					aria-pressed={clear.checked}
					aria-label={clear.checked ? `撤销清除${label}` : `清除${label}`}
					onClick={() => clear.onCheckedChange(!clear.checked)}
				>
					{clear.checked ? "撤销清除" : "清除"}
				</Button>
			) : null}
		</div>
	);
}

/** 只读值加「复制」的属性。 */
export interface CopyableValueProps extends Partial<FieldControlProps> {
	value: string;
	/** 复制按钮的可访问名称，如「复制回调地址」 */
	copyLabel: string;
	/** 复制成功后的提示；不传就只改按钮文字 */
	copiedToast?: string;
}

/**
 * 只读值加「复制」：剪贴板 API 不可用（如 HTTP 页面）时退回 execCommand，仍失败就提示手动选中。
 * id 与 aria-* 由外层 Field 注入到只读框。
 */
export function CopyableValue({ value, copyLabel, copiedToast, ...wired }: CopyableValueProps) {
	const [copied, setCopied] = useState(false);
	const copy = async () => {
		if (await copyText(value)) {
			setCopied(true);
			if (copiedToast) toast.success(copiedToast);
			window.setTimeout(() => setCopied(false), 1500);
		} else {
			toast.error("复制失败，请手动选中后复制");
		}
	};
	return (
		<div className="flex items-center gap-2">
			<div className="min-w-0 flex-1">
				<Input
					{...wired}
					readOnly
					value={value}
					className="font-mono"
					onFocus={(event) => event.currentTarget.select()}
				/>
			</div>
			<Button
				type="button"
				variant="secondary"
				size="sm"
				aria-label={copyLabel}
				leftIcon={copied ? <Check {...iconProps(14)} /> : <Copy {...iconProps(14)} />}
				onClick={() => void copy()}
			>
				{copied ? "已复制" : "复制"}
			</Button>
		</div>
	);
}
