import type { EmojiGroup } from "@entities/emoji/model/types";
import {
	Button,
	iconProps,
	Label,
	Popover,
	PopoverContent,
	PopoverTrigger,
	ScrollArea,
	Switch,
	Tag,
} from "@violet/ui";
import { cn } from "cn";
import { ChevronLeft, Eye, Lock, Pencil, Trash2 } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { toast } from "sonner";
import { useSetEmojiGroupSize, useUpdateEmojiGroup } from "../api/mutations";
import { EmojiPackEmojis } from "./EmojiPackEmojis";
import { PackCover } from "./EmojiPackList";
import { EmojiPackPreview } from "./EmojiPackPreview";
import { packSize, packSource, TEXT_GROUP_TYPE } from "./emoji-pack";

interface EmojiPackDetailProps {
	group: EmojiGroup;
	searchQuery: string;
	canManageGroup: boolean;
	canCreateEmoji: boolean;
	canDeleteEmoji: boolean;
	onEdit: (group: EmojiGroup) => void;
	onDelete: (group: EmojiGroup) => void;
	/** 窄屏从详情回到包列表 */
	onBack: () => void;
}

const SIZE_OPTIONS = [
	{ value: 1, label: "小表情", hint: "行内 20px，跟着文字排；单独发送 40px" },
	{ value: 2, label: "贴纸", hint: "单独发送 120px、不套气泡；夹在文字里缩到 28px" },
] as const;

/**
 * EmojiPackDetail - 右栏主舞台
 *
 * 顶部单行控制条收口包名、档位切换、按需效果预览、启用开关与编辑/删除；
 * 主体直接让给表情网格，告别臃肿的常驻大卡片与占位预览框。
 */
