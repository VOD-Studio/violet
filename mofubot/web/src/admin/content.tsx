import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { date } from "../shared/format.ts";
import { type AddedDocument, api } from "./api.ts";
import { Icon } from "./icon.tsx";
import { cn } from "./lib/utils.ts";
import { change, read, refresh, useData } from "./query.ts";
import { Column, Columns, Scroll } from "./scroll.tsx";
import { Area, Button, Card, Dialog, Empty, Field, FileButton, Hint, Skeleton, Strip, Text, toast, useAction } from "./ui.tsx";

interface Hit {
	id: string;
	title: string;
	url: string;
	excerpt: string;
	updated_at: string;
}

/** 编码不对时报错，不把乱码存进去 */
async function readText(file: File) {
	const data = await file.arrayBuffer();
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(data);
	} catch {
		throw new Error(`${file.name} 不是 UTF-8 编码的文本`);
	}
}

export function ContentTab({ base }: { base: string }) {
	const [query, setQuery] = useState("");
	const [search, setSearch] = useState("");
	const { data, isPlaceholderData: stale } = useQuery({
		...read<{ hits: Hit[] }>(`${base}/search?q=${encodeURIComponent(search)}`),
		placeholderData: keepPreviousData,
	});
	return (
		<Columns className="lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
			<Column label="内容检索" className="gap-4">
				<form
					className="field flex items-center gap-2.5 py-1.75 pr-2 pl-4"
					onSubmit={(e) => {
						e.preventDefault();
						setSearch(query);
					}}
				>
					<Icon name="search" size={34} />
					<Text
						type="search"
						aria-label="检索内容"
						value={query}
						onChange={setQuery}
						placeholder="问一句，看它能翻到什么"
						className="h-11 bg-transparent px-0 shadow-none!"
					/>
					<Button type="submit" kind="primary" state={stale ? "busy" : ""}>
						检索
					</Button>
				</form>
				<Hint>{search ? `“${search}”翻到的内容，排在前面的更相关` : "最近更新的内容。这里能看到的，就是它能检索到的"}</Hint>
				{!data && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-3xl" />)}
				{data?.hits.length === 0 && <Empty>没有翻到相关的内容。</Empty>}
				<ul
					className={cn(
						"grid grid-cols-[repeat(auto-fill,minmax(min(100%,30rem),1fr))] gap-x-4 gap-y-1 transition-opacity",
						stale && "opacity-45",
					)}
				>
					{data?.hits.map((h) => (
						<li key={h.id} className="flex gap-4 rounded-3xl px-3 py-3.5">
							<Icon name="doc" size={44} />
							<div className="min-w-0 flex-1">
								<h2 className="wrap-anywhere font-cute text-lg/6.5">
									{h.url ? (
										<a href={h.url} target="_blank" rel="noreferrer" className="rounded-md hover:underline">
											{h.title}
										</a>
									) : (
										h.title
									)}
								</h2>
								<p className="wrap-anywhere line-clamp-2">{h.excerpt}</p>
								<p className="wrap-anywhere text-mut text-sm">
									{date(h.updated_at)}，{h.id}
								</p>
							</div>
						</li>
					))}
				</ul>
			</Column>
			<Column>
				<Added base={base} />
			</Column>
		</Columns>
	);
}

function Added({ base }: { base: string }) {
	const { documents } = useData<{ documents: AddedDocument[] }>(`${base}/documents`);
	const [editing, setEditing] = useState<Partial<AddedDocument> | null>(null);
	const [draft, setDraft] = useState({ title: "", body: "", url: "" });
	const [state, run] = useAction();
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
		<Card dotted tape title="补充资料" hint="网站上没有、但它该知道的。谁都可能问到，别放不能公开的。">
			{documents.length > 0 && (
				<Scroll className="max-h-96">
					<ul aria-label="补充资料" className="flex flex-col gap-2.5">
						{documents.map((d) => (
							<Strip
								key={d.id}
								tone="paper"
								title={d.title}
								hint={date(d.updated_at)}
								actions={
									<>
										<Button
											kind="plain"
											icon="edit"
											label={`编辑 ${d.title}`}
											onClick={async () => setEditing(await api<AddedDocument>("GET", `${base}/documents/${d.id}`))}
										/>
										<Button
											kind="plain"
											icon="trash"
											label={`删除 ${d.title}`}
											confirm={`删除“${d.title}”？`}
											onClick={() => change("DELETE", `${base}/documents/${d.id}`)}
										/>
									</>
								}
							/>
						))}
					</ul>
				</Scroll>
			)}
			<form
				className="flex flex-col gap-2.5"
				onSubmit={(e) => {
					e.preventDefault();
					void run(async () => {
						await change("PUT", `${base}/documents`, draft);
						setDraft({ title: "", body: "", url: "" });
					});
				}}
			>
				<Text
					required
					aria-label="标题"
					placeholder="标题，比如：退货怎么算"
					value={draft.title}
					onChange={(title) => setDraft({ ...draft, title })}
				/>
				<Area
					required
					aria-label="正文"
					placeholder="写在这里，或者直接导入文件"
					value={draft.body}
					onChange={(body) => setDraft({ ...draft, body })}
				/>
				<Text
					type="url"
					aria-label="出处"
					placeholder="出处链接，可以不填"
					value={draft.url}
					onChange={(url) => setDraft({ ...draft, url })}
				/>
				<div className="grid grid-cols-2 gap-2.5">
					<FileButton accept=".txt,.md,.markdown,text/plain,text/markdown" multiple onFiles={importFiles}>
						导入文件
					</FileButton>
					<Button type="submit" kind="primary" state={state}>
						添加
					</Button>
				</div>
			</form>
			{editing && (
				<Dialog title="编辑资料" onClose={() => setEditing(null)} onSave={() => change("PUT", `${base}/documents`, editing)}>
					<Field label="标题">
						<Text required value={editing.title ?? ""} onChange={(title) => setEditing({ ...editing, title })} />
					</Field>
					<Field label="正文" help="纯文本或 Markdown。">
						<Area required rows={10} value={editing.body ?? ""} onChange={(body) => setEditing({ ...editing, body })} />
					</Field>
					<Field label="出处" help="可以不填。填写后，回答会附上这个链接。">
						<Text
							type="url"
							placeholder="https://"
							value={editing.url ?? ""}
							onChange={(url) => setEditing({ ...editing, url })}
						/>
					</Field>
				</Dialog>
			)}
		</Card>
	);
}
