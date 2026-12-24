import {
	type ChangeEvent,
	type ComponentProps,
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { Toaster as Sonner, toast as sonner } from "sonner";
import { brief } from "../shared/format.ts";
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
import { Button as BaseButton } from "./components/ui/button.tsx";
import { Dialog as BaseDialog, DialogContent, DialogTitle } from "./components/ui/dialog.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "./components/ui/popover.tsx";
import {
	Labelled,
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "./components/ui/select.tsx";
import { Sheet, SheetContent, SheetTitle } from "./components/ui/sheet.tsx";
import { Switch } from "./components/ui/switch.tsx";
import { served } from "./i18n.ts";
import { Face, Icon, type IconName, Tape } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { Column, Scroll, useWide } from "./scroll.tsx";

let expired: () => void = () => {};
export const onExpired = (handler: () => void) => {
	expired = handler;
};
/** 回到登录页 */
export const expire = () => expired();

export function toast(message: string, error = false) {
	if (error) sonner.error(message, { duration: 8000 });
	else sonner(message);
}

/** 统一处理失败：凭据失效时回到登录页，其余显示原因 */
export function report(error: unknown) {
	if (error instanceof Unauthorized) expired();
	toast(served(error instanceof Error ? error.message : String(error)), true);
}

interface Question {
	text: string;
	danger: boolean;
	answer: (yes: boolean) => void;
}
let show: (question: Question) => void = () => {};
/** 在页面里询问是否继续，danger 表示不能撤销 */
export const ask = (text: string, danger = false) => new Promise<boolean>((answer) => show({ text, danger, answer }));

let announce: (text: string) => void = () => {};

/** 提示与确认框，整个后台只放一份 */
export function Overlays() {
	const [question, setQuestion] = useState<Question | null>(null);
	const [spoken, setSpoken] = useState("");
	show = setQuestion;
	announce = setSpoken;
	const answer = (yes: boolean) => {
		question?.answer(yes);
		setQuestion(null);
	};
	return (
		<>
			<p role="status" className="sr-only">
				{spoken}
			</p>
			<Sonner
				position="bottom-center"
				offset={{ bottom: 28 }}
				mobileOffset={{ bottom: 112, left: 0, right: 0 }}
				toastOptions={{
					unstyled: true,
					classNames: {
						toast:
							"inset-x-0 mx-auto flex w-fit max-w-[min(32rem,calc(100vw-2rem))] items-center gap-2 rounded-3xl bg-sun px-5 py-3 font-cute text-lg/snug text-plum shadow-[0_0_0_4px_#fff,0_12px_22px_var(--shade)]",
						error: "!bg-[#ffc9da]",
						icon: "hidden",
					},
				}}
			/>
			<AlertDialog open={question !== null} onOpenChange={(open) => !open && answer(false)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>确认一下</AlertDialogTitle>
						<AlertDialogDescription>{question?.text}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>取消</AlertDialogCancel>
						<AlertDialogAction variant={question?.danger ? "danger" : "default"} onClick={() => answer(true)}>
							继续
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

export type State = "" | "busy" | "done" | "failed";
type ButtonProps = {
	onClick?: () => unknown;
	children?: ReactNode;
	kind?: "" | "primary" | "danger" | "plain";
	icon?: IconName;
	/** 只显示图标时的名称 */
	label?: string;
	confirm?: string;
	type?: "button" | "submit";
	disabled?: boolean;
	className?: string;
	form?: string;
	/** 由外面决定加载状态，例如提交表单时 */
	state?: State;
};
const VARIANTS = { "": "cool", primary: "default", danger: "danger", plain: "ghost" } as const;

/** 执行一次操作并给出按钮的状态：转圈、打勾，失败时晃一下并显示原因 */
export function useAction() {
	const [state, setState] = useState<State>("");
	const timer = useRef(0);
	useEffect(() => () => clearTimeout(timer.current), []);
	const settle = (next: State) => {
		setState(next);
		clearTimeout(timer.current);
		timer.current = window.setTimeout(() => setState(""), 900);
	};
	const run = async (action: () => unknown) => {
		if (state === "busy") return;
		try {
			const running = action();
			// 只是打开对话框之类的操作立即结束，不显示进度
			if (!(running instanceof Promise)) return;
			clearTimeout(timer.current);
			setState("busy");
			await running;
			settle("done");
			announce("完成");
		} catch (error) {
			settle("failed");
			report(error);
		}
	};
	return [state, run] as const;
}

/**
 * 先显示新的值再保存。onChange 返回 Promise 时，结束之前 busy 为真、再改不起作用；
 * 失败时显示原因并退回原来的值
 */
export function useAhead<T>(value: T, onChange: (value: T) => unknown) {
	const [ahead, setAhead] = useState<{ value: T } | null>(null);
	const set = async (next: T) => {
		if (ahead) return;
		const running = onChange(next);
		if (!(running instanceof Promise)) return;
		setAhead({ value: next });
		try {
			await running;
			announce("完成");
			// 重新读到的数据排在后面才交给页面，先放手会闪回原来的值
			await new Promise((done) => setTimeout(done));
		} catch (error) {
			report(error);
		} finally {
			setAhead(null);
		}
	};
	return [ahead ? ahead.value : value, ahead !== null, set] as const;
}

/** 停下来一会儿再保存，拖动时不会每动一下都提交 */
export function useSettled<T>(save: (value: T) => Promise<unknown>) {
	const [draft, setDraft] = useState<T | null>(null);
	const latest = useRef(save);
	latest.current = save;
	useEffect(() => {
		if (draft === null) return;
		const timer = setTimeout(() => {
			latest.current(draft).then(
				() => setDraft((now) => (now === draft ? null : now)),
				(error) => {
					report(error);
					setDraft(null);
				},
			);
		}, 500);
		return () => clearTimeout(timer);
	}, [draft]);
	return [draft, setDraft] as const;
}

/** 点击后等待操作结束，期间再点无效 */
export function Button({
	onClick,
	children,
	kind = "",
	icon,
	label,
	confirm,
	type = "button",
	state: given,
	className,
	...rest
}: ButtonProps) {
	const [own, run] = useAction();
	const state = given ?? own;
	return (
		<BaseButton
			{...rest}
			type={type}
			variant={VARIANTS[kind]}
			size={children ? "default" : "icon"}
			aria-label={label}
			aria-busy={state === "busy"}
			title={children ? undefined : label}
			data-state={state}
			className={cn("acting inline-grid", className)}
			onClick={async (event) => {
				if (state === "busy") event.preventDefault();
				else if (onClick && (!confirm || (await ask(confirm, kind === "danger")))) await run(onClick);
			}}
		>
			<span className="label flex items-center gap-2">
				{icon && <Icon name={icon} size={children ? 24 : 26} className="wiggle" />}
				{children}
			</span>
			<span className="spinner" aria-hidden="true" />
			<span className="done" aria-hidden="true">
				<Icon name="check" size={24} />
			</span>
		</BaseButton>
	);
}

/** 选择文件的按钮 */
export function FileButton({
	accept,
	multiple,
	onFiles,
	...rest
}: Omit<ButtonProps, "onClick" | "state"> & {
	accept?: string;
	multiple?: boolean;
	onFiles: (files: File[]) => Promise<unknown>;
}) {
	const input = useRef<HTMLInputElement>(null);
	const [state, run] = useAction();
	return (
		<>
			<Button {...rest} state={state} onClick={() => input.current?.click()} />
			<input
				ref={input}
				type="file"
				hidden
				accept={accept}
				multiple={multiple}
				onChange={(e: ChangeEvent<HTMLInputElement>) => {
					const files = [...(e.currentTarget.files ?? [])];
					e.currentTarget.value = "";
					if (files.length > 0) void run(() => onFiles(files));
				}}
			/>
		</>
	);
}

/** 白色的小图标按钮，用在有颜色的块里 */
export const Mini = ({ className, ...props }: ButtonProps & { icon: IconName; label: string }) => (
	<Button {...props} kind="plain" className={cn("hover:bg-paper", className)} />
);

const ON = ':is([aria-pressed="true"], [aria-current="page"], [data-on="true"])';

/**
 * 垫在选中项下面的滑块，切换时滑过去。放在列表里的第一位，列表要有 relative，
 * 选中项是列表的直接子元素（或 li 的子元素），用 aria-pressed、aria-current 或 data-on 标出
 */
export function Thumb({ className }: { className: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const thumb = ref.current;
		const list = thumb?.parentElement;
		if (!thumb || !list) return;
		const place = () => {
			const on = list.querySelector<HTMLElement>(`:scope > ${ON}, :scope > li > ${ON}`);
			thumb.style.opacity = on ? "1" : "0";
			if (!on) return;
			thumb.style.width = `${on.offsetWidth}px`;
			thumb.style.height = `${on.offsetHeight}px`;
			thumb.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
			// 第一次直接放好，之后才有滑动
			requestAnimationFrame(() => thumb.toggleAttribute("data-placed", true));
		};
		place();
		const resized = new ResizeObserver(place);
		resized.observe(list);
		for (const child of list.children) resized.observe(child);
		const changed = new MutationObserver(place);
		changed.observe(list, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["aria-pressed", "aria-current", "data-on"],
		});
		return () => {
			resized.disconnect();
			changed.disconnect();
		};
	}, []);
	return (
		<span
			ref={ref}
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute top-0 left-0 opacity-0 data-placed:transition-[transform,width,height,opacity] data-placed:duration-400 data-placed:ease-[var(--slide)]",
				className,
			)}
		/>
	);
}

/** 几个选项里选一个，选中的滑块会滑过去 */
export function Seg<T extends string>({
	value,
	items,
	onChange,
	label,
	className,
}: {
	value: T;
	items: [T, ReactNode][];
	onChange: (value: T) => void;
	label: string;
	className?: string;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: fieldset 不能当作网格容器使用
		<div
			role="group"
			aria-label={label}
			className={cn(
				"relative grid max-w-full auto-cols-[minmax(max-content,1fr)] grid-flow-col gap-1 overflow-x-auto rounded-[20px] bg-field p-1 [scrollbar-width:none]",
				className,
			)}
		>
			<Thumb className="rounded-2xl bg-sun" />
			{items.map(([id, text]) => (
				<button
					key={id}
					type="button"
					aria-pressed={id === value}
					onClick={() => onChange(id)}
					className="relative h-11 rounded-2xl px-3.5 font-cute text-base whitespace-nowrap transition-colors not-aria-pressed:hover:bg-lilac aria-pressed:text-plum"
				>
					{text}
				</button>
			))}
		</div>
	);
}

/** 整个页面：标题行和内容。手机上标题直接写在格子布上，内容放在白卡片里 */
export function Page({
	title,
	back,
	badge,
	view,
	children,
	actions,
}: {
	title: string;
	back?: ReactNode;
	badge?: ReactNode;
	actions?: ReactNode;
	/** 页面里当前的栏目，换栏目后从头显示 */
	view?: string;
	children: ReactNode;
}) {
	return (
		<main className="flex min-w-0 flex-1 flex-col max-md:gap-5 max-md:px-2.5 max-md:pt-5 max-md:pb-32 md:my-4 md:mr-4 md:overflow-hidden md:rounded-[38px] md:bg-card md:shadow-[0_14px_30px_-14px_var(--shade)]">
			<header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2.5 max-md:px-2.5 md:min-h-17.5 md:px-8 md:pt-6.5">
				<div className="flex min-w-0 items-center gap-2">
					{back}
					<h1 className="min-w-0 truncate font-cute text-[32px]/11">
						<span className="marked">{title}</span>
					</h1>
				</div>
				{badge}
				<div className="ml-auto flex max-w-full flex-wrap items-center gap-2.5">{actions}</div>
			</header>
			{/* 手机上跟着整个网页滚动，浏览器的地址栏才会收起来 */}
			<Scroll
				key={view}
				className="grow max-md:[&>.scroll-view]:overflow-visible"
				inner="flex min-h-full min-w-0 flex-col gap-6 max-md:rounded-[34px] max-md:bg-card max-md:p-4 max-md:shadow-[0_14px_30px_-14px_var(--shade)] md:px-8 md:pt-5 md:pb-8"
			>
				{children}
			</Scroll>
		</main>
	);
}

export type Tone = "sky" | "pink" | "lemon" | "mint" | "lilac" | "peach" | "off";
export const TONES: Record<Tone, string> = {
	sky: "bg-sky",
	pink: "bg-pink",
	lemon: "bg-lemon",
	mint: "bg-mint",
	lilac: "bg-lilac",
	peach: "bg-peach",
	off: "bg-off",
};
const DEEP: Record<Tone, string> = {
	sky: "bg-sky-deep",
	pink: "bg-pink-deep",
	lemon: "bg-lemon-deep",
	mint: "bg-mint-deep",
	lilac: "bg-lilac-deep",
	peach: "bg-peach-deep",
	off: "bg-off-deep",
};
const CYCLE: Tone[] = ["mint", "pink", "lemon", "lilac", "peach", "sky"];
/** 一排色块依次使用的颜色 */
export const toneAt = (i: number) => CYCLE[i % CYCLE.length] as Tone;
/** 可选色块的底色，选中时深一档 */
export const pickTone = (tone: Tone, on: boolean) => cn("pickable", (on ? DEEP : TONES)[tone]);

/** 一块内容。有 tone 时是色块，dotted 是带圆点的操作区，都没有时直接放在页面上 */
export function Card({
	title,
	hint,
	icon,
	actions,
	tone,
	dotted,
	tape,
	className,
	children,
}: {
	title?: ReactNode;
	hint?: ReactNode;
	icon?: IconName;
	actions?: ReactNode;
	tone?: Tone;
	dotted?: boolean;
	tape?: boolean;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<section
			className={cn(
				"relative flex min-w-0 flex-col gap-4",
				(tone || dotted) && "rounded-4xl p-5 [--field:var(--paper)] sm:p-6",
				tone && TONES[tone],
				dotted && "sheet-dots",
				className,
			)}
		>
			{tape && <Tape />}
			{(title || actions) && (
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					{icon && <Icon name={icon} size={54} className="-my-1 -rotate-5" />}
					<div className="min-w-0 flex-1 basis-40">
						{title && <h2 className="wrap-anywhere font-cute text-[22px]/7.5">{title}</h2>}
						{hint && <div className="wrap-anywhere text-mut text-sm">{hint}</div>}
					</div>
					{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
				</div>
			)}
			{children}
		</section>
	);
}

/** 详情。屏幕够宽时是 Columns 里的一栏，手机上从底部升起，open 只影响手机 */
export function Detail({
	title,
	open,
	onClose,
	className,
	children,
}: {
	title: string;
	open: boolean;
	onClose: () => void;
	className?: string;
	children: ReactNode;
}) {
	if (useWide())
		return (
			<Column label={title} className={className}>
				{children}
			</Column>
		);
	return (
		<Sheet open={open} onOpenChange={(next) => !next && onClose()}>
			<SheetContent
				side="bottom"
				aria-describedby={undefined}
				className="max-h-[94dvh] gap-0"
				// 默认会聚焦第一个输入框，手机上会弹出键盘
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					(event.currentTarget as HTMLElement).focus();
				}}
			>
				<SheetTitle className="truncate py-5 pr-18 pl-5">{title}</SheetTitle>
				<Scroll inner="px-4 pt-4 pb-[max(--spacing(5),env(safe-area-inset-bottom))]">{children}</Scroll>
			</SheetContent>
		</Sheet>
	);
}

