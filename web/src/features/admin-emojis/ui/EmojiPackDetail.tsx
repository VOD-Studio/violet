import type { EmojiGroup } from "@entities/emoji/model/types";
import { Button, iconProps, Label, Segmented, Switch } from "@violet/ui";
import { ChevronLeft, Pencil, Trash2 } from "lucide-react";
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

const SIZE_HINTS = {
	1: "跟着文字排，单独发送时放大一档。",
	2: "比小表情大一档；只发表情时再放大、不套气泡。",
} as const;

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

	const changeSize = (next: string) => {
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
			className="min-w-0 space-y-5 rounded-xl border p-5"
		>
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

			<header className="flex flex-wrap items-start gap-4">
				<div className="min-w-0 flex-1 space-y-1">
					<h2 className="text-lg font-semibold">{group.name}</h2>
					<p className="text-xs text-muted-foreground">
						{source.label} · {source.description}
					</p>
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
				<div className="space-y-2">
					<Segmented
						value={String(size)}
						onValueChange={changeSize}
						disabled={!canManageGroup || setSize.isPending}
						segments={[
							{ value: "1", label: "小表情" },
							{ value: "2", label: "贴纸" },
						]}
					/>
					<p className="text-xs text-muted-foreground">
						{SIZE_HINTS[size]}
						{isBili
							? " 名称与图片由同步维护；尺寸默认取 B站的设置，可以在这里改，同步不会覆盖你的修改。"
							: ""}
					</p>
				</div>
			) : null}

			<EmojiPackPreview group={group} size={size} />

			<EmojiPackEmojis
				key={group.id}
				group={group}
				searchQuery={searchQuery}
				canUpload={canCreateEmoji && !isBili}
				canEdit={canCreateEmoji}
				canDelete={canDeleteEmoji}
			/>
		</section>
	);
}
