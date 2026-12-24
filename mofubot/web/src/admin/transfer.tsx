import { useState } from "react";
import { date, number } from "../shared/format.ts";
import { api, download } from "./api.ts";
import { refresh } from "./query.ts";
import { Button, Card, Check, Dialog, FileButton, Hint } from "./ui.tsx";

interface Report {
	site: string;
	exported_at: string;
	counts: { kind: string; added: number; existing: number }[];
}

const KINDS: Record<string, string> = {
	personas: "人设",
	settings: "网站设置",
	rooms: "聊天室和学到的说法",
	memories: "记忆",
	conversations: "对话和提醒",
	stickers: "自己上传的表情",
	songs: "歌单",
	voices: "音色",
	documents: "补充资料",
};

/** 把一个网站搬到另一套部署，或把两边的数据合到一起 */
export function Transfer({ base }: { base: string }) {
	const [file, setFile] = useState<File>();
	const [report, setReport] = useState<Report>();
	return (
		<Card tone="lilac" title="搬家" hint="换服务器时导出，在新的部署里导入。两边都有的不会重复。">
			<div className="grid grid-cols-2 gap-2.5">
				<Button onClick={() => download(`${base}/export`)}>导出</Button>
				<FileButton
					accept=".gz"
					onFiles={async ([chosen]) => {
						setReport(await api<Report>("POST", `${base}/import`, chosen));
						setFile(chosen);
					}}
				>
					导入
				</FileButton>
			</div>
			<p className="text-mut text-sm">里面有用户的对话和记忆，请妥善保管。不含模型密钥。</p>
			{file && report && <Preview base={base} file={file} report={report} onClose={() => setFile(undefined)} />}
		</Card>
	);
}

function Preview({ base, file, report, onClose }: { base: string; file: File; report: Report; onClose: () => void }) {
	// 设置会整个换掉，默认不动现在的
	const [skipped, setSkipped] = useState(["settings"]);
	const chosen = report.counts.filter((c) => !skipped.includes(c.kind)).map((c) => c.kind);
	return (
		<Dialog
			title={`从“${report.site}”导入`}
			saveLabel="导入"
			onClose={onClose}
			onSave={async () => {
				if (chosen.length === 0) throw new Error("还没有选要导入的内容");
				await api("POST", `${base}/import?apply=1&kinds=${chosen.join(",")}`, file);
				await refresh();
			}}
		>
			<Hint>这份数据导出于 {date(report.exported_at)}。中途出错时一条都不会保存，可以重新导入。</Hint>
			<div>
				{report.counts.map(({ kind, added, existing }) => (
					<Check
						key={kind}
						label={KINDS[kind] ?? kind}
						help={
							kind === "settings"
								? "会换掉这个网站现在的设置"
								: `新增 ${number(added)}${existing > 0 ? `，已经有 ${number(existing)}` : ""}`
						}
						value={!skipped.includes(kind)}
						onChange={(on) => setSkipped(on ? skipped.filter((k) => k !== kind) : [...skipped, kind])}
					/>
				))}
			</div>
			{report.counts.length === 0 && <p>里面没有可以导入的内容。</p>}
		</Dialog>
	);
}
