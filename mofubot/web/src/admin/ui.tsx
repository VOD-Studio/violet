import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Unauthorized } from "./api.ts";

let notify: (message: string, error?: boolean) => void = () => {};
let expired: () => void = () => {};
export const onExpired = (handler: () => void) => {
	expired = handler;
};

export function toast(message: string, error = false) {
	notify(message, error);
}

/** 统一处理失败：凭据失效时回到登录页，其余显示原因 */
export function report(error: unknown) {
	if (error instanceof Unauthorized) expired();
	toast(error instanceof Error ? error.message : String(error), true);
}

export function Toaster() {
	const [item, setItem] = useState<{ message: string; error: boolean } | null>(null);
	const timer = useRef(0);
	notify = (message, error = false) => {
		clearTimeout(timer.current);
		setItem({ message, error });
		timer.current = window.setTimeout(() => setItem(null), error ? 8000 : 2500);
	};
	return (
		<div class="toaster" role={item?.error ? "alert" : "status"}>
			{item && <p class={item.error ? "error" : ""}>{item.message}</p>}
		</div>
	);
}

/** 读取数据，reload 用于保存后刷新 */
export function useLoad<T>(load: () => Promise<T>, key = ""): [T | undefined, () => Promise<void>] {
	const [data, setData] = useState<T>();
	const latest = useRef(load);
	latest.current = load;
	const reload = useCallback(async () => {
		try {
			setData(await latest.current());
		} catch (error) {
			report(error);
		}
	}, []);
	useEffect(() => {
		void reload();
	}, [key, reload]);
	return [data, reload];
}

export function Button({
	onClick,
	children,
	kind = "",
	confirm,
	type = "button",
	disabled = false,
}: {
	onClick?: () => unknown;
	children: ComponentChildren;
	kind?: "" | "primary" | "danger" | "plain";
	confirm?: string;
	type?: "button" | "submit";
	disabled?: boolean;
}) {
	const [busy, setBusy] = useState(false);
	return (
		<button
			type={type}
			class={`button ${kind}`}
			disabled={busy || disabled}
			onClick={async () => {
				if (!onClick || (confirm && !window.confirm(confirm))) return;
				setBusy(true);
				try {
					await onClick();
				} catch (error) {
					report(error);
				} finally {
					setBusy(false);
				}
			}}
		>
			{children}
		</button>
	);
}

export function Field({ label, help, children }: { label: string; help?: string; children: ComponentChildren }) {
	return (
		// biome-ignore lint/a11y/noLabelWithoutControl: 控件由调用方作为子元素传入
		<label class="field">
			<span>{label}</span>
			{children}
			{help && <small>{help}</small>}
		</label>
	);
}

/** 平时用不到的设置，默认收起 */
export const Advanced = ({ children }: { children: ComponentChildren }) => (
	<details class="advanced">
		<summary>高级设置</summary>
		<div class="fields">{children}</div>
	</details>
);

type TextProps = {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	list?: string;
	type?: string;
	required?: boolean;
};
export const Text = ({ value, onChange, type = "text", ...rest }: TextProps) => (
	<input {...rest} type={type} value={value} autocomplete="off" onInput={(e) => onChange(e.currentTarget.value)} />
);
export const Area = ({ value, onChange, rows = 4, placeholder }: TextProps & { rows?: number }) => (
	<textarea rows={rows} value={value} placeholder={placeholder} onInput={(e) => onChange(e.currentTarget.value)} />
);
export const NumberInput = ({ value, onChange, step }: { value: number; onChange: (value: number) => void; step?: number }) => (
	<input type="number" min={0} step={step ?? 1} value={value} onInput={(e) => onChange(e.currentTarget.valueAsNumber || 0)} />
);
export const Check = ({ value, onChange, label }: { value: boolean; onChange: (value: boolean) => void; label: string }) => (
	<label class="check">
		<input type="checkbox" checked={value} onChange={(e) => onChange(e.currentTarget.checked)} />
		{label}
	</label>
);

/** 每行一项的列表 */
export const lines = {
	from: (value?: string[]) => (value ?? []).join("\n"),
	to: (value: string) => value.split("\n").filter((line) => line.trim()),
};

/** 编辑 JSON 对象，格式不正确时不提交 */
export function JsonArea({
	value,
	onChange,
}: {
	value: Record<string, unknown> | undefined;
	onChange: (value: Record<string, unknown>) => void;
}) {
	const [text, setText] = useState(() => (value && Object.keys(value).length > 0 ? JSON.stringify(value, null, 2) : ""));
	const [error, setError] = useState("");
	return (
		<>
			<textarea
				rows={3}
				value={text}
				placeholder="{}"
				aria-invalid={Boolean(error)}
				onInput={(e) => {
					const next = e.currentTarget.value;
					setText(next);
					try {
						const parsed = next.trim() ? JSON.parse(next) : {};
						if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
						setError("");
						onChange(parsed);
					} catch {
						setError("不是合法的 JSON 对象，暂未采用");
					}
				}}
			/>
			{error && <small class="error">{error}</small>}
		</>
	);
}

export function Dialog({
	title,
	onClose,
	onSave,
	children,
}: {
	title: string;
	onClose: () => void;
	onSave: () => Promise<unknown>;
	children: ComponentChildren;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const [busy, setBusy] = useState(false);
	useEffect(() => ref.current?.showModal(), []);
	return (
		<dialog ref={ref} onClose={onClose} aria-label={title}>
			<form
				onSubmit={async (event) => {
					event.preventDefault();
					setBusy(true);
					try {
						await onSave();
						toast("已保存");
						onClose();
					} catch (error) {
						report(error);
						setBusy(false);
					}
				}}
			>
				<h2>{title}</h2>
				<div class="fields">{children}</div>
				<footer>
					<button type="button" class="button" onClick={onClose}>
						取消
					</button>
					<button type="submit" class="button primary" disabled={busy}>
						保存
					</button>
				</footer>
			</form>
		</dialog>
	);
}
