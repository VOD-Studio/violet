import { useHasPermission } from "@features/auth/hooks/usePermissions";
import {
	Badge,
	Button,
	Card,
	Empty,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Skeleton,
	Switch,
} from "@violet/ui";
import { useEffect, useState } from "react";
import { useModerationPolicies, useUpdateModerationPolicy } from "../api/queries";
import {
	ACTION_LABELS,
	type ModerationAction,
	type ScenePolicyView,
	type UpdateScenePolicyRequest,
} from "../model/types";

interface ScenePolicyCardProps {
	policy: ScenePolicyView;
	canManage: boolean;
}

function toDraft(policy: ScenePolicyView): UpdateScenePolicyRequest {
	return {
		enabled: policy.enabled,
		exempt_admin: policy.exempt_admin,
		prohibited_action: policy.prohibited_action,
		sensitive_action: policy.sensitive_action,
		mild_action: policy.mild_action,
		ad_action: policy.ad_action,
		blacklist_action: policy.blacklist_action,
		max_links: policy.max_links,
		trust_approved_threshold: policy.trust_approved_threshold,
		llm_enabled: policy.llm_enabled,
		llm_fallback_action: policy.llm_fallback_action,
	};
}

function ScenePolicyCard({ policy, canManage }: ScenePolicyCardProps) {
	const [draft, setDraft] = useState<UpdateScenePolicyRequest>(() => toDraft(policy));
	const updatePolicy = useUpdateModerationPolicy();

	useEffect(() => {
		setDraft(toDraft(policy));
	}, [policy]);

	const isDirty = JSON.stringify(draft) !== JSON.stringify(toDraft(policy));
	const nonTextActions = policy.allowed_actions.filter((action) => action !== "mask");
	const actionFields: {
		key:
			| "prohibited_action"
			| "sensitive_action"
			| "mild_action"
			| "ad_action"
			| "blacklist_action";
		label: string;
	}[] = [
		{ key: "prohibited_action", label: "严禁词命中" },
		{ key: "sensitive_action", label: "高敏词命中" },
		{ key: "mild_action", label: "轻度词命中" },
		{ key: "ad_action", label: "广告与超链" },
		{ key: "blacklist_action", label: "黑名单命中" },
	];

	return (
		<Card className="flex flex-col gap-4 p-5">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<div className="flex flex-wrap items-center gap-2">
						<h3 className="text-base font-medium text-foreground">{policy.label}</h3>
						<Badge tone={draft.enabled ? "ok" : "neutral"}>
							{draft.enabled ? "已启用" : "已停用"}
						</Badge>
						<span className="font-mono text-xs text-muted-foreground">
							{policy.scene}
						</span>
					</div>
					<p className="text-xs text-muted-foreground">{policy.description}</p>
				</div>
				<div className="flex items-center gap-4">
					<div className="flex items-center gap-2 text-xs text-muted-foreground">
						<Switch
							id={`exempt-${policy.scene}`}
							checked={draft.exempt_admin}
							disabled={!canManage}
							onCheckedChange={(checked) =>
								setDraft((prev) => ({ ...prev, exempt_admin: checked }))
							}
						/>
						<Label htmlFor={`exempt-${policy.scene}`} className="text-xs font-normal">
							管理员豁免
						</Label>
					</div>
					<div className="flex items-center gap-2 text-xs text-foreground">
						<Switch
							id={`enabled-${policy.scene}`}
							checked={draft.enabled}
							disabled={!canManage}
							onCheckedChange={(checked) =>
								setDraft((prev) => ({ ...prev, enabled: checked }))
							}
						/>
						<Label htmlFor={`enabled-${policy.scene}`} className="text-xs font-normal">
							启用风控
						</Label>
					</div>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
				{actionFields.map(({ key, label }) => (
					<div key={key} className="space-y-1.5">
						<Label
							htmlFor={`${policy.scene}-${key}`}
							className="text-xs text-muted-foreground"
						>
							{label}
						</Label>
						<Select
							value={draft[key]}
							disabled={!canManage || !draft.enabled}
							onValueChange={(value) =>
								setDraft((prev) => ({
									...prev,
									[key]: value as ModerationAction,
								}))
							}
						>
							<SelectTrigger id={`${policy.scene}-${key}`} className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{(key === "ad_action" || key === "blacklist_action"
									? nonTextActions
									: policy.allowed_actions
								).map((action) => (
									<SelectItem key={action} value={action}>
										{ACTION_LABELS[action]}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				))}
			</div>

			<div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3">
				<div className="space-y-1">
					<Label htmlFor={`max-links-${policy.scene}`} className="text-xs">
						外链数量上限（-1 不限，0 禁外链）
					</Label>
					<Input
						id={`max-links-${policy.scene}`}
						type="number"
						min={-1}
						max={100}
						value={draft.max_links}
						disabled={!canManage || !draft.enabled}
						onChange={(e) => {
							const parsed = Number.parseInt(e.target.value, 10);
							setDraft((prev) => ({
								...prev,
								max_links: Number.isNaN(parsed) ? 0 : parsed,
							}));
						}}
					/>
				</div>

				{policy.supports_trust && (
					<div className="space-y-1">
						<Label htmlFor={`trust-${policy.scene}`} className="text-xs">
							登录用户信任免审阈值（0 关闭）
						</Label>
						<Input
							id={`trust-${policy.scene}`}
							type="number"
							min={0}
							max={1000}
							value={draft.trust_approved_threshold}
							disabled={!canManage || !draft.enabled}
							onChange={(e) => {
								const parsed = Number.parseInt(e.target.value, 10);
								setDraft((prev) => ({
									...prev,
									trust_approved_threshold: Number.isNaN(parsed) ? 0 : parsed,
								}));
							}}
						/>
					</div>
				)}

				{canManage && (
					<div className="flex items-end justify-end gap-2 lg:col-start-3">
						{isDirty && (
							<Button
								variant="ghost"
								size="sm"
								onClick={() => setDraft(toDraft(policy))}
								disabled={updatePolicy.isPending}
							>
								重置修改
							</Button>
						)}
						<Button
							size="sm"
							disabled={!isDirty || updatePolicy.isPending}
							onClick={() =>
								updatePolicy.mutate({ scene: policy.scene, payload: draft })
							}
						>
							{updatePolicy.isPending ? "保存中..." : "保存策略"}
						</Button>
					</div>
				)}
			</div>
		</Card>
	);
}

/** 场景策略页签：按 UGC 场景配置开关、动作映射、外链上限与信任免审阈值。 */
export function ScenePoliciesTab() {
	const canManage = useHasPermission("moderation:manage");
	const { data, isLoading, isError, refetch } = useModerationPolicies();

	if (isLoading) {
		return (
			<div className="space-y-3">
				<Skeleton className="h-44 w-full rounded-xl" />
				<Skeleton className="h-44 w-full rounded-xl" />
			</div>
		);
	}

	if (isError) {
		return (
			<Empty
				title="场景策略加载失败"
				description="请检查接口连接后重试。"
				action={
					<Button size="sm" variant="secondary" onClick={() => refetch()}>
						重试
					</Button>
				}
			/>
		);
	}

	const policies = data ?? [];
	if (policies.length === 0) {
		return <Empty title="暂无场景策略" description="数据库尚未初始化默认风控场景。" />;
	}

	return (
		<div className="space-y-4">
			{policies.map((policy) => (
				<ScenePolicyCard key={policy.scene} policy={policy} canManage={canManage} />
			))}
		</div>
	);
}
