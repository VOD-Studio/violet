import type { BadgeProps } from "@violet/ui";
import type { OrphanCandidateState } from "../model/types";

/**
 * 将字节数格式化为紧凑的可读容量字符串（B / KB / MB / GB）。
 */
export function formatMediaBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * 从未知异常对象中提取用户可读的错误信息。
 */
export function getMediaErrorMessage(error: unknown, fallback: string): string {
	if (error instanceof Error && error.message.trim().length > 0) {
		return error.message;
	}
	return fallback;
}

/** 孤儿候选三类状态的展示标签与语义徽章色调 */
export const ORPHAN_STATE_META: Record<
	OrphanCandidateState,
	{ label: string; tone: NonNullable<BadgeProps["tone"]>; description: string }
> = {
	eligible: {
		label: "可清理",
		tone: "ok",
		description: "已完成全站核对且超出保护期",
	},
	protected: {
		label: "保护期内",
		tone: "warning",
		description: "零引用但仍在保护窗口内",
	},
	undetermined: {
		label: "无法判定",
		tone: "off",
		description: "尚未完成核对或存在未归一路径",
	},
};

/** 保护期筛选选项（单位：天） */
export const PROTECTION_WINDOW_OPTIONS: { value: string; label: string }[] = [
	{ value: "7", label: "保护期 7 天" },
	{ value: "14", label: "保护期 14 天" },
	{ value: "30", label: "保护期 30 天" },
	{ value: "60", label: "保护期 60 天" },
];

/** 引用保护语义标签映射（草稿 / 已发布 / 历史版本 / 活跃引用） */
export function getProtectionBadge(protection: string): {
	label: string;
	tone: NonNullable<BadgeProps["tone"]>;
} {
	switch (protection) {
		case "draft":
			return { label: "草稿受保护", tone: "accent" };
		case "published":
			return { label: "已发布受保护", tone: "ok" };
		case "history":
			return { label: "历史版本受保护", tone: "warning" };
		default:
			return { label: "活跃引用", tone: "neutral" };
	}
}
