import { cn } from "cn";
import { SearchIcon, XIcon } from "lucide-react";
import { type ComponentProps, useRef } from "react";
import { WaterButton } from "../water-button";

export interface WaterSearchProps
	extends Omit<ComponentProps<"input">, "type" | "value" | "defaultValue"> {
	value: string;
	onValueChange: (value: string) => void;
	/** 清空按钮的名称，默认「清空搜索」。 */
	clearLabel?: string;
}

/** 新外观的搜索框，有字时出现清空按钮。`className` 与 `style` 落在外框，其余属性和 `ref` 落在输入框。 */
export function WaterSearch({
	value,
	onValueChange,
	clearLabel = "清空搜索",
	className,
	style,
	onChange,
	disabled,
	readOnly,
	ref,
	...props
}: WaterSearchProps) {
	const inputRef = useRef<HTMLInputElement | null>(null);
	return (
		<div data-slot="water-search" className={cn("v-water-search", className)} style={style}>
			<SearchIcon aria-hidden="true" className="v-water-search__icon" />
			<input
				autoComplete="off"
				{...props}
				ref={(node) => {
					inputRef.current = node;
					if (typeof ref === "function") return ref(node);
					if (ref) ref.current = node;
				}}
				type="search"
				value={value}
				disabled={disabled}
				readOnly={readOnly}
				className="v-water-search__input"
				onChange={(event) => {
					onChange?.(event);
					onValueChange(event.target.value);
				}}
			/>
			{value && !disabled && !readOnly && (
				<WaterButton
					iconOnly
					size="sm"
					variant="ghost"
					aria-label={clearLabel}
					className="v-water-search__clear"
					onClick={() => {
						onValueChange("");
						// 按钮随即消失，焦点留在输入框里可以接着打字
						inputRef.current?.focus();
					}}
				>
					<XIcon aria-hidden="true" />
				</WaterButton>
			)}
		</div>
	);
}
