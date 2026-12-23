import { ArrowLeft, Copy, type LucideIcon } from "lucide-react";
import {
	type ChangeEvent,
	type ComponentProps,
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { Toaster as Sonner, toast as sonner } from "sonner";
import { FACE } from "../shared/face.ts";
import { Unauthorized } from "./api.ts";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "./components/ui/alert-dialog.tsx";
import { Badge } from "./components/ui/badge.tsx";
import { Button as BaseButton } from "./components/ui/button.tsx";
import { Dialog as BaseDialog, DialogContent, DialogTitle } from "./components/ui/dialog.tsx";
import { Input } from "./components/ui/input.tsx";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "./components/ui/select.tsx";
import { Slider } from "./components/ui/slider.tsx";
import { Switch } from "./components/ui/switch.tsx";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs.tsx";
import { Textarea } from "./components/ui/textarea.tsx";
import { cn } from "./lib/utils.ts";

let expired: () => void = () => {};
export const onExpired = (handler: () => void) => {
	expired = handler;
};

export function toast(message: string, error = false) {
	if (error) sonner.error(message, { duration: 8000 });
	else sonner.success(message);
}

/** 统一处理失败：凭据失效时回到登录页，其余显示原因 */
export function report(error: unknown) {
	if (error instanceof Unauthorized) expired();
	toast(error instanceof Error ? error.message : String(error), true);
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

interface Question {
	text: string;
	danger: boolean;
	answer: (yes: boolean) => void;
}
let show: (question: Question) => void = () => {};
/** 在页面里询问是否继续，danger 表示不能撤销 */
export const ask = (text: string, danger = false) => new Promise<boolean>((answer) => show({ text, danger, answer }));

/** 提示与确认框，整个后台只放一份 */
export function Overlays() {
	const [question, setQuestion] = useState<Question | null>(null);
	show = setQuestion;
	const answer = (yes: boolean) => {
		question?.answer(yes);
		setQuestion(null);
	};
	return (
		<>
			<Sonner
				position="top-center"
				theme="system"
				toastOptions={{ classNames: { toast: "!rounded-2xl !border-border !bg-popover !text-popover-foreground" } }}
			/>
			<AlertDialog open={question !== null} onOpenChange={(open) => !open && answer(false)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>确认一下</AlertDialogTitle>
						<AlertDialogDescription>{question?.text}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>取消</AlertDialogCancel>
						<AlertDialogAction variant={question?.danger ? "destructive" : "default"} onClick={() => answer(true)}>
							继续
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

type ButtonProps = {
	onClick?: () => unknown;
	children?: ReactNode;
	kind?: "" | "primary" | "danger" | "plain";
	icon?: LucideIcon;
	/** 只显示图标时的名称 */
	label?: string;
	confirm?: string;
	type?: "button" | "submit";
	disabled?: boolean;
	className?: string;
	form?: string;
};
const VARIANTS = { "": "outline", primary: "default", danger: "danger", plain: "ghost" } as const;

/** 点击后等待操作结束，期间不能重复点击，失败时显示原因 */
export function Button({
	onClick,
	children,
	kind = "",
	icon: Icon,
	label,
	confirm,
	disabled,
	type = "button",
	...rest
}: ButtonProps) {
	const [busy, setBusy] = useState(false);
	return (
		<BaseButton
			{...rest}
			type={type}
			variant={VARIANTS[kind]}
			size={children ? "default" : "icon"}
			aria-label={label}
			title={children ? undefined : label}
			disabled={busy || disabled}
			onClick={async () => {
				if (!onClick || (confirm && !(await ask(confirm, kind === "danger")))) return;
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
			{Icon && <Icon aria-hidden />}
			{children}
		</BaseButton>
	);
}

/** 选择文件的按钮 */
export function FileButton({
	accept,
	multiple,
	onFiles,
	...rest
}: Omit<ButtonProps, "onClick"> & { accept: string; multiple?: boolean; onFiles: (files: File[]) => Promise<unknown> }) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<Button {...rest} onClick={() => input.current?.click()} />
			<input
				ref={input}
				type="file"
				hidden
				accept={accept}
				multiple={multiple}
				onChange={(e: ChangeEvent<HTMLInputElement>) => {
					const files = [...(e.currentTarget.files ?? [])];
					e.currentTarget.value = "";
					if (files.length > 0) onFiles(files).catch(report);
				}}
			/>
		</>
	);
}

export type Tone = "peach" | "sky" | "mint" | "lemon" | "lilac" | "pink";
const TONES: Record<Tone, string> = {
	peach: "bg-peach",
	sky: "bg-sky",
	mint: "bg-mint",
	lemon: "bg-lemon",
	lilac: "bg-lilac",
	pink: "bg-pink",
};

export function IconSticker({ icon: Icon, tone, className }: { icon: LucideIcon; tone: Tone; className?: string }) {
	return (
		<span className={cn("sticker-icon grid size-10 shrink-0 place-items-center rounded-xl", TONES[tone], className)}>
			<Icon className="size-5" aria-hidden />
		</span>
	);
}

const FURS = ["#c9682f", "#3f7fb5", "#4b8a5f", "#8a66b8", "#c2567f", "#8a6b3f"];
/** 按名字选一种毛色，没有头像的人设也能一眼分清 */
const fur = (name: string) => FURS[[...name].reduce((sum, c) => sum + (c.codePointAt(0) ?? 0), 0) % FURS.length];

/** 人设头像，没有图片时使用默认形象 */
export function Face({ src, name, className }: { src?: string; name: string; className?: string }) {
	const style = cn("sticker-icon size-12 shrink-0 rounded-full bg-white object-cover", className);
	if (src) return <img className={style} src={src} alt={name} />;
	return (
		<svg
			className={style}
			style={{ color: fur(name) }}
			viewBox="0 0 64 64"
			role={name ? "img" : undefined}
			aria-label={name || undefined}
			aria-hidden={!name}
			dangerouslySetInnerHTML={{ __html: FACE }}
		/>
	);
}

export function PageHeader({ title, back, children }: { title: string; back?: () => void; children?: ReactNode }) {
	return (
		<header className="flex flex-wrap items-center gap-3">
			{back && <Button icon={ArrowLeft} label="返回" onClick={back} />}
			<h1 className="sticker -rotate-1 truncate rounded-2xl bg-card px-4 py-1.5 font-bold text-xl">{title}</h1>
			<div className="ml-auto flex flex-wrap gap-2">{children}</div>
		</header>
	);
}

/** 一块内容。media 放在标题左侧，actions 放在右侧，手机上换到下一行 */
export function Panel({
	title,
	hint,
	media,
	actions,
	className,
	children,
}: {
	title?: ReactNode;
	hint?: ReactNode;
	media?: ReactNode;
	actions?: ReactNode;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<section className={cn("sticker flex min-w-0 flex-col gap-4 rounded-3xl bg-card p-4 sm:p-5", className)}>
			{(title || actions) && (
				<div className="flex flex-wrap items-center gap-3">
					{media}
					<div className="min-w-0 flex-1 basis-48">
						{title && <h2 className="wrap-anywhere font-bold text-base">{title}</h2>}
						{hint && <div className="wrap-anywhere text-muted-foreground">{hint}</div>}
					</div>
					{actions && <div className="flex flex-wrap gap-2">{actions}</div>}
				</div>
			)}
			{children}
		</section>
	);
}

export const Hint = ({ children }: { children: ReactNode }) => <p className="wrap-anywhere text-muted-foreground">{children}</p>;
export const Problem = ({ children }: { children: ReactNode }) => <p className="wrap-anywhere text-destructive">{children}</p>;

export function Empty({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-muted-foreground">
			<Face name="" className="size-16 rotate-6" />
			<p className="max-w-md">{children}</p>
		</div>
	);
}

export const Loading = () => (
	<div role="status" className="py-16 text-center text-muted-foreground">
		正在读取…
	</div>
);

export function Tag({ tone, children }: { tone?: Tone | "danger"; children: ReactNode }) {
	return (
		<Badge
			variant={tone ? "default" : "secondary"}
			className={cn(
				tone === "danger" && "bg-destructive text-white dark:text-ink",
				tone && tone !== "danger" && [TONES[tone], "text-ink"],
			)}
		>
			{children}
		</Badge>
	);
}

/** 纵向列表，行与行之间有分隔线 */
export const Rows = ({ children }: { children: ReactNode }) => (
	<ul className="divide-y divide-dashed divide-border">{children}</ul>
);
export function Row({
	title,
	hint,
	actions,
	children,
}: {
	title?: ReactNode;
	hint?: ReactNode;
	actions?: ReactNode;
	children?: ReactNode;
}) {
	return (
		<li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
			<div className="min-w-0 flex-1 basis-56">
				{title && <div className="wrap-anywhere font-medium">{title}</div>}
				{hint && <div className="wrap-anywhere text-muted-foreground">{hint}</div>}
				{children}
			</div>
			{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
		</li>
	);
}

export function TabBar<T extends string>({
	value,
	items,
	onChange,
	label,
}: {
	value: T;
	items: [T, string][];
	onChange: (value: T) => void;
	label: string;
}) {
	const list = useRef<HTMLDivElement>(null);
	// 手机上标签排不下，让选中的一项露出来
	useEffect(() => {
		list.current?.querySelector("[data-state=active]")?.scrollIntoView({ block: "nearest", inline: "center" });
	}, [value]);
	return (
		<Tabs value={value} onValueChange={(v) => onChange(v as T)}>
			{/* 四周留白，聚焦环不会被滚动区裁掉 */}
			<TabsList ref={list} aria-label={label}>
				{items.map(([id, text]) => (
					<TabsTrigger key={id} value={id}>
						{text}
					</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	);
}

const FieldContext = createContext<{ id?: string; label?: string; help?: string }>({});
const useField = () => {
	const { id, help } = useContext(FieldContext);
	return { id, "aria-describedby": help };
};

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
	const id = useId();
	return (
		<div className="flex min-w-0 flex-1 flex-col gap-1.5">
			<label htmlFor={id} className="w-fit font-medium">
				{label}
			</label>
			<FieldContext value={{ id, label, help: help ? `${id}-help` : undefined }}>{children}</FieldContext>
			{help && (
				<p id={`${id}-help`} className="wrap-anywhere text-muted-foreground text-xs">
					{help}
				</p>
			)}
		</div>
	);
}

/** 表单内容：小屏一列，大屏两列。Wide 独占一行 */
export const Fields = ({ children }: { children: ReactNode }) => (
	<div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">{children}</div>
);
export const Wide = ({ children }: { children: ReactNode }) => (
	<div className="flex min-w-0 flex-col sm:col-span-2">{children}</div>
);

/** 当前地址的 # 部分，按 / 分段 */
export function useRoute() {
	const read = () => location.hash.slice(1).split("/");
	const [route, setRoute] = useState(read);
	useEffect(() => {
		const update = () => setRoute(read());
		addEventListener("hashchange", update);
		return () => removeEventListener("hashchange", update);
	}, []);
	return route;
}

type Value<T> = { value: T; onChange: (value: T) => void };
type TextProps = Value<string> &
	Pick<ComponentProps<"input">, "placeholder" | "list" | "type" | "required" | "aria-label" | "onKeyDown">;

export const Text = ({ onChange, type = "text", ...rest }: TextProps) => (
	<Input {...useField()} {...rest} type={type} autoComplete="off" onChange={(e) => onChange(e.currentTarget.value)} />
);
export const Area = ({
	onChange,
	rows = 3,
	...rest
}: Value<string> & Pick<ComponentProps<"textarea">, "rows" | "placeholder" | "aria-label">) => (
	<Textarea {...useField()} {...rest} rows={rows} onChange={(e) => onChange(e.currentTarget.value)} />
);
export const NumberInput = ({ value, onChange, step = 1 }: Value<number> & { step?: number }) => (
	<Input
		{...useField()}
		type="number"
		inputMode="decimal"
		min={0}
		step={step}
		value={value}
		onChange={(e) => onChange(e.currentTarget.valueAsNumber || 0)}
	/>
);

/** 0 到 1 的概率，显示为百分比 */
export function Percent({ value, onChange, step = 0.05 }: Value<number> & { step?: number }) {
	const { label } = useContext(FieldContext);
	return (
		<div className="flex h-10 items-center gap-3">
			<Slider
				min={0}
				max={1}
				step={step}
				value={[value]}
				label={label}
				text={`${Math.round(value * 100)}%`}
				onValueChange={([v = 0]) => onChange(v)}
			/>
			<output className="w-11 text-right tabular-nums">{Math.round(value * 100)}%</output>
		</div>
	);
}

/** 开关，整行都可以点 */
export function Check({ value, onChange, label, help }: Value<boolean> & { label: string; help?: ReactNode }) {
	const id = useId();
	return (
		<div className="flex items-center gap-3">
			<label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
				<span className="wrap-anywhere font-medium">{label}</span>
				{help && <span className="wrap-anywhere block text-muted-foreground text-xs">{help}</span>}
			</label>
			<Switch id={id} checked={value} onCheckedChange={onChange} />
		</div>
	);
}

export const ColorInput = ({ value, onChange }: Value<string>) => (
	<input
		{...useField()}
		type="color"
		value={value}
		onChange={(e) => onChange(e.currentTarget.value)}
		className="h-10 w-full cursor-pointer rounded-xl border-2 border-input bg-background p-1"
	/>
);

const NONE = "__none";
type Option = { value: string; label: string; group?: string };

/** 下拉选择，选项可以按 group 分组 */
export function Choice({
	value,
	onChange,
	options,
	placeholder,
	label,
}: Value<string> & { options: Option[]; placeholder?: string; label?: string }) {
	const groups = Map.groupBy(options, (o) => o.group ?? "");
	return (
		<Select value={placeholder && !value ? "" : value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
			<SelectTrigger {...useField()} aria-label={label}>
				<SelectValue placeholder={placeholder} />
			</SelectTrigger>
			<SelectContent>
				{[...groups].map(([group, list]) => (
					<SelectGroup key={group}>
						{group && <SelectLabel>{group}</SelectLabel>}
						{list.map((o) => (
							<SelectItem key={o.value} value={o.value || NONE}>
								{o.label}
							</SelectItem>
						))}
					</SelectGroup>
				))}
			</SelectContent>
		</Select>
	);
}

/** 平时用不到的设置，默认收起 */
export const Advanced = ({ title = "高级设置", children }: { title?: string; children: ReactNode }) => (
	<details className="group rounded-2xl bg-muted px-4 py-3">
		<summary className="font-medium">{title}</summary>
		<div className="flex flex-col gap-4 pt-4">{children}</div>
	</details>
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
	value?: Record<string, unknown>;
	onChange: (value: Record<string, unknown>) => void;
}) {
	const [text, setText] = useState(() => (value && Object.keys(value).length > 0 ? JSON.stringify(value, null, 2) : ""));
	const [error, setError] = useState("");
	return (
		<>
			<Textarea
				{...useField()}
				rows={3}
				value={text}
				placeholder="{}"
				className="font-mono"
				aria-invalid={Boolean(error)}
				onChange={(e) => {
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
			{error && <Problem>{error}</Problem>}
		</>
	);
}

/** 只读的代码或日志，内容可以滚动 */
export const Code = ({ children }: { children: ReactNode }) => (
	<pre
		tabIndex={0}
		className="wrap-anywhere max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl bg-muted p-3 font-mono text-xs"
	>
		{children}
	</pre>
);

/** 可以复制的内容，例如密钥和嵌入代码 */
export const Copyable = ({ text }: { text: string }) => (
	<div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
		<code className="wrap-anywhere w-full min-w-0 flex-1 select-all rounded-xl bg-muted px-3 py-2 font-mono text-xs">{text}</code>
		<Button
			icon={Copy}
			onClick={async () => {
				await navigator.clipboard.writeText(text);
				toast("已复制");
			}}
		>
			复制
		</Button>
	</div>
);

/** 表单对话框，手机上从底部升起。没有 onSave 时只用来查看 */
export function Dialog({
	title,
	onClose,
	onSave,
	saveLabel = "保存",
	children,
}: {
	title: string;
	onClose: () => void;
	onSave?: () => Promise<unknown>;
	saveLabel?: string;
	children: ReactNode;
}) {
	const [busy, setBusy] = useState(false);
	return (
		<BaseDialog open onOpenChange={(open) => !open && onClose()}>
			{/* 填写时误点外面不会丢掉内容 */}
			<DialogContent aria-describedby={undefined} onInteractOutside={(e) => onSave && e.preventDefault()}>
				<form
					className="flex min-h-0 flex-col"
					// 用 Tab 切换时浏览器不一定把整个控件滚到可见处，较高的输入框和绕回第一项时尤其如此
					onKeyUp={(e) => e.key === "Tab" && e.target instanceof HTMLElement && e.target.scrollIntoView({ block: "nearest" })}
					onSubmit={async (event) => {
						event.preventDefault();
						event.stopPropagation();
						setBusy(true);
						try {
							await onSave?.();
							onClose();
						} catch (error) {
							report(error);
							setBusy(false);
						}
					}}
				>
					<DialogTitle className="px-5 pt-5 pr-14 pb-3">{title}</DialogTitle>
					<div className="flex min-h-0 scroll-py-3 flex-col gap-4 overflow-y-auto px-5 pt-1.5 pb-5">{children}</div>
					<footer className="flex justify-end gap-2 border-t border-dashed px-5 pt-3 pb-[max(--spacing(4),env(safe-area-inset-bottom))]">
						{onSave && <Button onClick={onClose}>取消</Button>}
						<BaseButton type="submit" disabled={busy}>
							{onSave ? saveLabel : "好"}
						</BaseButton>
					</footer>
				</form>
			</DialogContent>
		</BaseDialog>
	);
}

/** 跟随滚动的保存按钮，手机上停在底部导航之上 */
export const SaveBar = ({ onSave }: { onSave: () => Promise<unknown> }) => (
	<div className="sticky bottom-24 z-10 flex justify-end md:bottom-5">
		<Button
			kind="primary"
			className="px-8"
			onClick={async () => {
				await onSave();
				toast("已保存");
			}}
		>
			保存
		</Button>
	</div>
);
