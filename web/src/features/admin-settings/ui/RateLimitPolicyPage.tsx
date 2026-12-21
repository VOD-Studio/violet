import { updateRateLimitPolicy } from "@entities/runtime-policy/api/client";
import { useRateLimitPolicy } from "@entities/runtime-policy/api/queries";
import type {
	RateLimitEntry,
	RateLimitPolicy,
	RateLimitRule,
} from "@entities/runtime-policy/model/types";
import { useRuntimePolicyForm } from "@features/admin-settings/hooks/use-runtime-policy-form";
import { changedRateLimitFields } from "@features/admin-settings/lib/runtime-policy-changes";
import { RuntimePolicyPage } from "@features/admin-settings/ui/RuntimePolicyPage";
import {
	PolicyField,
	PolicyNumber,
	RuntimeFieldContext,
} from "@features/admin-settings/ui/runtime-policy-fields";
import { SettingsSection } from "@shared/ui/settings-form";
import {
	DataTable,
	type DataTableColumn,
	Input,
	iconProps,
	Segmented,
	Switch,
	Tag,
} from "@violet/ui";
import { Search } from "lucide-react";
import { useContext, useMemo, useState } from "react";

function rateFields(values: RateLimitPolicy) {
	const fields: Record<string, unknown> = {};
	for (const [id, rule] of Object.entries(values.rules)) {
		for (const [key, value] of Object.entries(rule)) fields[`rules.${id}.${key}`] = value;
	}
	return fields;
}

const IDENTITY_LABELS: Record<string, string> = {
	ip: "IP",
	user: "用户",
	shared: "共用",
	hashed_ip: "IP 摘要",
};

/** 「10 次 / 1 分钟」：窗口是整小时、整分钟时换成大单位，读起来更快。 */
export function formatWindow(maxRequests: number, windowSeconds: number) {
	if (windowSeconds > 0 && windowSeconds % 3600 === 0)
		return `${maxRequests} 次 / ${windowSeconds / 3600} 小时`;
	if (windowSeconds > 0 && windowSeconds % 60 === 0)
		return `${maxRequests} 次 / ${windowSeconds / 60} 分钟`;
	return `${maxRequests} 次 / ${windowSeconds} 秒`;
}

type Filter = "all" | "override" | "off";

interface Row {
	entry: RateLimitEntry;
	rule: RateLimitRule;
	/** 有一项不是部署或应用默认值 */
	overridden: boolean;
	/** 草稿里改了还没保存 */
	dirty: boolean;
	/** 这一行有字段校验出错 */
	invalid: boolean;
}

/**
 * 请求限流：一行一个入口，额度、突发、日配额与 Redis 故障时的处理直接读；
 * 「编辑」只在这一行下面展开四个字段。可以搜入口名或接口路径，也可以只看改过的、已关闭的。
 */
export function RateLimitPolicyPage() {
	const form = useRuntimePolicyForm(
		useRateLimitPolicy(),
		updateRateLimitPolicy,
		changedRateLimitFields,
	);
	return (
		<RuntimePolicyPage title="请求限流" form={form} fields={rateFields}>
			{form.draft && form.baseline ? (
				<RateLimitTable
					entries={form.baseline.entries ?? []}
					saved={form.baseline.values}
					sources={form.baseline.sources}
					draft={form.draft}
					fieldError={form.fieldError}
					onChange={form.change}
				/>
			) : null}
		</RuntimePolicyPage>
	);
}

