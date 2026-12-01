import type { AdminSectionId } from "@entities/admin-stats/model/navigation";
import { Popover, PopoverContent } from "@violet/ui";
import { Popover as PopoverPrimitive, Slot } from "radix-ui";
import {
	type Dispatch,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { AdminNavSection } from "../model/navigation";
import "./admin-rail-flyout.css";

/** 悬停预览可随指针切换，钉住后只接受点击、键盘或显式关闭。 */
export interface RailFlyoutState {
	id: AdminSectionId;
	/** 钉住后指针穿过其他分区不切换，Esc 或外部点击仍可关闭。 */
	pinned: boolean;
}

/** 浮卡的打开分区由轨道持有，以便栏目数据和键盘入口始终指向同一按钮。 */
export interface AdminRailFlyoutProps {
	sections: readonly AdminNavSection[];
	desktop: boolean;
	currentSection: AdminSectionId;
	flyout: RailFlyoutState | null;
	setFlyout: Dispatch<SetStateAction<RailFlyoutState | null>>;
	/** 概览可直接导航；其余触发器是按钮。两者都须透传原生事件和 ARIA 属性。 */
	renderTrigger: (section: AdminNavSection) => ReactElement;
	/** 只渲染当前分区；退场沿用关闭前的内容，不展示下一次查询的结果。 */
	renderPanel: (section: AdminNavSection) => ReactNode;
}

/**
 * 各分区共用一张非模态浮卡；切换按钮只移动锚点，不重播整张卡的入场。
 *
 * @remarks Portal 紧跟当前按钮，Tab 可由按钮直接进入栏目。悬停预览不抢焦点，
 * 键盘或点击钉住后按 Esc 才将焦点还给打开它的按钮。
 */
export function AdminRailFlyout({
	sections,
	desktop,
	currentSection,
	flyout,
	setFlyout,
	renderTrigger,
	renderPanel,
}: AdminRailFlyoutProps) {
	const id = useId();
	const [target, setTarget] = useState<{ button: HTMLElement; portal: HTMLDivElement } | null>(
		null,
	);
	const panel = useRef<HTMLDivElement>(null);
	const timer = useRef<number>(undefined);
	const activated = useRef(false);
	const awaitingTodayMove = useRef(false);
	const tabbing = useRef(false);
	const last = useRef<{ label: string; content: ReactNode } | null>(null);
	const section = flyout && sections.find((item) => item.id === flyout.id);
	const content = section ? renderPanel(section) : last.current?.content;
	useLayoutEffect(() => {
		if (section) last.current = { label: section.label, content };
	}, [section, content]);
	const stopTimer = () => clearTimeout(timer.current);
	useEffect(() => () => clearTimeout(timer.current), []);
	useEffect(() => {
		const button = target?.button;
		if (!section || !button || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver((entries) => {
			if (entries.at(-1)?.isIntersecting === false) {
				setFlyout((current) => (current?.id === section.id ? null : current));
			}
		});
		observer.observe(button);
		return () => observer.disconnect();
	}, [section, target, setFlyout]);

	const dismiss = () => {
		stopTimer();
		setFlyout(null);
	};
	const show = (item: AdminNavSection, button: HTMLElement, pinned: boolean) => {
		const slot = button.parentElement;
		if (!slot) return;
		const portal = target?.portal ?? document.createElement("div");
		if (portal.parentElement !== slot) {
			const card = panel.current;
			// 只在跨按钮交接时过渡 Popper 的定位；滚动/碰撞修正保持即时。
			if (card?.dataset.state === "open") portal.setAttribute("data-rail-travel", "");
			if (portal.isConnected && typeof slot.moveBefore === "function") {
				slot.moveBefore(portal, null);
			} else {
				const focus = document.activeElement;
				const restore = focus instanceof HTMLElement && portal.contains(focus);
				slot.append(portal);
				if (restore) focus.focus({ preventScroll: true });
			}
			if (card) {
				// 提交旧位置，下一次 Floating UI 写入新坐标时由独立的外壳平移。
				card.parentElement?.getBoundingClientRect();
			}
		}
		portal.ontransitionend = (event) => {
			if (event.target === portal.firstElementChild && event.propertyName === "transform") {
				portal.removeAttribute("data-rail-travel");
			}
		};
		if (!panel.current) portal.removeAttribute("data-rail-travel");
		if (target?.button !== button) setTarget({ button, portal });
		activated.current = pinned;
		setFlyout({ id: item.id, pinned });
	};
	const enter = (event: PointerEvent<HTMLElement>, item: AdminNavSection) => {
		stopTimer();
		if (!desktop || event.pointerType === "touch" || flyout?.pinned || flyout?.id === item.id) {
			return;
		}
		const button = event.currentTarget;
		if (flyout) show(item, button, false);
		else timer.current = window.setTimeout(() => show(item, button, false), 90);
	};
	const leave = () => {
		stopTimer();
		if (!flyout || flyout.pinned || panel.current?.contains(document.activeElement)) return;
		// 浮卡和按钮间留有空隙；指针到达另一边时取消收回。
		timer.current = window.setTimeout(dismiss, 160);
	};

	return (
		<Popover open={!!section} onOpenChange={(next) => !next && dismiss()}>
			{sections.map((item) => {
				const directLink = item.id === "overview" && currentSection !== "overview";
				const todayButton = item.id === "overview" && !directLink;
				return (
					<div key={item.id} className="admin-rail__slot">
						<Slot.Root
							aria-haspopup={directLink ? undefined : "dialog"}
							aria-expanded={directLink ? undefined : flyout?.id === item.id}
							aria-controls={flyout?.id === item.id ? id : undefined}
							onPointerEnter={(event) => {
								if (todayButton) {
									stopTimer();
									awaitingTodayMove.current = true;
								} else enter(event, item);
							}}
							onPointerMove={
								todayButton
									? (event) => {
											// 原位置的链接换成摘要按钮时也会触发 enter，但指针并没有移入。
											if (!awaitingTodayMove.current) return;
											if (!event.movementX && !event.movementY) return;
											awaitingTodayMove.current = false;
											enter(event, item);
										}
									: undefined
							}
							onPointerLeave={leave}
							onPointerDown={() => {
								tabbing.current = false;
							}}
							onKeyDown={(event) => {
								tabbing.current = event.key === "Tab";
							}}
							onClick={(event) => {
								awaitingTodayMove.current = false;
								if (directLink || (flyout?.id === item.id && flyout.pinned)) {
									dismiss();
								} else {
									stopTimer();
									show(item, event.currentTarget, true);
								}
							}}
						>
							{renderTrigger(item)}
						</Slot.Root>
					</div>
				);
			})}
			{target && <PopoverPrimitive.Anchor virtualRef={{ current: target.button }} />}
			<PopoverContent
				ref={panel}
				id={id}
				container={target?.portal}
				side={desktop ? "right" : "bottom"}
				align="start"
				alignOffset={desktop ? -11 : 0}
				sideOffset={desktop ? 12 : 8}
				collisionPadding={12}
				aria-label={`${section?.label ?? last.current?.label}分区`}
				className="admin-rail__flyout"
				inert={!section}
				aria-hidden={!section}
				onOpenAutoFocus={(event) => event.preventDefault()}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					if (activated.current && document.activeElement === document.body) {
						target?.button.focus({ preventScroll: true });
					}
				}}
				onInteractOutside={(event) => {
					const outside = event.target;
					// 点击轨上的另一按钮由该按钮接管，不要在 pointerdown 和 click 之间先关闭。
					if (
						outside instanceof Element &&
						!tabbing.current &&
						outside.closest(".admin-rail__slot")?.parentElement ===
							target?.button.parentElement?.parentElement
					) {
						event.preventDefault();
					}
				}}
				onEscapeKeyDown={() => {
					if (activated.current || panel.current?.contains(document.activeElement)) {
						target?.button.focus({ preventScroll: true });
					}
				}}
				onPointerEnter={stopTimer}
				onPointerLeave={leave}
				onBlur={(event) => {
					if (tabbing.current && !event.currentTarget.contains(event.relatedTarget)) {
						dismiss();
					}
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
				{content}
				<PopoverPrimitive.Arrow width={12} height={6} className="fill-popover" />
			</PopoverContent>
		</Popover>
	);
}
