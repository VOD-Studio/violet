import type { AdminSectionId } from "@entities/admin-stats/model/navigation";
import { Popover, PopoverContent, PopoverTrigger } from "@violet/ui";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
	type Dispatch,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useRef,
} from "react";
import type { AdminNavSection } from "../model/navigation";

/** 悬停预览可随指针切换，钉住后只接受点击、键盘或显式关闭。 */
export interface RailFlyoutState {
	id: AdminSectionId;
	pinned: boolean;
}

interface AdminRailFlyoutProps {
	section: AdminNavSection;
	desktop: boolean;
	flyout: RailFlyoutState | null;
	setFlyout: Dispatch<SetStateAction<RailFlyoutState | null>>;
	trigger: ReactElement;
	children: ReactNode;
}

/** 非模态栏目浮卡。Portal 紧跟触发器，Tab 能按页面顺序进入并从另一端离开。 */
export function AdminRailFlyout({
	section,
	desktop,
	flyout,
	setFlyout,
	trigger,
	children,
}: AdminRailFlyoutProps) {
	const open = flyout?.id === section.id;
	const host = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const timer = useRef<number>(undefined);
	const activated = useRef(false);
	const tabbing = useRef(false);
	const stopTimer = () => clearTimeout(timer.current);
	useEffect(() => () => clearTimeout(timer.current), []);

	const dismiss = () => {
		stopTimer();
		setFlyout((current) => (current?.id === section.id ? null : current));
	};
	const enter = (event: PointerEvent) => {
		stopTimer();
		if (!desktop || event.pointerType === "touch" || flyout?.pinned || open) return;
		activated.current = false;
		timer.current = window.setTimeout(
			() => {
				setFlyout((current) =>
					current?.pinned ? current : { id: section.id, pinned: false },
				);
			},
			flyout ? 0 : 90,
		);
	};
	const leave = () => {
		stopTimer();
		if (!open || flyout.pinned || panel.current?.contains(document.activeElement)) return;
		// 浮卡和按钮间留有空隙；指针到达另一边时取消收回。
		timer.current = window.setTimeout(() => {
			setFlyout((current) =>
				current?.id === section.id && !current.pinned ? null : current,
			);
		}, 160);
	};

	return (
		<div className="admin-rail__slot" ref={host}>
			<Popover open={open} onOpenChange={(next) => !next && dismiss()}>
				<PopoverTrigger
					asChild
					ref={button}
					onPointerEnter={enter}
					onPointerLeave={leave}
					onClick={(event) => {
						// 预览已打开时的第一次点击是钉住，不是 Radix 的 toggle close。
						event.preventDefault();
						stopTimer();
						activated.current = true;
						setFlyout((current) =>
							current?.id === section.id && current.pinned
								? null
								: { id: section.id, pinned: true },
						);
					}}
				>
					{trigger}
				</PopoverTrigger>
				<PopoverContent
					ref={panel}
					container={host.current}
					side={desktop ? "right" : "bottom"}
					align="start"
					sideOffset={desktop ? 12 : 8}
					collisionPadding={12}
					aria-label={`${section.label}分区`}
					className="admin-rail__flyout"
					inert={!open}
					onOpenAutoFocus={(event) => event.preventDefault()}
					onCloseAutoFocus={(event) => {
						if (!activated.current) event.preventDefault();
					}}
					onEscapeKeyDown={() => {
						if (activated.current || panel.current?.contains(document.activeElement)) {
							button.current?.focus({ preventScroll: true });
						}
					}}
					onPointerEnter={stopTimer}
					onPointerLeave={leave}
					onBlur={(event) => {
						if (tabbing.current && event.relatedTarget === button.current) dismiss();
						tabbing.current = false;
					}}
					onKeyDownCapture={(event) => {
						// Radix 的非模态 FocusScope 也会循环首尾；这里保留浏览器原生 Tab 默认动作。
						if (event.key === "Tab") {
							tabbing.current = true;
							event.stopPropagation();
						}
					}}
				>
					{children}
					<PopoverPrimitive.Arrow width={12} height={6} className="fill-popover" />
				</PopoverContent>
			</Popover>
		</div>
	);
}
