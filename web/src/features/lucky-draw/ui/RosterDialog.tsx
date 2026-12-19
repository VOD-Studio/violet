import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Input,
	iconProps,
	Segmented,
	Textarea,
} from "@violet/ui";
import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { clampParticipantCount, normalizeLots, normalizeParticipants } from "../model/engine";
import {
	type DrawLot,
	type DrawMode,
	MAX_PARTICIPANT_COUNT,
	MIN_PARTICIPANT_COUNT,
	type Participant,
} from "../model/types";

export interface RosterDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	mode: DrawMode;
	participants: readonly Participant[];
	lots: readonly DrawLot[];
	onSave: (participants: Participant[], lots: DrawLot[]) => void;
}

type RosterTab = "members" | "bulk" | "lots";

const PRESET_COUNTS = [4, 6, 8, 10, 12] as const;

/**
 * 公开的人数与名单编辑弹窗（支持 2..24 人调节、逐项编辑、批量粘贴与翻牌签文编辑，不含暗箱信息）。
 */
export function RosterDialog({
	open,
	onOpenChange,
	mode,
	participants,
	lots,
	onSave,
}: RosterDialogProps) {
	const [tab, setTab] = useState<RosterTab>("members");
	const [draftParticipants, setDraftParticipants] = useState<Participant[]>([...participants]);
	const [draftLots, setDraftLots] = useState<DrawLot[]>([...lots]);
	const [bulkText, setBulkText] = useState("");

	useEffect(() => {
		if (!open) return;
		setTab("members");
		setDraftParticipants(participants.map((p) => ({ ...p })));
		setDraftLots(lots.map((l) => ({ ...l })));
		setBulkText(participants.map((p) => p.name).join("\n"));
	}, [lots, open, participants]);

	const handleChangeCount = (nextCount: number) => {
		const clamped = clampParticipantCount(nextCount);
		const resizedMembers = normalizeParticipants(draftParticipants, clamped);
		const resizedLots = normalizeLots(draftLots, clamped);
		setDraftParticipants(resizedMembers);
		setDraftLots(resizedLots);
		setBulkText(resizedMembers.map((p) => p.name).join("\n"));
	};

	const handleBulkApply = () => {
		const lines = bulkText
			.split(/[\n,，]/)
			.map((item) => item.trim())
			.filter(Boolean);
		if (lines.length === 0) return;
		const nextCount =
			lines.length >= MIN_PARTICIPANT_COUNT
				? clampParticipantCount(lines.length)
				: draftParticipants.length;
		const nextMembers = normalizeParticipants(
			Array.from({ length: nextCount }, (_, index) => ({
				id: `p-${index + 1}`,
				name: lines[index] ?? draftParticipants[index]?.name ?? `${index + 1} 号成员`,
			})),
			nextCount,
		);
		setDraftParticipants(nextMembers);
		setDraftLots(normalizeLots(draftLots, nextCount));
		setTab("members");
	};

	const handleSubmit = () => {
		const count = draftParticipants.length;
		const nextParticipants = normalizeParticipants(draftParticipants, count);
		const nextLots = normalizeLots(draftLots, count);
		onSave(nextParticipants, nextLots);
		onOpenChange(false);
	};

	const segments: { value: RosterTab; label: string }[] = [
		{ value: "members", label: `${draftParticipants.length} 人名单` },
		{ value: "bulk", label: "批量粘贴" },
		...(mode === "flip"
			? [{ value: "lots" as const, label: `${draftLots.length} 条签文` }]
			: []),
	];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="md">
				<DialogHeader>
					<DialogTitle>编辑参与人数与名单</DialogTitle>
					<DialogDescription>
						支持 {MIN_PARTICIPANT_COUNT} ~ {MAX_PARTICIPANT_COUNT}{" "}
						人参与，空白项会自动补全默认编号。
					</DialogDescription>
				</DialogHeader>
				<DialogBody className="flex flex-col gap-4">
					{/* 人数调节栏 */}
					<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-muted/35 px-3.5 py-2.5">
						<div className="flex items-center gap-2">
							<span className="font-medium text-foreground text-xs">参与人数</span>
							<div className="inline-flex items-center gap-1.5">
								<Button
									variant="outline"
									size="sm"
									iconOnly
									aria-label="减少人数"
									disabled={draftParticipants.length <= MIN_PARTICIPANT_COUNT}
									onClick={() => handleChangeCount(draftParticipants.length - 1)}
								>
									<Minus {...iconProps(14)} />
								</Button>
								<span className="w-8 text-center font-mono font-semibold text-foreground text-sm tabular-nums">
									{draftParticipants.length}
								</span>
								<Button
									variant="outline"
									size="sm"
									iconOnly
									aria-label="增加人数"
									disabled={draftParticipants.length >= MAX_PARTICIPANT_COUNT}
									onClick={() => handleChangeCount(draftParticipants.length + 1)}
								>
									<Plus {...iconProps(14)} />
								</Button>
							</div>
						</div>
						<div className="flex flex-wrap items-center gap-1.5">
							{PRESET_COUNTS.map((preset) => (
								<Button
									key={preset}
									variant={
										draftParticipants.length === preset ? "primary" : "ghost"
									}
									size="sm"
									onClick={() => handleChangeCount(preset)}
								>
									{preset}人
								</Button>
							))}
						</div>
					</div>

					<Segmented
						value={tab}
						onValueChange={(value) => setTab(value)}
						segments={segments}
						block
					/>

					{tab === "members" ? (
						<div className="grid max-h-72 grid-cols-1 gap-3 overflow-y-auto p-1 sm:grid-cols-2">
							{draftParticipants.map((person, index) => (
								<div key={person.id} className="flex items-center gap-2">
									<span className="w-6 shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
										{String(index + 1).padStart(2, "0")}
									</span>
									<Input
										value={person.name}
										maxLength={24}
										aria-label={`第 ${index + 1} 位成员`}
										placeholder={`${index + 1} 号成员`}
										onChange={(event) => {
											const nextName = event.target.value;
											setDraftParticipants((prev) =>
												prev.map((item, idx) =>
													idx === index
														? { ...item, name: nextName }
														: item,
												),
											);
										}}
									/>
								</div>
							))}
						</div>
					) : tab === "bulk" ? (
						<div className="flex flex-col gap-3 p-1">
							<Textarea
								value={bulkText}
								rows={8}
								aria-label="批量输入成员姓名"
								placeholder="每行输入一个名字，或用逗号分隔；解析时会自动同步人数（2~24 人）"
								onChange={(event) => setBulkText(event.target.value)}
							/>
							<div className="flex items-center justify-between gap-2">
								<span className="text-muted-foreground text-xs">
									支持换行或中英文逗号分隔，自动适配人数
								</span>
								<Button variant="secondary" size="sm" onClick={handleBulkApply}>
									解析到名单
								</Button>
							</div>
						</div>
					) : (
						<div className="grid max-h-72 grid-cols-1 gap-3 overflow-y-auto p-1 sm:grid-cols-2">
							{draftLots.map((lot, index) => (
								<div key={lot.id} className="flex items-center gap-2">
									<span className="w-6 shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
										{String(index + 1).padStart(2, "0")}
									</span>
									<Input
										value={lot.label}
										maxLength={32}
										aria-label={`第 ${index + 1} 条签文`}
										placeholder={`签文 ${index + 1}`}
										onChange={(event) => {
											const nextLabel = event.target.value;
											setDraftLots((prev) =>
												prev.map((item, idx) =>
													idx === index
														? { ...item, label: nextLabel }
														: item,
												),
											);
										}}
									/>
								</div>
							))}
						</div>
					)}
				</DialogBody>
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						取消
					</Button>
					<Button variant="primary" onClick={handleSubmit}>
						保存名单
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