export const Hint = ({ children }: { children: ReactNode }) => <p className="wrap-anywhere text-mut text-sm">{children}</p>;
/** 失败的原因，服务端给的原因会翻译成界面的语言 */
export const Problem = ({ children }: { children: ReactNode }) => (
	<p className="wrap-anywhere text-bad text-sm">{typeof children === "string" ? served(children) : children}</p>
);

export function Empty({ title, children }: { title?: string; children: ReactNode }) {
	return (
		<div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
			<Face name="" className="size-20 rotate-6" />
			{title && <h2 className="font-cute text-[22px]/7.5">{title}</h2>}
			<div className="max-w-md text-mut">{children}</div>
		</div>
	);
}

export const Skeleton = ({ className }: { className?: string }) => <span className={cn("skeleton block", className)} />;

/** 内容出现之前的占位，形状和页面大致相同：左边几行，右边一块 */
export const Loading = ({ rows = 3, tall }: { rows?: number; tall?: boolean }) => (
	<div
		role="status"
		aria-label="正在读取"
		className="grid grid-cols-1 items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_22rem]"
	>
		<div className="flex flex-col gap-4">
			{Array.from({ length: rows }, (_, i) => (
				<Skeleton key={i} className={cn("w-full rounded-[28px]", tall ? "h-37" : "h-18")} />
			))}
		</div>
		<Skeleton className="h-96 rounded-4xl max-lg:hidden" />
	</div>
);