function RateLimitTable({
	entries,
	saved,
	sources,
	draft,
	fieldError,
	onChange,
}: {
	entries: RateLimitEntry[];
	saved: RateLimitPolicy;
	sources: Record<string, string>;
	draft: RateLimitPolicy;
	fieldError: (name: string) => string | undefined;
	onChange: (next: RateLimitPolicy) => void;
}) {
	const { disabled } = useContext(RuntimeFieldContext);
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<Filter>("all");
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

	const rows = useMemo<Row[]>(() => {
		const sourceKeys = Object.keys(sources);
		return entries.flatMap((entry) => {
			const rule = draft.rules[entry.id];
			if (!rule) return [];
			const prefix = `rules.${entry.id}`;
			return [
				{
					entry,
					rule,
					overridden: sourceKeys.some(
						(key) =>
							(key === prefix || key.startsWith(`${prefix}.`)) &&
							sources[key] === "override",
					),
					dirty: JSON.stringify(rule) !== JSON.stringify(saved.rules[entry.id]),
					invalid: Object.keys(rule).some((key) =>
						Boolean(fieldError(`${prefix}.${key}`)),
					),
				},
			];
		});
	}, [entries, draft, saved, sources, fieldError]);

	const counts = {
		all: rows.length,
		override: rows.filter((row) => row.overridden || row.dirty).length,
		off: rows.filter((row) => !row.rule.enabled).length,
	};
	const keyword = query.trim().toLowerCase();
	const visible = rows.filter((row) => {
		if (filter === "override" && !row.overridden && !row.dirty) return false;
		if (filter === "off" && row.rule.enabled) return false;
		if (!keyword) return true;
		return (
			row.entry.title.toLowerCase().includes(keyword) ||
			(row.entry.endpoints ?? []).some((path) => path.toLowerCase().includes(keyword))
		);
	});
	// 校验出错的行自动展开，错误不会藏在收起的行里
	const expandedKeys = new Set(expanded);
	for (const row of rows) if (row.invalid) expandedKeys.add(row.entry.id);

	const update = (id: string, patch: Partial<RateLimitRule>) => {
		const rule = draft.rules[id];
		if (!rule) return;
		onChange({ ...draft, rules: { ...draft.rules, [id]: { ...rule, ...patch } } });
	};
	const toggle = (id: string) => {
		const next = new Set(expanded);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		setExpanded(next);
	};

	const columns: DataTableColumn<Row>[] = [
		{
			key: "title",
			header: "入口",
			cell: (row) => (
				<span className="inline-flex items-center gap-1.5 font-medium">
					{row.entry.title}
					{row.dirty ? (
						<span className="size-1.5 rounded-full bg-primary" title="有改动还没保存">
							<span className="sr-only">（有改动还没保存）</span>
						</span>
					) : row.overridden ? (
						<span className="text-xs font-normal text-muted-foreground">已改</span>
					) : null}
				</span>
			),
		},
		{
			key: "identity",
			header: "计数",
			width: "96px",
			cell: (row) => (
				<Tag size="sm">{IDENTITY_LABELS[row.entry.identity] ?? row.entry.identity}</Tag>
			),
		},
		{
			key: "window",
			header: "额度",
			width: "150px",
			cell: (row) => (
				<span className="tabular-nums">
					{formatWindow(row.rule.max_requests, row.rule.window_seconds)}
				</span>
			),
		},
		{
			key: "burst",
			header: "突发",
			width: "96px",
			cell: (row) => (
				<span className="text-muted-foreground tabular-nums">
					{row.rule.burst_requests > 0 ? `${row.rule.burst_requests} 次/秒` : "—"}
				</span>
			),
		},
		{
			key: "daily",
			header: "日配额",
			width: "96px",
			cell: (row) => (
				<span className="text-muted-foreground tabular-nums">
					{row.rule.daily_quota > 0 ? `${row.rule.daily_quota} 次` : "不限"}
				</span>
			),
		},
		{
			key: "failure",
			header: "Redis 故障时",
			width: "110px",
			cell: (row) => (row.rule.failure_mode === "deny" ? "拒绝" : "放行"),
		},
		{
			key: "enabled",
			header: "启用",
			width: "72px",
			hideable: false,
			stopClickPropagation: true,
			cell: (row) => (
				<Switch
					aria-label={`启用 ${row.entry.title} 限流`}
					checked={row.rule.enabled}
					disabled={disabled}
					onCheckedChange={(enabled) => update(row.entry.id, { enabled })}
				/>
			),
		},
	];

	return (
		<SettingsSection title="入口" note="每个入口单独计数，管理员同样受限">
			<DataTable<Row>
				caption="请求限流入口"
				columns={columns}
				data={visible}
				keyExtractor={(row) => row.entry.id}
				density="compact"
				expandable
				expandedRowKeys={expandedKeys}
				onExpandedChange={setExpanded}
				renderExpandedRow={(row) => (
					<RuleEditor row={row} onChange={(patch) => update(row.entry.id, patch)} />
				)}
				onRowClick={(row) => toggle(row.entry.id)}
				filtered={Boolean(keyword) || filter !== "all"}
				filteredTitle="没有匹配的入口"
				filteredDescription="换个关键词，或者回到「全部」"
				emptyTitle="没有可配置的入口"
				toolbar={
					<div className="flex flex-wrap items-center gap-3">
						<div className="w-64 max-w-full">
							<Input
								type="search"
								controlSize="sm"
								aria-label="搜索入口"
								placeholder="搜索入口或接口路径"
								leading={<Search {...iconProps(14)} />}
								clearable
								value={query}
								onChange={(event) => setQuery(event.target.value)}
							/>
						</div>
						<Segmented
							aria-label="筛选入口"
							value={filter}
							onValueChange={(value) => setFilter(value as Filter)}
							segments={[
								{ value: "all", label: `全部 ${counts.all}` },
								{ value: "override", label: `改过的 ${counts.override}` },
								{ value: "off", label: `已关闭 ${counts.off}` },
							]}
						/>
					</div>
				}
			/>
		</SettingsSection>
	);
}

