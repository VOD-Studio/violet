import { BackLink } from "@shared/ui/back-link";
import { WaterButton } from "@violet/ui";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import styles from "./LakePage.module.css";

/** 湖面页面的正文（`main`）：居中、给固定的顶栏让出位置。 */
export function LakePage({ className, ...props }: ComponentProps<"main">) {
	return <main className={cn(styles.page, className)} {...props} />;
}

export interface LakeHeadProps {
	title: string;
	/** 标题下面的一句，通常是数量。省略时不留位置；还没取到时传空串，先占住一行。 */
	detail?: ReactNode;
	/** 筛选和切换，宽屏在右边，窄屏在下面。 */
	children?: ReactNode;
	/** 筛选很短时，窄屏也和标题排在一行。 */
	inline?: boolean;
}

/** 页头：大标题、一句数量、右边的筛选。 */
export function LakeHead({ title, detail, children, inline = false }: LakeHeadProps) {
	return (
		<header className={cn(styles.head, inline && styles.inline)}>
			<div className={styles.titles}>
				<h1>{title}</h1>
				{detail !== undefined && (
					<p role="status" className={styles.detail}>
						{detail}
					</p>
				)}
			</div>
			{children && <div className={styles.tools}>{children}</div>}
		</header>
	);
}

/** 页面下半截的一整块岸：比正文宽，伸到屏幕两边，圆角很大。里面的内容仍和正文对齐。 */
export function LakeSheet({ className, children, ...props }: ComponentProps<"section">) {
	return (
		<section className={cn(styles.sheet, className)} {...props}>
			<div className={styles.sheetBody}>{children}</div>
		</section>
	);
}

export interface LakeBackProps extends Pick<ComponentProps<typeof BackLink>, "to" | "history"> {
	label: string;
}

/** 页头上面那一颗「全部……」，回到上一级。 */
export function LakeBack(props: LakeBackProps) {
	return <BackLink {...props} className={styles.back} />;
}

export interface LakeNoticeProps {
	title: string;
	description?: ReactNode;
	/** 一个出口，例如「清掉筛选」。 */
	action?: ReactNode;
	className?: string;
}

/** 空的、没找到和出错时的样子：三道水纹，一句发生了什么，一句现在能做什么。 */
export function LakeNotice({ title, description, action, className }: LakeNoticeProps) {
	return (
		<div role="status" className={cn(styles.notice, className)}>
			<svg viewBox="0 0 220 70" aria-hidden="true" className={styles.ripples}>
				<path d="M6 20q50-9 104-2 52 6 98-3-44 14-98 9Q56 18 6 20z" />
				<path d="M46 42q36-6 72-1 30 4 56-2-26 10-56 7-36-6-72-4z" />
				<path d="M84 60q18-4 36-1 14 3 26-1-12 7-26 5-18-4-36-3z" />
			</svg>
			<h2>{title}</h2>
			{description && <p>{description}</p>}
			{action && <div className={styles.action}>{action}</div>}
		</div>
	);
}

export interface LakeRetryProps {
	/** @default "没加载出来" */
	title?: string;
	/** @default "可能是网断了一下。刚才选的都还在。" */
	description?: string;
	retrying?: boolean;
	onRetry: () => void;
	className?: string;
}

/** 请求失败，重试后选过的都还在。 */
export function LakeRetry({
	title = "没加载出来",
	description = "可能是网断了一下。刚才选的都还在。",
	retrying = false,
	onRetry,
	className,
}: LakeRetryProps) {
	return (
		<LakeNotice
			title={title}
			description={description}
			className={className}
			action={
				<WaterButton loading={retrying} onClick={onRetry}>
					再试一次
				</WaterButton>
			}
		/>
	);
}

/** 内容还没到时占位的一块，光从上面扫过去。大小由 `className` 或 `style` 给。 */
export function Shimmer({ className, ...props }: ComponentProps<"span">) {
	return <span aria-hidden="true" className={cn(styles.shimmer, className)} {...props} />;
}