export const Tag = ({ tone, className, children }: { tone?: Tone | "paper"; className?: string; children: ReactNode }) => (
	<span
		className={cn(
			"inline-flex h-6.5 shrink-0 items-center rounded-[10px] px-2.5 font-normal text-[13px] whitespace-nowrap",
			tone === "paper" ? "bg-paper" : DEEP[tone ?? "off"],
			className,
		)}
	>
		{children}
	</span>
);

/** 可以选中的一列，选中的底色会滑过去 */
export const List = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
	<ul aria-label={label} className={cn("relative flex min-w-0 flex-col gap-1", className)}>
		<Thumb className="rounded-3xl bg-lilac" />
		{children}
	</ul>
);
export function Item({
	media,
	title,
	hint,
	end,
	selected,
	onClick,
}: {
	media?: ReactNode;
	title: ReactNode;
	hint?: ReactNode;
	end?: ReactNode;
	selected: boolean;
	onClick: () => void;
}) {
	return (
		<li>
			<button
				type="button"
				aria-pressed={selected}
				onClick={onClick}
				className="relative flex h-18 w-full items-center gap-3.5 rounded-3xl px-3.5 text-left transition-colors not-aria-pressed:hover:bg-off"
			>
				{media}
				<span className="min-w-0 flex-1">
					<span className="block truncate font-cute text-lg/6.5">{title}</span>
					{hint && <span className="block truncate text-mut text-sm">{hint}</span>}
				</span>
				{end}
			</button>
		</li>
	);
}

