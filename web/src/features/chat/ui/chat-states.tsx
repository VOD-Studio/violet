/**
 * 空态与骨架屏：无选中会话、会话列表空、消息空与加载占位。
 */

import { Button, iconProps, Spinner } from "@violet/ui";

import { cn } from "cn";
import { MessageCircle, Plus } from "lucide-react";

export function EmptyConversation({ onCreate }: { onCreate: () => void }) {
	return (
		<div className="flex flex-1 items-center justify-center p-8">
			<div className="max-w-sm text-center">
				<div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-secondary text-muted-foreground">
					<MessageCircle className="size-7" />
				</div>
				<h2 className="mt-5 text-xl font-semibold text-foreground">开始一段对话</h2>
				<p className="mt-2 text-sm leading-6 text-muted-foreground">
					选择左侧会话继续聊天，或与朋友开启新的对话。
				</p>
				<div className="mt-5 flex justify-center">
					<Button onClick={onCreate} size="sm">
						<Plus className="size-4" />
						新建会话
					</Button>
				</div>
			</div>
		</div>
	);
}

export function ConversationEmpty({ onCreate }: { onCreate: () => void }) {
	return (
		<div className="px-4 py-10 text-center">
			<MessageCircle className="mx-auto size-5 text-muted-foreground" />
			<p className="mt-2.5 text-xs font-medium">还没有会话</p>
			<p className="mt-0.5 text-xs text-muted-foreground">发起一次私聊即可建立连接。</p>
			<Button
				className="mt-3.5 h-8 px-3 text-xs"
				onClick={onCreate}
				size="sm"
				variant="outline"
			>
				<Plus {...iconProps(14)} />
				新建会话
			</Button>
		</div>
	);
}

export function ConversationSkeleton() {
	return (
		<div className="space-y-2 px-1 py-1">
			{Array.from({ length: 5 }, (_, index) => (
				<div className="flex items-center gap-3 p-2" key={index}>
					<div className="size-9 animate-pulse rounded-full bg-secondary/80" />
					<div className="flex-1 space-y-1.5">
						<div className="h-3 w-2/3 animate-pulse rounded bg-secondary/80" />
						<div className="h-2 w-1/2 animate-pulse rounded bg-secondary/60" />
					</div>
				</div>
			))}
		</div>
	);
}

export function MessageSkeleton() {
	const widths = ["w-44", "w-56", "w-36", "w-64", "w-48"];
	return (
		<div role="status" aria-label="正在加载消息" className="space-y-4 py-2">
			<div className="flex justify-center">
				<span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-xs">
					<Spinner size={16} aria-hidden="true" />
					正在加载消息…
				</span>
			</div>
			{widths.map((width, index) => (
				<div
					className={cn("flex items-end gap-2.5", index % 2 === 1 && "flex-row-reverse")}
					key={width}
				>
					{index % 2 === 0 && (
						<div className="size-9 shrink-0 animate-pulse rounded-full border border-border/40 bg-card/90" />
					)}
					<div
						className={cn(
							"h-11 animate-pulse rounded-2xl border border-border/50 bg-card/90 shadow-xs",
							width,
						)}
					/>
				</div>
			))}
		</div>
	);
}

export function MessageEmpty() {
	return (
		<div className="px-6 py-8 text-center">
			<MessageCircle className="mx-auto size-6 text-muted-foreground" />
			<p className="mt-3 text-sm font-medium text-foreground">还没有消息</p>
			<p className="mt-1 text-sm text-muted-foreground">发一条消息，开始对话吧。</p>
		</div>
	);
}
