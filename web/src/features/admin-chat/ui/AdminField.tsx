import { type SpringOptions, springSet, springTo } from "@shared/lib/spring";
import { WaterInput, WaterTextarea } from "@violet/ui";
import { cn } from "cn";
import { useId, useLayoutEffect, useRef } from "react";

const SHAKE: SpringOptions = { stiffness: 900, damping: 14 };

export interface AdminFieldProps {
	label: string;
	/** 写在名称后面的一句说明。 */
	note?: string;
	value: string;
	/** 给出时右上角写着还能写多少，超了变红。 */
	max?: number;
	placeholder?: string;
	error?: string;
	multiline?: boolean;
	readOnly?: boolean;
	/** 一出现就把光标放进来，不带着页面滚动。 */
	autoFocus?: boolean;
	/** 输入框的底色，放在浅底上时换成白的。 */
	className?: string;
	onChange: (value: string) => void;
}

/** 后台表单里的一项。出错时写在下面，轻轻晃一下并把光标放回去。 */
export function AdminField({
	label,
	note,
	value,
	max,
	placeholder,
	error,
	multiline = false,
	readOnly = false,
	autoFocus = false,
	className,
	onChange,
}: AdminFieldProps) {
	const id = useId();
	const ref = useRef<HTMLDivElement>(null);
	const length = [...value].length;

	useLayoutEffect(() => {
		if (!autoFocus) return;
		ref.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
	}, [autoFocus]);

	useLayoutEffect(() => {
		const field = ref.current;
		if (!error || !field) return;
		field.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
		const target = {
			x: 9,
			paint() {
				field.style.transform =
					Math.abs(target.x) < 0.1 ? "" : `translateX(${target.x.toFixed(1)}px)`;
			},
		};
		target.paint();
		springTo(target, "x", 0, SHAKE);
		return () => springSet(target, "x", 0);
	}, [error]);

	const control = {
		id,
		value,
		placeholder,
		"aria-invalid": error ? (true as const) : undefined,
		"aria-describedby":
			[note && `${id}-note`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
		className,
	};
	return (
		<div ref={ref} className="mb-3.5">
			<div className="flex items-baseline gap-2 px-1 pb-1.75 text-sm">
				<label htmlFor={id} className="font-semibold">
					{label}
				</label>
				{note && (
					<span id={`${id}-note`} className="text-[13px] text-muted-foreground">
						{note}
					</span>
				)}
				{max !== undefined && (
					<span
						aria-hidden="true"
						className={cn(
							"ml-auto text-[13px] tabular-nums text-muted-foreground",
							length > max && "font-semibold text-(--destructive-text)",
						)}
					>
						{length}/{max}
					</span>
				)}
			</div>
			{readOnly ? (
				<output id={id} className="block px-1 pb-1 text-[15px] text-muted-foreground">
					{value}
				</output>
			) : multiline ? (
				<WaterTextarea
					{...control}
					rows={2}
					onChange={(event) => onChange(event.target.value)}
				/>
			) : (
				<WaterInput
					{...control}
					autoCapitalize="none"
					onChange={(event) => onChange(event.target.value)}
				/>
			)}
			{error && (
				<p
					id={`${id}-error`}
					role="alert"
					className="px-1 pt-1.5 text-[13px] text-(--destructive-text)"
				>
					{error}
				</p>
			)}
		</div>
	);
}
