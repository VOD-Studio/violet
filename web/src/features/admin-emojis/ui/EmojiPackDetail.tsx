import type { EmojiGroup } from "@entities/emoji/model/types";
import { Button, iconProps, Label, Switch, Tag } from "@violet/ui";
import { cn } from "cn";
import { ChevronLeft, Lock, Pencil, Trash2 } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";
import { toast } from "sonner";
import { useSetEmojiGroupSize, useUpdateEmojiGroup } from "../api/mutations";
import { EmojiPackEmojis } from "./EmojiPackEmojis";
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

/** 两档的说明与示意尺寸，与前台 emoji-size 的取值一致（小表情 20 / 40，贴纸 28 / 120）。 */
const SIZE_OPTIONS = [
	{ value: 1, label: "小表情", hint: "行内 20px，跟着文字排；单独发送 40px", sample: "size-5" },
	{
		value: 2,
		label: "贴纸",
		hint: "单独发送 120px、不套气泡；夹在文字里缩到 28px",
		sample: "size-10",
	},
] as const;

/**
 * EmojiPackDetail - 右栏：当前包的名称、来源、启停，尺寸档位，效果预览与表情网格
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
	// 单选组的键盘约定：整组只占一个 Tab 位，方向键与 Home/End 在两档间移动并选中。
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

	const sample = group.emojis?.[0];

	return (
		<section aria-label={`${group.name} 详情`} className="min-w-0 space-y-4">
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="-ml-2 lg:hidden"
				leftIcon={<ChevronLeft {...iconProps(14)} />}
				onClick={onBack}
			>
				返回表情包
			</Button>

			<div className="space-y-4 rounded-xl border p-5">
				<header className="flex flex-wrap items-start gap-4">
					<div className="min-w-0 flex-1 space-y-1">
						<h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
							{group.name}
							<Tag>{source.label}</Tag>
						</h2>
						<p className="text-xs text-muted-foreground">{source.description}</p>
					</div>
					<div className="flex items-center gap-2 text-sm">
						<Switch
							id={`emoji-pack-enabled-${group.id}`}
							checked={group.is_enabled}
							disabled={!canManageGroup || update.isPending}
							onCheckedChange={toggleEnabled}
						/>
						<Label htmlFor={`emoji-pack-enabled-${group.id}`}>在评论与聊天里可用</Label>
					</div>
					{canManageGroup ? (
						<div className="flex gap-1">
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
				</header>
				{!group.is_enabled ? (
					<p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
						停用后选择器里不再出现这个包，已经发出的评论和消息里的表情照常显示。
					</p>
				) : null}

				{!isText ? (
					<div
						role="radiogroup"
						aria-label="尺寸"
						className="grid gap-2 sm:grid-cols-2"
						onKeyDown={handleSizeKeyDown}
					>
						{SIZE_OPTIONS.map((option, index) => {
							const checked = size === option.value;
							const hintId = `emoji-pack-size-${group.id}-${option.value}`;
							return (
								<button
									key={option.value}
									type="button"
									role="radio"
									aria-checked={checked}
									aria-label={option.label}
									aria-describedby={hintId}
									ref={(el) => {
										sizeRefs.current[index] = el;
									}}
									tabIndex={checked ? 0 : -1}
									disabled={!canManageGroup}
									aria-busy={setSize.isPending || undefined}
									onClick={() => changeSize(String(option.value))}
									className={cn(
										"flex items-center gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
										checked ? "border-primary bg-primary/5" : "hover:bg-muted",
									)}
								>
									<span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted">
										{sample?.url ? (
											<img
												src={sample.url}
												alt=""
												className={cn("object-contain", option.sample)}
											/>
										) : null}
									</span>
									<span className="min-w-0">
										<b className="block text-sm font-medium">{option.label}</b>
										<small
											id={hintId}
											className="block text-xs text-muted-foreground"
										>
											{option.hint}
										</small>
									</span>
								</button>
							);
						})}
					</div>
				) : null}
				{isBili ? (
					<p className="flex items-start gap-1.5 text-xs text-muted-foreground">
						<Lock {...iconProps(14)} aria-hidden="true" className="mt-px shrink-0" />
						名称与图片由同步维护；尺寸默认取
						B站的设置，可以在这里改，同步不会覆盖你的修改。
					</p>
				) : null}
			</div>

			<EmojiPackPreview group={group} size={size} />

			<div className="rounded-xl border p-5">
				<EmojiPackEmojis
					key={group.id}
					group={group}
					searchQuery={searchQuery}
					canUpload={canCreateEmoji && !isBili}
					canEdit={canCreateEmoji}
					canDelete={canDeleteEmoji}
				/>
			</div>
		</section>
	);
}
