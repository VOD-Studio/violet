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
	Segmented,
	Textarea,
} from "@violet/ui";
import { useEffect, useState } from "react";
import { normalizeLots, normalizeParticipants } from "../model/engine";
import type { DrawLot, DrawMode, Participant } from "../model/types";

export interface RosterDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	mode: DrawMode;
	participants: readonly Participant[];
	lots: readonly DrawLot[];
	onSave: (participants: Participant[], lots: DrawLot[]) => void;
}

type RosterTab = "members" | "bulk" | "lots";

/**
 * 公开的 8 人名单与签文编辑弹窗（不含任何暗箱信息）。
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

	const handleBulkApply = () => {
		const lines = bulkText
			.split(/[\n,，]/)
			.map((item) => item.trim())
			.filter(Boolean);
		if (lines.length === 0) return;
		setDraftParticipants((prev) =>
			prev.map((person, index) => ({
				...person,
				name: lines[index] ?? person.name,
			})),
		);
		setTab("members");
	};

	const handleSubmit = () => {
		const nextParticipants = normalizeParticipants(draftParticipants);
		const nextLots = normalizeLots(draftLots);
		onSave(nextParticipants, nextLots);
		onOpenChange(false);
	};

	const segments: { value: RosterTab; label: string }[] = [
		{ value: "members", label: "8 人名单" },
		{ value: "bulk", label: "批量粘贴" },
		...(mode === "flip" ? [{ value: "lots" as const, label: "8 条签文" }] : []),
	];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent size="md">
				<DialogHeader>
					<DialogTitle>编辑参与名单</DialogTitle>
					<DialogDescription>
						固定 8 位成员参与抽签，空白项会自动保留默认编号。
					</DialogDescription>
				</DialogHeader>
				<DialogBody className="flex flex-col gap-4">
					<Segmented
						value={tab}
						onValueChange={(value) => setTab(value)}
						segments={segments}
						block
					/>

					{tab === "members" ? (
						<div className="grid grid-cols-1 gap-3 p-0.5 sm:grid-cols-2">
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
						<div className="flex flex-col gap-3 p-0.5">
							<Textarea
								value={bulkText}
								rows={8}
								aria-label="批量输入 8 位成员姓名"
								placeholder="每行输入一个名字，或用逗号分隔，最多读取前 8 位"
								onChange={(event) => setBulkText(event.target.value)}
							/>
							<div className="flex items-center justify-between gap-2">
								<span className="text-muted-foreground text-xs">
									支持换行或中英文逗号分隔
								</span>
								<Button variant="secondary" size="sm" onClick={handleBulkApply}>
									解析到名单
								</Button>
							</div>
						</div>
					) : (
						<div className="grid grid-cols-1 gap-3 p-0.5 sm:grid-cols-2">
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