export function EmojiPackDetail({
	group,
	searchQuery,
	canManageGroup,
	canCreateEmoji,
	canDeleteEmoji,
	onEdit,
	onDelete,
	onBack,
}: EmojiPackDetailProps) {
	const update = useUpdateEmojiGroup();
	const setSize = useSetEmojiGroupSize();
	const source = packSource(group);
	const isText = group.type === TEXT_GROUP_TYPE;
	const isBili = group.source === "bilibili";
	const size = setSize.isPending && setSize.variables ? setSize.variables.size : packSize(group);

	const toggleEnabled = (enabled: boolean) => {
		update.mutate(
			{ id: group.id, name: group.name, body: { is_enabled: enabled } },
			{
				onSuccess: () =>
					toast.success(enabled ? `已启用「${group.name}」` : `已停用「${group.name}」`),
				onError: (err) => toast.error(err.message),
			},
		);
	};

	const sizeRefs = useRef<(HTMLButtonElement | null)[]>([]);
	const handleSizeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const current = SIZE_OPTIONS.findIndex((option) => option.value === size);
		const last = SIZE_OPTIONS.length - 1;
		let next: number;
		switch (event.key) {
			case "ArrowRight":
			case "ArrowDown":
				next = current >= last ? 0 : current + 1;
				break;
			case "ArrowLeft":
			case "ArrowUp":
				next = current <= 0 ? last : current - 1;
				break;
			case "Home":
				next = 0;
				break;
			case "End":
				next = last;
				break;
			default:
				return;
		}
		event.preventDefault();
		sizeRefs.current[next]?.focus();
		changeSize(String(SIZE_OPTIONS[next].value));
	};

	const changeSize = (next: string) => {
		if (!canManageGroup || setSize.isPending) return;
		const value = next === "2" ? 2 : 1;
		if (value === packSize(group)) return;
		setSize.mutate(
			{ id: group.id, size: value },
			{
				onSuccess: () => toast.success(value === 2 ? "已改为贴纸" : "已改为小表情"),
				onError: (err) => toast.error(err.message),
			},
		);
	};

	return (
		<section
			aria-label={`${group.name} 详情`}
			className="flex h-full min-h-0 min-w-0 flex-col bg-card"
		>
			<header className="shrink-0 space-y-2.5 border-b border-border px-5 py-3.5">
				<div className="flex flex-wrap items-center gap-3">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						iconOnly
						className="-ml-1.5 lg:hidden"
						aria-label="返回表情包"
						onClick={onBack}
					>
						<ChevronLeft {...iconProps(16)} />
					</Button>

					<PackCover group={group} className="hidden sm:flex" />

					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-center gap-2">
							<h2 className="truncate text-base font-semibold text-foreground">
								{group.name}
							</h2>
							<Tag size="sm">{source.label}</Tag>
							{!group.is_enabled ? (
								<Tag size="sm" tone="neutral">
									已停用
								</Tag>
							) : null}
						</div>
						<p className="mt-0.5 truncate text-xs text-muted-foreground">
							{isBili ? (
								<span className="inline-flex items-center gap-1">
									<Lock {...iconProps(12)} aria-hidden="true" />
									名称与图片由 B站同步维护，此处修改的尺寸不受同步覆盖
								</span>
							) : (
								source.description
							)}
						</p>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						{!isText ? (
							<div
								role="radiogroup"
								aria-label="尺寸"
								className="inline-flex items-center rounded-lg bg-muted p-0.5"
								onKeyDown={handleSizeKeyDown}
							>
								{SIZE_OPTIONS.map((option, index) => {
									const checked = size === option.value;
									return (
										<button
											key={option.value}
											type="button"
											role="radio"
											aria-checked={checked}
											aria-label={option.label}
											title={option.hint}
											ref={(el) => {
												sizeRefs.current[index] = el;
											}}
											tabIndex={checked ? 0 : -1}
											disabled={!canManageGroup}
											aria-busy={setSize.isPending || undefined}
											onClick={() => changeSize(String(option.value))}
											className={cn(
												"rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60",
												checked
													? "bg-card text-foreground shadow-soft"
													: "text-muted-foreground hover:text-foreground",
											)}
										>
											{option.label}
										</button>
									);
								})}
							</div>
						) : null}

						<Popover>
							<PopoverTrigger asChild>
								<Button
									type="button"
									variant="outline"
									size="sm"
									leftIcon={<Eye {...iconProps(14)} />}
								>
									预览
								</Button>
							</PopoverTrigger>
							<PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)]">
								<EmojiPackPreview group={group} size={size} />
							</PopoverContent>
						</Popover>

						<span aria-hidden="true" className="hidden h-4 w-px bg-border sm:block" />

						<div className="flex items-center gap-1.5">
							<Switch
								id={`emoji-pack-enabled-${group.id}`}
								checked={group.is_enabled}
								disabled={!canManageGroup || update.isPending}
								onCheckedChange={toggleEnabled}
							/>
							<Label
								htmlFor={`emoji-pack-enabled-${group.id}`}
								className="text-xs text-muted-foreground"
							>
								可用
							</Label>
						</div>

						{canManageGroup ? (
							<div className="flex items-center gap-0.5">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									iconOnly
									aria-label={`编辑「${group.name}」`}
									onClick={() => onEdit(group)}
								>
									<Pencil {...iconProps(14)} />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									iconOnly
									className="text-destructive hover:text-destructive"
									aria-label={`删除「${group.name}」`}
									onClick={() => onDelete(group)}
								>
									<Trash2 {...iconProps(14)} />
								</Button>
							</div>
						) : null}
					</div>
				</div>

				{!group.is_enabled ? (
					<p className="rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
						停用后选择器里不再出现这个包，已经发出的评论和消息里的表情照常显示。
					</p>
				) : null}
			</header>

			<ScrollArea
				aria-label={`${group.name} 表情网格`}
				className="min-h-0 flex-1 [--v-scroll-area-padding:1rem_1.25rem_1.5rem] [--v-scroll-area-surface:var(--card)]"
			>
				<EmojiPackEmojis
					key={group.id}
					group={group}
					searchQuery={searchQuery}
					canUpload={canCreateEmoji && !isBili}
					canEdit={canCreateEmoji}
					canDelete={canDeleteEmoji}
				/>
			</ScrollArea>
		</section>
	);
}
