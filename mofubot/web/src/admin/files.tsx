import { Suspense, useState } from "react";
import { moment, size } from "../shared/format.ts";
import { api, download, type FileEntry, type FileSettings, type Site } from "./api.ts";
import { AudienceFields } from "./audience.tsx";
import { Icon } from "./icon.tsx";
import { change, refresh, useData } from "./query.ts";
import { ask, Button, Card, Check, Dialog, Field, FileButton, Hint, Loading, Mini, report, Text } from "./ui.tsx";

const contentOf = (path: string) => `files/content?path=${encodeURIComponent(path)}`;

/** 让它读写服务器上的文件 */
export function FilesCard({ sites }: { sites: Site[] }) {
	const settings = useData<FileSettings>("files");
	const [open, setOpen] = useState<"settings" | "browse" | null>(null);
	const { enabled, folders } = settings;
	return (
		<>
			<Card
				tone="lemon"
				icon="folder"
				title="文件"
				hint={["工作区", ...folders.map((f) => f.name)].join("，")}
				actions={
					<>
						<Button onClick={() => setOpen("browse")}>打开</Button>
						<Mini icon="edit" label="设置文件" onClick={() => setOpen("settings")} />
					</>
				}
			>
				<Check
					label="能读写文件"
					value={enabled}
					onChange={(on) => {
						change("PUT", "files", { ...settings, enabled: on }).catch(report);
					}}
				/>
				<Hint>写入、移动和删除之前都会先问本人。</Hint>
			</Card>
			{open === "settings" && <SettingsDialog value={settings} sites={sites} onClose={() => setOpen(null)} />}
			{open === "browse" && <Browser onClose={() => setOpen(null)} />}
		</>
	);
}

function SettingsDialog({ value, sites, onClose }: { value: FileSettings; sites: Site[]; onClose: () => void }) {
	const [draft, setDraft] = useState(value);
	const setFolder = (index: number, patch: Partial<FileSettings["folders"][number]>) =>
		setDraft({ ...draft, folders: draft.folders.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
	return (
		<Dialog title="文件" onClose={onClose} onSave={() => change("PUT", "files", draft)}>
			<Hint>
				工作区是它自己的文件夹，一直都在。下面可以再开放服务器上的其他文件夹，用 Docker
				运行时要先挂载进去。以点开头的文件不会给它看。
			</Hint>
			{draft.folders.map((f, i) => (
				<section
					key={i}
					aria-label={f.name || "新的文件夹"}
					className="flex flex-col gap-3 rounded-3xl bg-lilac p-4 [--field:var(--paper)]"
				>
					<Field label="名称">
						<Text required value={f.name} placeholder="比如：笔记" onChange={(name) => setFolder(i, { name })} />
					</Field>
					<Field label="在服务器上的位置">
						<Text required value={f.path} placeholder="/srv/notes" onChange={(path) => setFolder(i, { path })} />
					</Field>
					<div className="flex items-center gap-2">
						<div className="min-w-0 flex-1">
							<Check label="可以修改" value={f.write} onChange={(write) => setFolder(i, { write })} />
						</div>
						<Mini icon="trash" label="移除" onClick={() => setDraft({ ...draft, folders: draft.folders.toSpliced(i, 1) })} />
					</div>
				</section>
			))}
			<Button
				icon="add"
				onClick={() => setDraft({ ...draft, folders: [...draft.folders, { name: "", path: "", write: false }] })}
			>
				再加一个文件夹
			</Button>
			<AudienceFields value={draft} sites={sites} onChange={(v) => setDraft({ ...draft, ...v })} />
		</Dialog>
	);
}

function Browser({ onClose }: { onClose: () => void }) {
	const [parts, setParts] = useState<string[]>([]);
	const path = parts.join("/");
	const upload = async (files: File[]) => {
		const { entries } = await api<{ entries: FileEntry[] }>("GET", `files/list?path=${encodeURIComponent(path)}`);
		const taken = files.filter((f) => entries.some((e) => e.name === f.name)).map((f) => f.name);
		if (taken.length > 0 && !(await ask(`这里已经有 ${taken.join("、")}，换成新的吗？`))) return;
		try {
			for (const file of files) await api("PUT", contentOf(`${path}/${file.name}`), file);
		} finally {
			await refresh();
		}
	};
	return (
		<Dialog
			title={parts.at(-1) ?? "文件"}
			onClose={onClose}
			actions={
				<>
					<Button icon="back" label="上一层" disabled={parts.length === 0} onClick={() => setParts(parts.slice(0, -1))} />
					<FileButton icon="upload" multiple disabled={parts.length === 0} onFiles={upload}>
						上传
					</FileButton>
				</>
			}
		>
			<div className="min-h-84">
				<Suspense key={path} fallback={<Loading rows={4} />}>
					<Entries path={path} onOpen={(name) => setParts([...parts, name])} />
				</Suspense>
			</div>
		</Dialog>
	);
}

function Entries({ path, onOpen }: { path: string; onOpen: (name: string) => void }) {
	const { entries } = useData<{ entries: FileEntry[] }>(`files/list?path=${encodeURIComponent(path)}`);
	if (entries.length === 0) return <Hint>这里还是空的，可以上传文件，也可以让它写一个。</Hint>;
	return (
		<ul aria-label="文件" className="flex flex-col gap-1">
			{entries.map((e) => (
				<li key={e.name} className="flex items-center gap-1">
					<button
						type="button"
						aria-label={e.dir ? `打开 ${e.name}` : `下载 ${e.name}`}
						onClick={() => (e.dir ? onOpen(e.name) : download(contentOf(`${path}/${e.name}`), e.name).catch(report))}
						className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2.5 py-1.5 text-left transition-colors hover:bg-lilac"
					>
						<Icon name={e.dir ? "folder" : "doc"} size={36} />
						<span className="min-w-0 flex-1">
							<span className="block truncate font-cute text-[17px]/6">{e.name}</span>
							{!e.dir && (
								<span className="block truncate text-mut text-sm">
									{size(e.size)}，{moment(e.modified)}
								</span>
							)}
						</span>
						<Icon name={e.dir ? "next" : "download"} size={22} />
					</button>
					{path && (
						<Mini
							icon="trash"
							label={`删除 ${e.name}`}
							confirm={e.dir ? `删除“${e.name}”和里面的全部内容？` : `删除“${e.name}”？`}
							onClick={() => change("DELETE", contentOf(`${path}/${e.name}`))}
						/>
					)}
				</li>
			))}
		</ul>
	);
}
