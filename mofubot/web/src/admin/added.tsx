import { Plus, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { type AddedDocument, api } from "./api.ts";
import { change, refresh, useData } from "./query.ts";
import { Area, Button, Dialog, Field, FileButton, Panel, Row, Rows, Text, toast } from "./ui.tsx";

/** 编码不对时报错，不把乱码存进去 */
async function readText(file: File) {
	const data = await file.arrayBuffer();
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(data);
	} catch {
		throw new Error(`${file.name} 不是 UTF-8 编码的文本`);
	}
}

export function AddedSection({ base }: { base: string }) {
	const { documents } = useData<{ documents: AddedDocument[] }>(`${base}/documents`);
	const [editing, setEditing] = useState<Partial<AddedDocument> | null>(null);
	const importFiles = async (files: File[]) => {
		try {
			for (const file of files) {
				const title = file.name.replace(/\.[^.]+$/, "");
				await api("PUT", `${base}/documents`, { title, body: await readText(file), url: "" });
			}
			toast(`已导入 ${files.length} 份资料`);
		} finally {
			await refresh();
		}
	};
	return (
		<Panel
			title="补充资料"
			hint="网站上没有、但希望助手知道的内容，例如常见问题。所有人都可能问到，不要放不能公开的内容。"
			actions={
				<>
					<FileButton icon={Upload} accept=".txt,.md,.markdown,text/plain,text/markdown" multiple onFiles={importFiles}>
						导入文件
					</FileButton>
					<Button icon={Plus} onClick={() => setEditing({})}>
						添加
					</Button>
				</>
			}
		>
			{documents.length > 0 && (
				<Rows>
					{documents.map((d) => (
						<Row
							key={d.id}
							title={d.title}
							hint={new Date(d.updated_at).toLocaleDateString()}
							actions={
								<>
									<Button onClick={async () => setEditing(await api<AddedDocument>("GET", `${base}/documents/${d.id}`))}>
										编辑
									</Button>
									<Button
										kind="danger"
										icon={Trash2}
										label="删除"
										confirm={`删除“${d.title}”？`}
										onClick={() => change("DELETE", `${base}/documents/${d.id}`)}
									/>
								</>
							}
						/>
					))}
				</Rows>
			)}
			{editing && (
				<Dialog
					title={editing.id ? "编辑资料" : "添加资料"}
					onClose={() => setEditing(null)}
					onSave={() => change("PUT", `${base}/documents`, editing)}
				>
					<Field label="标题">
						<Text required value={editing.title ?? ""} onChange={(title) => setEditing({ ...editing, title })} />
					</Field>
					<Field label="正文" help="纯文本或 Markdown。">
						<Area required rows={10} value={editing.body ?? ""} onChange={(body) => setEditing({ ...editing, body })} />
					</Field>
					<Field label="出处" help="可选。填写后，回答会附上这个链接。">
						<Text
							type="url"
							placeholder="https://"
							value={editing.url ?? ""}
							onChange={(url) => setEditing({ ...editing, url })}
						/>
					</Field>
				</Dialog>
			)}
		</Panel>
	);
}
