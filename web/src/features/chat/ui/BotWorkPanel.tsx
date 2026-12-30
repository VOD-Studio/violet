import { humanizeMentionTokens } from "@shared/lib/mention-token";
import { Segmented } from "@violet/ui";
import { useLayoutEffect, useRef, useState } from "react";
import type { BotWorkPlace } from "../hooks/use-message-actions";
import {
	allBotSources,
	botStepIcon,
	botSteps,
	botUsage,
	formatStepDuration,
	isBotReplyActive,
} from "../lib/bot-process";
import type { ChatMessage } from "../model/types";
import { AgentDiff } from "./agent/AgentDiff";
import { AgentTile } from "./agent/AgentTile";
import { StepBody } from "./agent/StepBody";
import { BotSourceList } from "./BotSources";
import { SidePanel } from "./SidePanel";

export interface BotWorkPanelProps {
	message: ChatMessage;
	at?: BotWorkPlace;
	onClose: () => void;
}

/** 放大看灵伴做了什么：过程、改动和出处，长的内容不截。 */
export function BotWorkPanel({ message, at, onClose }: BotWorkPanelProps) {
	const [tab, setTab] = useState(at?.tab ?? "steps");
	const reply = message.bot_reply;
	const steps = botSteps(reply, isBotReplyActive(reply));
	const files = steps.flatMap((step) => step.files);
	const sources = allBotSources(steps);
	const segments = [
		{ value: "steps" as const, label: "过程" },
		...(files.length > 0 ? [{ value: "files" as const, label: "改动" }] : []),
		...(sources.length > 0 ? [{ value: "sources" as const, label: "出处" }] : []),
	];
	const asked = message.reply_to?.content;
	const bodyRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const body = bodyRef.current;
		if (!body) return;
		const step =
			tab === "steps" && at?.step
				? body.querySelector<HTMLElement>(`[data-step="${CSS.escape(at.step)}"]`)
				: null;
		body.scrollTop = step ? step.offsetTop - 8 : 0;
	}, [tab, at?.step]);
	return (
		<SidePanel
			title={asked ? humanizeMentionTokens(asked, message.mentions) : "做了什么"}
			className="md:w-140 md:max-w-full"
			onClose={onClose}
		>
			{segments.length > 1 && (
				<div className="mx-6 mb-1.5 max-w-65 shrink-0">
					<Segmented
						value={tab}
						onValueChange={setTab}
						segments={segments}
						block
						aria-label="看哪一部分"
					/>
				</div>
			)}
			<div
				ref={bodyRef}
				key={tab}
				className="relative min-h-0 flex-1 animate-in overflow-y-auto overscroll-contain px-6 pt-1.5 pb-7 fade-in-0 wrap-anywhere"
			>
				{tab === "sources" ? (
					<BotSourceList sources={sources} />
				) : tab === "files" ? (
					<AgentDiff files={files} />
				) : (
					<>
						{steps.map((step) => (
							<section
								key={step.key}
								data-step={step.key}
								className="grid gap-2.25 py-2.5"
							>
								<h3 className="flex items-center gap-3 text-[15px] font-semibold">
									<AgentTile
										name={botStepIcon(step)}
										failed={step.state === "failed"}
										running={step.state === "running"}
									/>
									<span className="min-w-0 flex-1">
										{step.kind === "think" ? "想了想" : step.title}
										{step.problem && (
											<span className="font-normal text-(--destructive-text)">
												（{step.problem}）
											</span>
										)}
									</span>
									{step.ms >= 1000 && (
										<span className="shrink-0 text-[13px] font-normal text-muted-foreground tabular-nums">
											{formatStepDuration(step.ms)}
										</span>
									)}
								</h3>
								<div className="grid gap-2.25 sm:ms-10.5">
									{step.detail && !step.output && (
										<p className="text-sm text-muted-foreground">
											{step.detail}
										</p>
									)}
									<StepBody step={step} />
								</div>
							</section>
						))}
						{reply && (
							<p className="pt-2.5 text-[13px] text-muted-foreground tabular-nums">
								{botUsage(reply)}
							</p>
						)}
					</>
				)}
			</div>
		</SidePanel>
	);
}
