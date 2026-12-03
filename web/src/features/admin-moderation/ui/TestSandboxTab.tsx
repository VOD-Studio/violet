import {
	Badge,
	Button,
	Card,
	Input,
	Label,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
	Textarea,
} from "@violet/ui";
import { Play } from "lucide-react";
import { useState } from "react";
import { useModerationPolicies, useTestModerationEvaluate } from "../api/queries";
import { ACTION_LABELS, ACTION_TONES, type ModerationScene } from "../model/types";

/** 试测沙箱页签：按选定场景模拟提交，验证规则命中、处置动作与打码预览而不落库。 */
export function TestSandboxTab() {
	const { data: policies } = useModerationPolicies();
	const evaluate = useTestModerationEvaluate();

	const [scene, setScene] = useState<ModerationScene>("comment");
	const [text, setText] = useState("");
	const [email, setEmail] = useState("");
	const [ipHash, setIpHash] = useState("");
	const [approvedCount, setApprovedCount] = useState("0");
	const [exempt, setExempt] = useState(false);

	const handleRun = () => {
		const count = Number.parseInt(approvedCount, 10);
		evaluate.mutate({
			scene,
			text,
			email: email.trim() || undefined,
			ip_hash: ipHash.trim() || undefined,
			approved_count: Number.isNaN(count) ? 0 : Math.max(0, count),
			exempt,
		});
	};

	const decision = evaluate.data;
	const sceneOptions = policies ?? [
		{ scene: "comment" as const, label: "文章评论与批注" },
		{ scene: "friendlink" as const, label: "友链申请" },
		{ scene: "chat" as const, label: "聊天室消息" },
		{ scene: "tweet" as const, label: "推文与推文评论" },
		{ scene: "profile" as const, label: "用户资料" },
		{ scene: "custom_emoji" as const, label: "自定义表情名" },
	];

	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<Card className="space-y-4 p-5">
				<div className="space-y-1">
					<h3 className="text-base font-medium text-foreground">规则试测沙箱</h3>
					<p className="text-xs text-muted-foreground">
						仅调用内存风控快照做只读评估，不会产生真实评论、日志或副作用。
					</p>
				</div>

				<div className="space-y-1.5">
					<Label>目标场景</Label>
					<Select value={scene} onValueChange={(v) => setScene(v as ModerationScene)}>
						<SelectTrigger className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{sceneOptions.map((item) => (
								<SelectItem key={item.scene} value={item.scene}>
									{item.label}（{item.scene}）
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="sandbox-text">待测文本</Label>
					<Textarea
						id="sandbox-text"
						rows={6}
						value={text}
						onChange={(e) => setText(e.target.value)}
						placeholder="粘贴一段评论、聊天消息或包含外链/变体敏感词的文本..."
					/>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<div className="space-y-1">
						<Label htmlFor="sandbox-email" className="text-xs">
							模拟邮箱（可选）
						</Label>
						<Input
							id="sandbox-email"
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							placeholder="reader@example.com"
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor="sandbox-approved" className="text-xs">
							模拟历史已过审数
						</Label>
						<Input
							id="sandbox-approved"
							type="number"
							min={0}
							value={approvedCount}
							onChange={(e) => setApprovedCount(e.target.value)}
						/>
					</div>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-3">
					<Input
						value={ipHash}
						onChange={(e) => setIpHash(e.target.value)}
						placeholder="模拟 IP 哈希（可选）"
						className="min-w-48 flex-1"
					/>
					<div className="flex items-center gap-2 text-xs text-muted-foreground">
						<Switch id="sandbox-exempt" checked={exempt} onCheckedChange={setExempt} />
						<Label htmlFor="sandbox-exempt" className="text-xs font-normal">
							模拟管理员豁免
						</Label>
					</div>
				</div>

				<div className="flex justify-end">
					<Button onClick={handleRun} disabled={evaluate.isPending}>
						<Play className="size-3.5" aria-hidden="true" />
						<span>{evaluate.isPending ? "评估中..." : "执行试测"}</span>
					</Button>
				</div>
			</Card>

			<Card className="space-y-4 p-5">
				<h3 className="text-base font-medium text-foreground">判定结果</h3>
				{!decision ? (
					<p className="text-sm text-muted-foreground">
						输入文本并点击「执行试测」，即可查看最终处置动作、外链计数、真实命中的规则列表与打码后预览。
					</p>
				) : (
					<div className="space-y-4">
						<div className="flex flex-wrap items-center gap-2">
							<Badge tone={ACTION_TONES[decision.action]}>
								最终动作：{ACTION_LABELS[decision.action]}
							</Badge>
							<Badge tone="neutral">识别外链：{decision.link_count}</Badge>
							{decision.exempted && <Badge tone="accent">已触发管理员豁免</Badge>}
							{decision.trusted && <Badge tone="ok">满足信任免审阈值</Badge>}
						</div>

						{decision.sanitized?.body && (
							<div className="space-y-1.5">
								<Label className="text-xs text-muted-foreground">
									打码后文本预览
								</Label>
								<div className="rounded-lg border border-border bg-muted/40 p-3 text-sm whitespace-pre-wrap text-foreground">
									{decision.sanitized.body}
								</div>
							</div>
						)}

						<div className="space-y-2">
							<Label className="text-xs text-muted-foreground">
								命中明细（{decision.hits.length} 条）
							</Label>
							{decision.hits.length === 0 ? (
								<p className="text-sm text-muted-foreground">
									未命中任何风险规则。
								</p>
							) : (
								<ul className="space-y-2">
									{decision.hits.map((hit, idx) => (
										<li
											key={`${hit.rule_type}-${hit.label}-${idx}`}
											className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm"
										>
											<span className="min-w-0 wrap-break-word text-foreground">
												{hit.label}
											</span>
											<div className="flex shrink-0 items-center gap-1.5">
												<Badge tone="neutral">{hit.rule_type}</Badge>
												<Badge tone={ACTION_TONES[hit.action]}>
													{ACTION_LABELS[hit.action]}
												</Badge>
											</div>
										</li>
									))}
								</ul>
							)}
						</div>
					</div>
				)}
			</Card>
		</div>
	);
}
