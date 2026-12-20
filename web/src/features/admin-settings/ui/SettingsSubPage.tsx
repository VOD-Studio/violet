import { PageShell } from "@features/admin-layout/ui/PageShell";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { PermissionGuard } from "@features/auth/ui/PermissionGuard";
import { Button } from "@violet/ui";

import { type FormEventHandler, type ReactNode, useId, useRef } from "react";
import { SettingsSaveBar } from "./SettingsSaveBar";

/**
 * SettingsSubPage - 设置子页外壳
 *
 * 各设置子页共享同一布局骨架：PageShell 包裹 + 加载中分支 + form。
 * 保存按钮放 PageShell action（sticky 标题区右侧），通过 form 属性关联表单，
 * 无需滚动到底部即可提交。
 * 本组件消除 6 个子页重复的外壳样板，子页只关心表单内容（children）。
 *
 * @param title/description  PageShell 标题与描述
 * @param isLoading          加载中态（显示占位）
 * @param isPending          保存进行中（禁用按钮 + 切文案）
 * @param onSubmit           form 提交 handler
 * @param dirtyCount         改动项数；传入时改用底部保存条（有改动才出现、可放弃、⌘S 保存），不再在标题区放按钮
 * @param onDiscard          放弃改动，回到已保存的值
 * @param children           表单 section 内容（不含外层 <form>，由本组件提供）
 */
export function SettingsSubPage({
	title,
	description,
	isLoading,
	isPending,
	onSubmit,
	dirtyCount,
	onDiscard,
	children,
}: {
	title: string;
	description: string;
	isLoading: boolean;
	isPending: boolean;
	onSubmit: FormEventHandler<HTMLFormElement>;
	dirtyCount?: number;
	onDiscard?: () => void;
	children: ReactNode;
}) {
	const formId = useId();
	const formRef = useRef<HTMLFormElement>(null);
	const useBar = dirtyCount !== undefined;
	const canUpdate = useHasPermission("settings:update");

	if (isLoading) {
		return (
			<PageShell title={title} description={description}>
				<div className="text-muted-foreground">加载中…</div>
			</PageShell>
		);
	}

	return (
		<PageShell
			title={title}
			description={description}
			action={
				useBar ? undefined : (
					<PermissionGuard permission="settings:update">
						<Button type="submit" form={formId} size="sm" disabled={isPending}>
							{isPending ? "保存中…" : "保存设置"}
						</Button>
					</PermissionGuard>
				)
			}
		>
			{!canUpdate ? (
				<p role="status" className="mb-4 text-sm text-muted-foreground">
					你可以查看这些设置，但没有修改权限。
				</p>
			) : null}
			<form id={formId} ref={formRef} onSubmit={onSubmit}>
				<fieldset disabled={!canUpdate} className="min-w-0 space-y-6">
					{children}
				</fieldset>
			</form>
			{useBar && canUpdate ? (
				<SettingsSaveBar
					count={dirtyCount}
					pending={isPending}
					onSave={() => formRef.current?.requestSubmit()}
					onDiscard={onDiscard}
				/>
			) : null}
		</PageShell>
	);
}