/** 色块里的一行：图标、标题、说明和右侧的操作 */
export const Strip = ({
	media,
	title,
	hint,
	actions,
	tone,
	children,
}: {
	media?: ReactNode;
	title: ReactNode;
	hint?: ReactNode;
	actions?: ReactNode;
	tone: Tone | "paper";
	children?: ReactNode;
}) => (
	<li
		className={cn(
			"flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-[26px] px-4 py-3",
			tone === "paper" ? "bg-paper" : `${TONES[tone]} [--field:var(--paper)]`,
		)}
	>
		{media}
		<div className="min-w-0 flex-1 basis-32">
			<div className="wrap-anywhere font-cute text-lg/6.5">{title}</div>
			{hint && <div className="wrap-anywhere text-mut text-sm">{hint}</div>}
			{children}
		</div>
		{actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
	</li>
);

const FieldContext = createContext<{ id?: string; help?: string }>({});
const useField = () => {
	const { id, help } = useContext(FieldContext);
	return { id, "aria-describedby": help };
};

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
	const id = useId();
	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<label htmlFor={id} className="w-fit font-cute text-lg/6.5">
				{label}
			</label>
			<FieldContext value={{ id, help: help ? `${id}-help` : undefined }}>{children}</FieldContext>
			{help && (
				<p id={`${id}-help`} className="wrap-anywhere text-mut text-sm">
					{help}
				</p>
			)}
		</div>
	);
}

