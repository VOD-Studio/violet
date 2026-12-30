import { WaterInput } from "@violet/ui";
import { useId } from "react";

const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** 跨站地址写成 名字@站点域名，本机地址可以带端口。 */
export const isRemoteAddress = (value: string) => ADDRESS.test(value.trim());

export interface RemoteAddressProps {
	value: string;
	error: string;
	onChange: (value: string) => void;
	onSubmit: () => void;
}

/** 填写别的站点上的朋友的地址。 */
export function RemoteAddress({ value, error, onChange, onSubmit }: RemoteAddressProps) {
	const errorID = useId();
	return (
		<div className="grid gap-2.5 px-2 pt-2">
			<p className="px-1.5 text-sm/relaxed text-muted-foreground">
				跨站地址长得像邮箱，对方可以在「我的跨站地址」里复制。
			</p>
			<WaterInput
				autoFocus
				aria-label="跨站地址"
				aria-invalid={Boolean(error)}
				aria-describedby={error ? errorID : undefined}
				autoCapitalize="none"
				autoComplete="off"
				placeholder="名字@站点域名"
				spellCheck={false}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) onSubmit();
				}}
			/>
			{error && (
				<p id={errorID} role="alert" className="px-1.5 text-[13px] text-destructive">
					{error}
				</p>
			)}
		</div>
	);
}
