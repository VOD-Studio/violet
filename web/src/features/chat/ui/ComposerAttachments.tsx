import {
	Drawer,
	DrawerBody,
	DrawerContent,
	DrawerHeader,
	DrawerTitle,
	WaterButton,
	WaterMenu,
	WaterMenuContent,
	WaterMenuItem,
	WaterMenuTrigger,
} from "@violet/ui";
import { type LucideIcon, Plus } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

/** 附件面板的一项，新增附件类型时在 MessageComposer 里追加。 */
export interface ComposerAttachment {
	icon: LucideIcon;
	label: string;
	disabled?: boolean;
	onSelect: () => void;
}

/** 与 Drawer 的使用断点一致。 */
const NARROW = "(max-width: 639px)";

function subscribe(onChange: () => void) {
	const media = window.matchMedia?.(NARROW);
	media?.addEventListener("change", onChange);
	return () => media?.removeEventListener("change", onChange);
}

/** 加号按钮：手机上从底部升起面板，宽屏是小菜单。 */
export function ComposerAttachments({ items }: { items: readonly ComposerAttachment[] }) {
	const [open, setOpen] = useState(false);
	const narrow = useSyncExternalStore(
		subscribe,
		() => Boolean(window.matchMedia?.(NARROW).matches),
		() => false,
	);
	const trigger = {
		"aria-label": "添加附件",
		title: "添加附件",
		iconOnly: true,
		variant: "ghost",
		children: <Plus className="size-6" />,
		className: "text-muted-foreground",
	} as const;

	if (!narrow) {
		return (
			<WaterMenu modal={false}>
				<WaterMenuTrigger asChild>
					<WaterButton {...trigger} />
				</WaterMenuTrigger>
				<WaterMenuContent className="chat-lake" align="start" side="top">
					{items.map(({ icon: Icon, label, disabled, onSelect }) => (
						<WaterMenuItem key={label} disabled={disabled} onSelect={onSelect}>
							<Icon />
							{label}
						</WaterMenuItem>
					))}
				</WaterMenuContent>
			</WaterMenu>
		);
	}
	return (
		<Drawer open={open} onOpenChange={setOpen}>
			<WaterButton
				{...trigger}
				aria-haspopup="dialog"
				aria-expanded={open}
				onClick={() => setOpen(true)}
			/>
			<DrawerContent className="chat-lake" aria-describedby={undefined}>
				<DrawerHeader>
					<DrawerTitle>添加附件</DrawerTitle>
				</DrawerHeader>
				<DrawerBody>
					<ul className="grid grid-cols-4 gap-2 pb-2">
						{items.map(({ icon: Icon, label, disabled, onSelect }) => (
							<li key={label}>
								<button
									type="button"
									disabled={disabled}
									onClick={() => {
										setOpen(false);
										onSelect();
									}}
									className="group/attachment flex w-full flex-col items-center gap-2 rounded-xl py-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40"
								>
									<span className="grid size-13 place-items-center rounded-full bg-muted transition-colors group-hover/attachment:bg-selected group-active/attachment:bg-selected-hover">
										<Icon className="size-5" />
									</span>
									{label}
								</button>
							</li>
						))}
					</ul>
				</DrawerBody>
			</DrawerContent>
		</Drawer>
	);
}