type Value<T> = { value: T; onChange: (value: T) => void };
type TextProps = Value<string> &
	Pick<
		ComponentProps<"input">,
		"placeholder" | "type" | "required" | "aria-label" | "onKeyDown" | "onPaste" | "className" | "inputMode"
	>;

export const Text = ({ onChange, type = "text", className, ...rest }: TextProps) => (
	<input
		{...useField()}
		{...rest}
		type={type}
		autoComplete="off"
		className={cn("field h-12 w-full min-w-0 px-4.5 text-base md:text-[15px]", className)}
		onChange={(e) => onChange(e.currentTarget.value)}
	/>
);
export const Area = ({
	onChange,
	rows = 3,
	...rest
}: Value<string> & Pick<ComponentProps<"textarea">, "rows" | "required" | "placeholder" | "aria-label">) => (
	<textarea
		{...useField()}
		{...rest}
		rows={rows}
		className="field field-sizing-content block w-full resize-none px-4.5 py-3 text-base/relaxed md:text-[15px]/relaxed"
		style={{ minHeight: `calc(${rows}lh + 24px)` }}
		onChange={(e) => onChange(e.currentTarget.value)}
	/>
);

const compact = (value: number) => (value >= 10_000 && value % 1000 === 0 ? brief(value) : String(value));

/** 一行：左边名称，右边加减和直接填写。zero 是数值为 0 时显示的字 */
export function Count({
	label,
	help,
	value,
	onChange,
	step = 1,
	zero,
	unit = "",
	max = Number.MAX_SAFE_INTEGER,
}: Value<number> & { label: string; help?: string; step?: number; zero?: string; unit?: string; max?: number }) {
	const id = useId();
	const [typing, setTyping] = useState<string | null>(null);
	const set = (next: number) => onChange(Math.min(max, Math.max(0, next)));
	const shown = value === 0 && zero ? zero : `${compact(value)}${unit && ` ${unit}`}`;
	const key = "size-11 shrink-0 rounded-[17px] text-[22px] transition-[scale,background-color] hover:bg-lilac active:scale-80";
	return (
		<div className="flex min-h-13 items-center justify-between gap-3">
			<label htmlFor={id} className="min-w-0">
				{label}
				{help && <span className="wrap-anywhere block text-mut text-sm">{help}</span>}
			</label>
			<span className="field flex shrink-0 items-center">
				<button type="button" className={key} aria-label={`减少${label}`} onClick={() => set(value - step)}>
					−
				</button>
				<input
					id={id}
					inputMode="numeric"
					autoComplete="off"
					className="h-11 w-16 bg-transparent text-center font-cute text-lg"
					value={typing ?? shown}
					onFocus={() => setTyping(String(value))}
					onChange={(e) => {
						setTyping(e.currentTarget.value);
						set(Number.parseInt(e.currentTarget.value, 10) || 0);
					}}
					onBlur={() => setTyping(null)}
				/>
				<button type="button" className={key} aria-label={`增加${label}`} onClick={() => set(value + step)}>
					+
				</button>
			</span>
		</div>
	);
}

/** 小数输入，例如价格。留空表示 0 */
export const Decimal = ({ value, onChange, label }: Value<number> & { label: string }) => {
	const [text, setText] = useState<string | null>(null);
	return (
		<input
			{...useField()}
			aria-label={label}
			inputMode="decimal"
			autoComplete="off"
			placeholder="未知"
			className="field h-11 w-full min-w-0 px-2 text-center"
			value={text ?? (value ? String(value) : "")}
			onFocus={() => setText(value ? String(value) : "")}
			onChange={(e) => {
				setText(e.currentTarget.value);
				onChange(Math.max(0, Number.parseFloat(e.currentTarget.value) || 0));
			}}
			onBlur={() => setText(null)}
		/>
	);
};