/** 展开后的字段；说明都在标签旁的提示图标里。 */
function RuleEditor({
	row,
	onChange,
}: {
	row: Row;
	onChange: (patch: Partial<RateLimitRule>) => void;
}) {
	const { entry, rule } = row;
	const prefix = `rules.${entry.id}`;
	return (
		<div className="space-y-3">
			<div className="grid gap-x-6 sm:grid-cols-2">
				<PolicyNumber
					name={`${prefix}.max_requests`}
					label="窗口请求额度（次）"
					help="主窗口里最多放行的请求数，必须大于零，管理员同样受限。"
					value={rule.max_requests}
					onChange={(max_requests) => onChange({ max_requests })}
				/>
				<PolicyNumber
					name={`${prefix}.window_seconds`}
					label="窗口时长（秒）"
					help="主窗口必须为正数。改额度保留计数身份，不会清空已用的次数。"
					value={rule.window_seconds}
					onChange={(window_seconds) => onChange({ window_seconds })}
				/>
				<PolicyNumber
					name={`${prefix}.burst_requests`}
					label="每秒突发额度（次）"
					help="附加的一秒请求上限。0 只关闭突发限制，主窗口限制仍有效。"
					min={0}
					value={rule.burst_requests}
					onChange={(burst_requests) => onChange({ burst_requests })}
				/>
				<PolicyNumber
					name={`${prefix}.daily_quota`}
					label="UTC 日配额（次）"
					help="按 UTC 自然日归零。0 只关闭日配额；选择预设不会默认启用日配额。"
					min={0}
					value={rule.daily_quota}
					onChange={(daily_quota) => onChange({ daily_quota })}
				/>
				<PolicyField
					name={`${prefix}.failure_mode`}
					label="Redis 出故障时"
					help="限流靠 Redis 计数；放行会暂时失去这个入口的保护，拒绝会挡掉新请求。"
				>
					{(_id, state) => (
						<Segmented
							aria-label={`${entry.title} Redis 出故障时`}
							value={rule.failure_mode}
							disabled={state.disabled}
							segments={[
								{ value: "allow", label: "放行" },
								{ value: "deny", label: "拒绝" },
							]}
							onValueChange={(failure_mode) => onChange({ failure_mode })}
						/>
					)}
				</PolicyField>
			</div>
			<p className="text-xs leading-relaxed text-muted-foreground">
				{entry.description}
				{(entry.endpoints ?? []).length > 0 ? (
					<span className="mt-1 block font-mono break-all">
						{(entry.endpoints ?? []).join(" · ")}
					</span>
				) : null}
			</p>
		</div>
	);
}
