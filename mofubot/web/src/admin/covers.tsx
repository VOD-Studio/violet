import { useEffect, useRef, useState } from "react";
import type { Cover, Covers, PersonaLibrary } from "./api.ts";
import { served } from "./i18n.ts";
import { Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, refresh, useData } from "./query.ts";
import { Button, Choice, Combo, Count, Dialog, Field, FileButton, Hint, Mini, Seg, Text, toast } from "./ui.tsx";

/** 与服务端的上限一致 */
const MAX_SIZE = 20 << 20;
const CHORUS = 45;
const ORIGINALS = ".mp3,.wav,.flac,.ogg,audio/mpeg,audio/wav,audio/flac,audio/ogg";

const STAGES: Record<NonNullable<Cover["stage"]>, string> = {
	queue: "正在准备",
	download: "第一次使用，正在下载模型文件",
	separate: "正在分开人声和伴奏",
	convert: "正在换声",
	mix: "正在混音",
};

const useCovers = () => useData<Covers>("covers", ({ covers }) => covers.some((c) => c.state !== "failed") && 3_000);

/** 选一首原曲，用人设的声音翻唱 */
export function MakeCover({ versions }: { versions: string[] }) {
	const { trouble } = useCovers();
	const [file, setFile] = useState<File | null>(null);
	if (trouble)
		return (
			<Button icon="mic" onClick={() => toast(served(trouble))}>
				做翻唱
			</Button>
		);
	return (
		<>
			<FileButton
				icon="mic"
				accept={ORIGINALS}
				onFiles={async ([picked]) => {
					if (!picked) return;
					if (picked.size > MAX_SIZE) throw new Error(`${picked.name} 超过 20 MB，可以先转成 MP3`);
					setFile(picked);
				}}
			>
				做翻唱
			</FileButton>
			{file && <CoverDialog file={file} versions={versions} onClose={() => setFile(null)} />}
		</>
	);
}

type Part = "chorus" | "whole" | "own";

function CoverDialog({ file, versions, onClose }: { file: File; versions: string[]; onClose: () => void }) {
	const { personas, default: own, presets } = useData<PersonaLibrary>("personas");
	const [title, setTitle] = useState("");
	const [version, setVersion] = useState("");
	const [persona, setPersona] = useState(own.id);
	const [part, setPart] = useState<Part>("chorus");
	const [start, setStart] = useState(0);
	const [seconds, setSeconds] = useState(CHORUS);
	return (
		<Dialog
			title="做翻唱"
			saveLabel="开始做"
			onClose={onClose}
			onSave={async () => {
				const query = new URLSearchParams({
					name: file.name,
					title,
					version,
					persona,
				});
				if (part !== "whole") query.set("seconds", String(part === "chorus" ? CHORUS : seconds));
				if (part === "own") query.set("start", String(start));
				await change("POST", `covers?${query}`, file);
				toast("已经排上，做好后会出现在歌单里");
			}}
		>
			<Hint>主唱换成人设的声音，伴奏和唱法都是原曲的。请确认你有权使用这首歌。</Hint>
			<Field label="歌名" help={`不填就按文件名“${file.name}”来写。`}>
				<Text value={title} onChange={setTitle} />
			</Field>
			<Field label="版本">
				<Combo
					value={version}
					placeholder={part === "chorus" ? "副歌" : "比如：抖音版"}
					options={versions.map((v) => ({ value: v, label: v }))}
					onChange={setVersion}
				/>
			</Field>
			<Field label="用谁的声音唱">
				<Choice
					value={persona}
					options={[own, ...personas, ...presets].map((p) => ({ value: p.id, label: p.name }))}
					onChange={setPersona}
				/>
			</Field>
			<div className="flex flex-col gap-1.5">
				<Seg
					label="唱哪一段"
					value={part}
					onChange={setPart}
					items={[
						["chorus", "副歌"],
						["whole", "整首"],
						["own", "自己选"],
					]}
				/>
				<Hint>
					{part === "chorus"
						? "自动找出副歌，不到一分钟。没有显卡时要做几分钟。"
						: part === "whole"
							? "没有显卡时一首要做半小时左右，最长 8 分钟。"
							: "从指定的地方开始唱，最长 8 分钟。"}
				</Hint>
			</div>
			{/* 用不到时只变灰，切换时弹窗大小不变 */}
			<div inert={part !== "own"} className={cn("flex flex-col gap-4.5 transition-opacity", part !== "own" && "opacity-35")}>
				<Count label="从第几秒开始" value={start} step={5} unit="秒" onChange={setStart} />
				<Count label="唱多久" value={seconds} step={5} unit="秒" zero="到结尾" max={480} onChange={setSeconds} />
			</div>
		</Dialog>
	);
}

/** 还没有做好的翻唱，都做好时不显示 */
export function CoverQueue({ personas }: { personas: Map<string, string> }) {
	const { covers } = useCovers();
	const left = useRef(covers.length);
	useEffect(() => {
		// 少了一首就是做好了，歌单要重新读
		if (covers.length < left.current) void refresh();
		left.current = covers.length;
	}, [covers.length]);
	if (covers.length === 0) return null;
	return (
		<ul aria-label="正在做的翻唱" className="flex flex-col gap-2">
			{covers.map((c) => (
				<li key={c.id} className="flex items-center gap-3 rounded-3xl bg-lemon py-2.5 pr-2.5 pl-4">
					<Icon name="mic" size={34} />
					<span className="min-w-0 flex-1">
						<span className="block truncate">{c.version ? `${c.title}（${c.version}）` : c.title}</span>
						<span className="wrap-anywhere block text-mut text-sm tabular-nums">
							{personas.get(c.persona) ?? "已经删除的人设"}，{progress(c)}
						</span>
					</span>
					{c.state === "failed" && (
						<Mini icon="refresh" label={`重新做 ${c.title}`} onClick={() => change("POST", `covers/${c.id}/retry`)} />
					)}
					<Mini
						icon="close"
						label={c.state === "failed" ? `移除 ${c.title}` : `取消 ${c.title}`}
						confirm={c.state === "working" ? `“${c.title}”正在做，取消后要从头再来。取消？` : undefined}
						onClick={() => change("DELETE", `covers/${c.id}`)}
					/>
				</li>
			))}
		</ul>
	);
}

function progress({ state, error, stage, progress = 0 }: Cover) {
	if (state === "failed") return `没有做成：${served(error ?? "")}`;
	if (state === "waiting" || !stage) return "排队中";
	return progress > 0 && progress < 1 ? `${STAGES[stage]} ${Math.round(progress * 100)}%` : STAGES[stage];
}