/** 0 到 1 的概率，拖动条纹调整 */
export const Percent = ({ label, value, onChange, step = 0.05 }: Value<number> & { label: string; step?: number }) => (
	<label className="relative block rounded-2xl py-1 has-focus-visible:outline-2 has-focus-visible:outline-accent has-focus-visible:outline-offset-4">
		<span className="flex justify-between gap-2">
			{label}
			<span className="font-cute text-lg/6">{Math.round(value * 100)}%</span>
		</span>
		<span className="mt-2.5 block h-3.5 overflow-hidden rounded-full bg-pink">
			<span
				className="striped block h-full rounded-full transition-[width] duration-300 ease-out-soft"
				style={{ width: `${value * 100}%` }}
			/>
		</span>
		<input
			type="range"
			min={0}
			max={1}
			step={step}
			value={value}
			aria-valuetext={`${Math.round(value * 100)}%`}
			onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
			className="absolute inset-0 m-0 size-full cursor-ew-resize opacity-0"
		/>
	</label>
);

type Saved = { value: boolean /** 返回 Promise 时滑块先过去，转圈到保存结束 */; onChange: (value: boolean) => unknown };

/** 单独一个开关 */
export function Toggle({ value, onChange, ...rest }: Saved & { id?: string; "aria-label"?: string }) {
	const [on, busy, set] = useAhead(value, onChange);
	return <Switch {...rest} checked={on} busy={busy} onCheckedChange={set} />;
}

/** 开关，整行都可以点 */
export function Check({ value, onChange, label, help }: Saved & { label: string; help?: ReactNode }) {
	const id = useId();
	return (
		<div className="flex min-h-12 items-center gap-4">
			<label htmlFor={id} className="min-w-0 flex-1 cursor-pointer py-1.5">
				<span className="wrap-anywhere">{label}</span>
				{help && <span className="wrap-anywhere block text-mut text-sm">{help}</span>}
			</label>
			<Toggle id={id} value={value} onChange={onChange} />
		</div>
	);
}

const NONE = "__none";
/** also 是只用于查找的别名 */
/** note 显示在选项右边，窄的地方在名称下面 */
/** facet 是标在名称后面的类别，tone 是它的底色，Combo 里有两类以上时可以只看一类 */
type Option = { value: string; label: string; group?: string; also?: string; note?: ReactNode; facet?: string; tone?: Tone };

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
							<SelectItem key={o.value} value={o.value || NONE} note={o.note}>
								{o.label}
							</SelectItem>
						))}
					</SelectGroup>
				))}
			</SelectContent>
		</Select>
	);
}

/**
 * 可以直接填写，也可以从建议里挑的输入框。输入时按空格分开的词筛选，options 里没有的值照样可以提交。
 *
 * 框里显示选项的名称。名称和值不同时，还能筛出选项的文字只当作搜索，不会被存成值
 */
