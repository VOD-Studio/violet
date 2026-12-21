import { Field, SwitchWithState } from "@shared/ui/settings-form";
import { NumberInput } from "@violet/ui";
import { createContext, type ReactNode, useContext, useId, useState } from "react";

/** 字段展示上下文不决定表单结构或字段类型。 */
export interface RuntimeFieldState {
	disabled: boolean;
	sources: Record<string, string>;
	saved: Record<string, unknown>;
	effective: Record<string, unknown>;
	error: (name: string) => string | undefined;
}
export const RuntimeFieldContext = createContext<RuntimeFieldState>({
	disabled: true,
	sources: {},
	saved: {},
	effective: {},
	error: () => undefined,
});

interface PolicyFieldProps {
	name: string;
	label: string;
	help: string;
	children: (id: string, state: RuntimeFieldState) => ReactNode;
}

function displayValue(value: unknown) {
	if (typeof value === "boolean") return value ? "开启" : "关闭";
	if (Array.isArray(value)) return value.length ? value.join("、") : "无";
	return value === undefined ? "—" : String(value);
}

const SOURCE_LABELS: Record<string, string> = {
	override: "站点覆盖",
	deployment: "部署默认",
	application: "应用默认",
};

/**
 * 运行参数的一行：标签下写这一项管什么；控件下只在需要时说话——
 * 实例实际在用的值和保存值不同，或这一项还在用部署 / 应用默认值。校验出错时同一位置让位给错误。
 */
export function PolicyField({ name, label, help, children }: PolicyFieldProps) {
	const id = useId();
	const state = useContext(RuntimeFieldContext);
	const error = state.error(name);
	const source = state.sources[name];
	const saved = state.saved[name];
	const effective = state.effective[name];
	const differs = JSON.stringify(saved) !== JSON.stringify(effective);
	const hint = differs
		? `这台实例还在用 ${displayValue(effective)}，保存值是 ${displayValue(saved)}`
		: source && source !== "override"
			? `用的是${SOURCE_LABELS[source] ?? source}`
			: undefined;
	return (
		<Field label={label} htmlFor={id} description={help} error={error} hint={hint}>
			{children(id, state)}
		</Field>
	);
}

interface PolicyNumberProps {
	name: string;
	label: string;
	help: string;
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	/** 标签单位是「字节」时按哪个单位填写；保存值不是整数倍时退回按字节 */
	byteUnit?: "KB" | "MB";
}
const BYTE_UNITS = { KB: 1024, MB: 1024 * 1024 } as const;

/**
 * 把「内存上限（MiB）」拆成标签「内存上限」与单位「MiB」。
 * 字节类按 `byteUnit` 换算；保存值在该单位下不是整数时退回按字节填，避免失焦取整改掉原值。
 */
function splitUnit(
	label: string,
	value: number,
	byteUnit: keyof typeof BYTE_UNITS,
): { text: string; unit?: string; scale: number } {
	const match = /^(.*)（(.+)）$/.exec(label);
	if (!match) return { text: label, scale: 1 };
	const [, text, unit] = match;
	if (unit !== "字节") return { text, unit, scale: 1 };
	const scale = BYTE_UNITS[byteUnit];
	return Number.isFinite(value) && Number.isInteger(value / scale)
		? { text, unit: byteUnit, scale }
		: { text, unit: "字节", scale: 1 };
}

export function PolicyNumber({
	name,
	label,
	help,
	value,
	onChange,
	min = 1,
	max,
	step = 1,
	byteUnit = "MB",
}: PolicyNumberProps) {
	// 单位在首次渲染时定下，编辑中不随值来回切换
	const [{ text, unit, scale }] = useState(() => splitUnit(label, value, byteUnit));
	const shown = Number.isFinite(value) ? value / scale : "";
	return (
		<PolicyField name={name} label={text} help={help}>
			{(id, state) => (
				<NumberInput
					id={id}
					name={name}
					min={Math.ceil(min / scale)}
					max={max === undefined ? undefined : Math.floor(max / scale)}
					step={step}
					trailing={unit}
					required
					value={shown}
					disabled={state.disabled}
					onChange={(event) =>
						onChange(
							event.target.value === ""
								? Number.NaN
								: Math.round(Number(event.target.value) * scale),
						)
					}
				/>
			)}
		</PolicyField>
	);
}

interface PolicySwitchProps {
	name: string;
	label: string;
	help: string;
	value: boolean;
	onChange: (value: boolean) => void;
}
export function PolicySwitch({ name, label, help, value, onChange }: PolicySwitchProps) {
	return (
		<PolicyField name={name} label={label} help={help}>
			{(id, state) => (
				<SwitchWithState
					id={id}
					checked={value}
					disabled={state.disabled}
					onCheckedChange={onChange}
				/>
			)}
		</PolicyField>
	);
}
