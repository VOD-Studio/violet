import type { RuntimePolicyView } from "@entities/runtime-policy/model/types";
import { PageShell } from "@features/admin-layout/ui/PageShell";
import type { RuntimePolicyForm } from "@features/admin-settings/hooks/use-runtime-policy-form";
import { changedPolicyFields } from "@features/admin-settings/lib/runtime-policy-changes";
import { RuntimeFieldContext } from "@features/admin-settings/ui/runtime-policy-fields";
import { SettingsSaveBar } from "@features/admin-settings/ui/SettingsSaveBar";
import { Field, SettingsSection } from "@features/admin-settings/ui/settings-fields";
import { Disclosure } from "@shared/ui/disclosure";
import {
	Alert,
	type AlertTone,
	Badge,
	Button,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@violet/ui";
import { type ReactNode, useId } from "react";

interface RuntimePolicyPageProps<T extends object> {
	title: string;
	form: RuntimePolicyForm<T>;
	children: ReactNode;
	status?: ReactNode;
	fields?: (values: T) => Record<string, unknown>;
	/** 与别的策略同放一页时传 true：不再套页面外壳，改成带小标题的一节。 */
	embedded?: boolean;
}

/** 独占一页时用页面外壳；同页并排时是一节，小标题与设置页其它节一致。 */
function PolicyShell({
	title,
	embedded,
	children,
}: {
	title: string;
	embedded?: boolean;
	children: ReactNode;
}) {
	if (!embedded) return <PageShell title={title}>{children}</PageShell>;
	return <section aria-label={title}>{children}</section>;
}

function runtimeTone(failed: boolean, status: string): "ok" | "warning" | "danger" {
	if (failed) return "danger";
	if (status === "applied") return "ok";
	return status === "stale" ? "warning" : "danger";
}

/** 策略页顶部的提示：读取、冲突、保存失败等，每条一个 Alert。 */
function PolicyAlerts({ messages }: { messages: ([AlertTone, string] | null)[] }) {
	const shown = messages.filter((m): m is [AlertTone, string] => m !== null);
	if (shown.length === 0) return null;
	return (
		<div className="space-y-2">
			{shown.map(([tone, text]) => (
				<Alert
					key={text}
					tone={tone}
					compact
					title={text}
					role={tone === "info" ? "status" : "alert"}
				/>
			))}
		</div>
	);
}

/**
 * 运行参数里一般不用改的一组，收进「高级参数」折叠。
 */
export function PolicyAdvanced({ note, children }: { note?: string; children: ReactNode }) {
	return (
		<Disclosure
			summary={
				<span>
					高级参数
					{note ? (
						<span className="ml-2 text-sm font-normal text-muted-foreground">
							{note}
						</span>
					) : null}
				</span>
			}
		>
			<div className="space-y-1 pt-3">{children}</div>
		</Disclosure>
	);
}

/** 四组策略共用保存、冲突与实例状态展示，不负责渲染业务字段。 */
export function RuntimePolicyPage<T extends object>({
	title,
	form,
	children,
	fields,
	status,
	embedded,
}: RuntimePolicyPageProps<T>) {
	const id = useId();
	const { query, baseline, draft, mutation } = form;
	if (!baseline || !draft)
		return (
			<PolicyShell title={title} embedded={embedded}>
				{query.isError ? (
					<div role="alert" className="space-y-3">
						<p>策略加载失败：{query.error.message}</p>
						<Button onClick={() => void query.refetch()} disabled={query.isFetching}>
							重试
						</Button>
					</div>
				) : (
					<p role="status">加载中…</p>
				)}
			</PolicyShell>
		);
	const latest: RuntimePolicyView<T> =
		query.data && query.data.version >= baseline.version ? query.data : baseline;
	const conflict = form.conflict;
	const newer = latest.version !== baseline.version;
	const runtime = latest.runtime;
	const disabled = !form.canUpdate || mutation.isPending;
	const sources = latest.sources;
	const saved: Record<string, unknown> = fields
		? fields(latest.values)
		: Object.fromEntries(Object.entries(latest.values));
	const effective: Record<string, unknown> = fields
		? fields(runtime.values)
		: Object.fromEntries(Object.entries(runtime.values));
	return (
		<PolicyShell title={title} embedded={embedded}>
			<form
				id={id}
				className="space-y-8"
				onSubmit={(event) => {
					event.preventDefault();
					void form.submit();
				}}
			>
				<PolicyAlerts
					messages={[
						runtime.error ? ["danger", runtime.error] : null,
						query.isError ? ["danger", `读取失败：${query.error.message}`] : null,
						conflict || newer
							? [
									"warning",
									"服务器上的配置已经变了，草稿还在。重新加载后再编辑保存。",
								]
							: null,
						mutation.error && !conflict
							? ["danger", `保存失败：${mutation.error.message}`]
							: null,
						form.reloadError ? ["danger", form.reloadError] : null,
						form.notice ? ["info", form.notice] : null,
					]}
				/>
				<SettingsSection title="场景预设" note="选了只改草稿，保存才生效">
					<Field
						label="预设"
						htmlFor={`${id}-preset`}
						description={(baseline.presets ?? [])
							.map((preset) => `${preset.label}：${preset.description}`)
							.join("；")}
					>
						{/* biome-ignore lint/complexity/noUselessFragments: Fragment 让 Field 不把 id 注入外层容器，标签仍经 htmlFor 指向下拉 */}
						<>
							<div className="flex flex-wrap items-center gap-2">
								<Select
									value={form.selection}
									onValueChange={form.preset}
									disabled={disabled}
								>
									<SelectTrigger id={`${id}-preset`} className="w-48">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="custom" disabled>
											自定义
										</SelectItem>
										<SelectItem value="defaults" disabled>
											默认值草稿
										</SelectItem>
										{(baseline.presets ?? []).map((preset) => (
											<SelectItem key={preset.id} value={preset.id}>
												{preset.label}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={disabled}
									onClick={form.resetDefaults}
								>
									恢复默认
								</Button>
							</div>
						</>
					</Field>
				</SettingsSection>
				{status}
				<RuntimeFieldContext
					value={{ disabled, sources, saved, effective, error: form.fieldError }}
				>
					{children}
				</RuntimeFieldContext>
				<SettingsSection title="实例状态" note="只代表这次请求所在的实例，跨实例每两秒刷新">
					<Field label="应用情况">
						<div className="flex flex-wrap items-center gap-2.5">
							<Badge tone={runtimeTone(query.isError, runtime.status)}>
								{query.isError
									? "读取失败"
									: runtime.status === "applied"
										? "已应用"
										: runtime.status === "stale"
											? "读取过期"
											: "应用失败"}
							</Badge>
							<span className="text-sm text-muted-foreground">
								{form.canUpdate ? "可编辑" : "只读"}
							</span>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								disabled={query.isFetching || mutation.isPending}
								onClick={() => void form.reload()}
							>
								重新加载
							</Button>
						</div>
						<Disclosure summary="版本与实例" className="mt-2">
							<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
								<dt>保存版本</dt>
								<dd>{latest.version}</dd>
								<dt>草稿基准</dt>
								<dd>{baseline.version}</dd>
								<dt>实例应用版本</dt>
								<dd>{runtime.version}</dd>
								<dt>实例</dt>
								<dd className="font-mono">{runtime.instance_id}</dd>
								<dt>应用时间</dt>
								<dd>{runtime.applied_at || "—"}</dd>
								<dt>检查时间</dt>
								<dd>{runtime.last_checked_at || "—"}</dd>
								<dt>生效时机</dt>
								<dd>
									{runtime.activation === "new_requests"
										? "后续请求"
										: runtime.activation === "new_tasks"
											? "后续任务"
											: "浏览器刷新策略后的后续调度"}
								</dd>
							</dl>
							<p className="mt-2 text-xs text-muted-foreground">
								保存成功不保证运行器依赖可用。
							</p>
						</Disclosure>
					</Field>
				</SettingsSection>
			</form>
			{form.canUpdate ? (
				<SettingsSaveBar
					count={
						form.dirty
							? form.resetRequested
								? true
								: Object.keys(
										changedPolicyFields<object>(
											form.baseline?.values ?? {},
											form.draft ?? {},
										),
									).length || true
							: false
					}
					pending={mutation.isPending}
					disabled={conflict}
					onSave={() => void form.submit()}
					onDiscard={form.discard}
				/>
			) : null}
		</PolicyShell>
	);
}