export function Combo({
	value,
	onChange,
	options,
	...rest
}: Value<string> & { options: Option[] } & Pick<ComponentProps<"input">, "required" | "placeholder" | "aria-label">) {
	const listId = useId();
	const input = useRef<HTMLInputElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	// 正在输入的文字，没有输入时为 null。打开时先列出全部，开始输入才筛选
	const [text, setText] = useState<string | null>(null);
	// 开始输入之前的值
	const before = useRef(value);
	const [active, setActive] = useState(-1);
	const [facet, setFacet] = useState("");
	const facets = [...new Set(options.flatMap((o) => o.facet ?? []))];
	const search = (typed: string) => {
		const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
		return options.filter((o) =>
			words.every((word) => `${o.label} ${o.group ?? ""} ${o.also ?? ""}`.toLowerCase().includes(word)),
		);
	};
	const groups = Map.groupBy(
		search(text ?? "").filter((o) => !facet || o.facet === facet),
		(o) => o.group ?? "",
	);
	const shown = [...groups.values()].flat();
	const visible = open && (shown.length > 0 || facet !== "");
	const show = () => {
		if (open) return;
		setText(null);
		setFacet("");
		setActive(options.findIndex((o) => o.value === value));
		setOpen(true);
	};
	const type = (typed: string) => {
		if (text === null) before.current = value;
		const named = options.some((o) => o.label !== o.value);
		const exact = options.find((o) => o.value === typed || o.label === typed);
		const searching = named && typed.trim() !== "" && !exact && search(typed).length > 0;
		setText(typed);
		setActive(searching ? 0 : -1);
		setOpen(true);
		onChange(searching ? before.current : (exact?.value ?? typed));
	};
	const pick = (option: Option) => {
		onChange(option.value);
		setText(null);
		setOpen(false);
	};
	const reveal = (block: ScrollLogicalPosition) =>
		list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block });
	// 新版浏览器的 scrollIntoView 返回 Promise，不能当作清理函数交出去
	useEffect(() => {
		void reveal("nearest");
	}, [active]);
	return (
		<Popover open={visible} onOpenChange={setOpen}>
			<PopoverAnchor asChild>
				<div className="field flex items-center pr-1.5">
					<input
						{...useField()}
						{...rest}
						ref={input}
						role="combobox"
						aria-expanded={visible}
						aria-controls={listId}
						aria-autocomplete="list"
						aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
						autoComplete="off"
						spellCheck={false}
						value={text ?? options.find((o) => o.value === value)?.label ?? value}
						className="h-12 min-w-0 flex-1 bg-transparent pl-4.5 text-base md:text-[15px]"
						onClick={show}
						onBlur={() => {
							setOpen(false);
							setText(null);
						}}
						onChange={(e) => type(e.currentTarget.value)}
						onKeyDown={(e) => {
							const option = shown[active];
							if (e.key === "ArrowDown" || e.key === "ArrowUp") {
								e.preventDefault();
								if (!visible) show();
								else setActive((active + (e.key === "ArrowDown" ? 1 : active < 0 ? 0 : -1) + shown.length) % shown.length);
							} else if (e.key === "Enter" && visible && option && !e.nativeEvent.isComposing) {
								e.preventDefault();
								pick(option);
							}
						}}
					/>
					{options.length > 0 && (
						<button
							type="button"
							tabIndex={-1}
							aria-label="展开选项"
							// 焦点留在输入框里
							onPointerDown={(e) => e.preventDefault()}
							onClick={() => {
								input.current?.focus();
								if (open) setOpen(false);
								else show();
							}}
							className="grid size-9 shrink-0 place-items-center rounded-xl"
						>
							<Icon
								name="next"
								size={18}
								className={cn("rotate-90 transition-transform duration-300 ease-spring", visible && "-rotate-90")}
							/>
						</button>
					)}
				</div>
			</PopoverAnchor>
			<PopoverContent
				className={cn(
					"w-(--radix-popover-trigger-width) min-w-[min(18rem,calc(100vw-2rem))] p-1.5",
					facets.length > 1 && "[--above:3.75rem]",
				)}
				onOpenAutoFocus={(e) => {
					e.preventDefault();
					reveal("center");
				}}
				onCloseAutoFocus={(e) => e.preventDefault()}
				collisionPadding={12}
				// 点输入框本身不算点了外面
				onInteractOutside={(e) => input.current?.parentElement?.contains(e.target as Node) && e.preventDefault()}
			>
				{facets.length > 1 && (
					// biome-ignore lint/a11y/noStaticElementInteractions: 只为了把焦点留在输入框里
					<div className="pb-1.5" onMouseDown={(e) => e.preventDefault()}>
						<Seg
							label="只看"
							value={facet}
							items={[["", "全部"], ...facets.map((f): [string, string] => [f, f])]}
							onChange={(next) => {
								setFacet(next);
								setActive(-1);
								list.current?.scrollTo({ top: 0 });
							}}
						/>
					</div>
				)}
				{/* 弹窗打开时会拦下它外面的滚动，列表自己处理 */}
				<Scroll
					viewport={list}
					id={listId}
					role="listbox"
					aria-label="选项"
					className="@container max-h-[min(24rem,calc(var(--radix-popover-content-available-height)-var(--above,0rem)-1rem))] overflow-hidden rounded-[18px]"
					onWheel={(e) => e.stopPropagation()}
					onTouchMove={(e) => e.stopPropagation()}
					onPointerDown={(e) => e.pointerType === "mouse" && e.preventDefault()}
				>
					{shown.length === 0 && <p className="px-3 py-2.5 text-mut">没有符合的</p>}
					{[...groups].map(([group, items]) => (
						// biome-ignore lint/a11y/useSemanticElements: 选项分组没有对应的元素
						<div key={group} role="group" aria-label={group || undefined}>
							{group && <div className="px-3 pt-2.5 pb-1 font-cute text-mut text-sm">{group}</div>}
							{items.map((o) => {
								const index = shown.indexOf(o);
								return (
									// biome-ignore lint/a11y/useKeyWithClickEvents: 键盘操作由输入框处理
									// biome-ignore lint/a11y/useFocusableInteractive: 焦点始终在输入框里
									<div
										key={o.value}
										id={`${listId}-${index}`}
										data-index={index}
										role="option"
										aria-selected={o.value === value}
										onClick={() => pick(o)}
										className={cn(
											"wrap-anywhere flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-[15px] transition-colors",
											o.value === value ? "bg-sun text-plum" : index === active ? "bg-lilac" : "hover:bg-lilac",
										)}
									>
										<Labelled note={o.note}>
											{o.label}
											{o.facet && (
												<Tag tone={o.tone} className="ml-2 align-middle text-ink">
													{o.facet}
												</Tag>
											)}
										</Labelled>
									</div>
								);
							})}
						</div>
					))}
				</Scroll>
			</PopoverContent>
		</Popover>
	);
}

/** 平时用不到的设置，默认收起 */
export const Advanced = ({ title = "更多设置", children }: { title?: string; children: ReactNode }) => (
	<details className="group rounded-3xl bg-off [--field:var(--paper)]">
		<summary className="flex list-none items-center gap-2 rounded-3xl px-4.5 py-3 font-cute text-lg/6.5 [&::-webkit-details-marker]:hidden">
			<Icon name="next" size={20} className="transition-transform duration-300 ease-spring group-open:rotate-90" />
			{title}
		</summary>
		<div className="flex flex-col gap-4 px-4.5 pt-1 pb-5">{children}</div>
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
			<textarea
				{...useField()}
				rows={3}
				value={text}
				placeholder="{}"
				className="field field-sizing-content block min-h-24 w-full resize-none px-4.5 py-3 font-mono text-sm"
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
		className="wrap-anywhere max-h-80 overflow-auto whitespace-pre-wrap rounded-3xl bg-field p-4 font-mono text-[13px]/relaxed"
	>
		{children}
	</pre>
);

/** 可以复制的内容，例如密钥和嵌入代码 */
export const Copyable = ({ text, label = "复制" }: { text: string; label?: string }) => (
	<div className="flex flex-col gap-2.5">
		<code className="wrap-anywhere select-all rounded-2xl bg-field px-4 py-3 font-mono text-[13px]/relaxed">{text}</code>
		<Button onClick={() => navigator.clipboard.writeText(text)}>{label}</Button>
	</div>
);

/** 表单对话框，手机上从底部升起。没有 onSave 时只用来查看 */
export function Dialog({
	title,
	onClose,
	onSave,
	saveLabel = "保存",
	actions,
	children,
}: {
	title: string;
	onClose: () => void;
	onSave?: () => Promise<unknown>;
	saveLabel?: string;
	/** 放在底部左侧的操作，例如删除 */
	actions?: ReactNode;
	children: ReactNode;
}) {
	const [state, run] = useAction();
	return (
		<BaseDialog open onOpenChange={(open) => !open && onClose()}>
			{/* 填写时误点外面不会丢掉内容 */}
			<DialogContent
				aria-describedby={undefined}
				onInteractOutside={(e) => onSave && e.preventDefault()}
				// 用键盘调整顺序时，Esc 只取消这次移动
				onEscapeKeyDown={(e) => document.querySelector("[data-dragging]") && e.preventDefault()}
			>
				<form
					className="flex min-h-0 flex-col"
					// 用 Tab 切换时浏览器不一定把整个控件滚到可见处，较高的输入框和绕回第一项时尤其如此
					onKeyUp={(e) => e.key === "Tab" && e.target instanceof HTMLElement && e.target.scrollIntoView({ block: "nearest" })}
					onSubmit={(event) => {
						event.preventDefault();
						event.stopPropagation();
						void run(async () => {
							await onSave?.();
							onClose();
						});
					}}
				>
					<DialogTitle className="px-6 pt-6 pr-18 pb-3">{title}</DialogTitle>
					<Scroll inner="flex flex-col gap-4.5 px-6 pt-1.5 pb-5">{children}</Scroll>
					<footer className="flex flex-wrap justify-end gap-2.5 px-6 pt-3 pb-[max(--spacing(6),env(safe-area-inset-bottom))]">
						{actions && <div className="mr-auto flex gap-2">{actions}</div>}
						{onSave && <Button onClick={onClose}>取消</Button>}
						<Button type="submit" kind="primary" state={state}>
							{onSave ? saveLabel : "好"}
						</Button>
					</footer>
				</form>
			</DialogContent>
		</BaseDialog>
	);
}

/** 有改动时出现的保存按钮，跟随滚动，手机上停在底部导航之上 */
export const SaveBar = ({ dirty, onSave }: { dirty: boolean; onSave: () => Promise<unknown> }) => (
	<div
		className={cn(
			"pointer-events-none sticky bottom-28 z-10 flex justify-end transition-[opacity,translate,visibility] duration-300 md:bottom-8",
			// 保存成功后先让按钮打完勾再收起
			!dirty && "invisible translate-y-3 opacity-0 delay-700",
		)}
	>
		<Button kind="primary" className="pointer-events-auto min-w-36" onClick={onSave}>
			保存
		</Button>
	</div>
);
