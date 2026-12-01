import { useChunkedUpload } from "@entities/media/hooks/use-chunked-upload";
import { adminPostsRootKey } from "@entities/post/api/admin-list";
import { adminSeriesRootKey } from "@entities/series/api/admin-keys";
import { useHasPermission } from "@features/auth/hooks/usePermissions";
import { matchesAcceptedFile } from "@shared/lib/matches-accepted-file";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	Button,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
	iconProps,
} from "@violet/ui";
import { FileInput, FolderOpen } from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import type { MarkdownImportResult } from "../model/types";

const markdownTypes = ".md,.markdown";
const imageTypes = "image/*,.png,.jpg,.jpeg,.webp,.gif,.avif,.svg,.bmp,.tif,.tiff,.ico";
const imageStatus = { uploaded: "已上传", missing: "缺失", manual: "需手动替换" };
const filePath = (file: File) => file.webkitRelativePath || file.name;

/** 页头入口；成功项在当前批次不再提交，失败项可补选文件后重试。 */
export function PostMarkdownImport() {
	const queryClient = useQueryClient();
	const canOpenDraft = useHasPermission("post:view");
	const { uploadFile } = useChunkedUpload({ purpose: "post" });
	const [open, setOpen] = useState(false);
	const [documents, setDocuments] = useState<Map<string, File>>(() => new Map());
	const [assets, setAssets] = useState<File[]>([]);
	const [results, setResults] = useState<Map<File, MarkdownImportResult>>(() => new Map());
	const [active, setActive] = useState<File | null>(null);
	const [notice, setNotice] = useState("");
	const run = useRef<AbortController | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const folderInput = useRef<HTMLInputElement>(null);
	useEffect(() => () => run.current?.abort(), []);

	const files = [...documents.values()];
	const remaining = files.filter((file) => !results.get(file)?.ok);
	const failures = files.filter((file) => results.get(file)?.ok === false).length;
	const successes = files.length - remaining.length;
	const busy = active !== null;

	const select = (event: ChangeEvent<HTMLInputElement>) => {
		const selected = Array.from(event.currentTarget.files ?? []);
		event.currentTarget.value = "";
		if (!selected.length || run.current) return;
		const docs = selected.filter((file) => matchesAcceptedFile(file, markdownTypes));
		const pictures = selected.filter((file) => matchesAcceptedFile(file, imageTypes));
		setNotice(docs.length || pictures.length ? "" : "所选内容中没有 Markdown 文件或图片。");
		setDocuments((previous) => {
			const next = new Map(previous);
			for (const file of docs) {
				const old = next.get(filePath(file));
				if (!old || !results.get(old)?.ok) next.set(filePath(file), file);
			}
			return next;
		});
		// 文件选择器不提供目录；不能用裸文件名合并不同目录的同名图片。
		const paths = new Set(pictures.map((file) => file.webkitRelativePath).filter(Boolean));
		setAssets((previous) => [
			...previous.filter((file) => !paths.has(file.webkitRelativePath)),
			...pictures,
		]);
	};

	const start = async () => {
		if (run.current || !remaining[0]) return;
		const controller = new AbortController();
		run.current = controller;
		setActive(remaining[0]);
		setNotice("");
		let changed = false;
		let inSeries = false;
		try {
			// 文件读取与图片语法解析仅在浏览器提交时使用，不能进入清单首屏。
			const { importMarkdownFiles } = await import("../model/import-markdown-draft");
			await importMarkdownFiles({
				files: remaining,
				assets,
				uploadFile,
				signal: controller.signal,
				onStart: setActive,
				onResult: (file, result) => {
					if (result.ok) {
						changed = true;
						inSeries ||= result.inSeries;
					}
					if (!controller.signal.aborted)
						setResults((old) => new Map(old).set(file, result));
				},
			});
		} catch (error) {
			if (!controller.signal.aborted)
				setNotice(error instanceof Error ? error.message : "未能加载导入工具，请重试。");
		} finally {
			run.current = null;
			if (!controller.signal.aborted) setActive(null);
			if (changed) {
				const updates = [queryClient.invalidateQueries({ queryKey: adminPostsRootKey })];
				if (inSeries)
					updates.push(queryClient.invalidateQueries({ queryKey: adminSeriesRootKey }));
				await Promise.all(updates);
			}
		}
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (run.current) return;
				if (next) {
					setDocuments(new Map());
					setAssets([]);
					setResults(new Map());
					setNotice("");
				}
				setOpen(next);
			}}
		>
			<DialogTrigger asChild>
				<Button size="sm" variant="outline">
					<FileInput {...iconProps(14)} />
					导入 Markdown
				</Button>
			</DialogTrigger>
			<DialogContent size="lg" showCloseButton={!busy}>
				<DialogHeader>
					<DialogTitle>导入 Markdown</DialogTitle>
					<DialogDescription>
						每个 Markdown
						文件生成一篇草稿，不会发布。要保留图片的相对路径，请选择包含文章和图片的文件夹。
					</DialogDescription>
				</DialogHeader>
				<DialogBody className="space-y-4">
					<div className="flex flex-wrap gap-2">
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={() => fileInput.current?.click()}
						>
							<FileInput {...iconProps(14)} />
							选择文件
						</Button>
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onClick={() => folderInput.current?.click()}
						>
							<FolderOpen {...iconProps(14)} />
							选择文件夹
						</Button>
						<input
							hidden
							type="file"
							aria-label="选择 Markdown 和图片"
							accept={`${markdownTypes},${imageTypes}`}
							multiple
							ref={fileInput}
							onChange={select}
						/>
						<input
							hidden
							type="file"
							aria-label="选择包含 Markdown 的文件夹"
							{...{ webkitdirectory: "" }}
							multiple
							ref={folderInput}
							onChange={select}
						/>
					</div>
					<p className="text-sm text-muted-foreground">
						文件开头可用两行 <code>---</code> 包住 YAML：<code>title</code>
						（默认文件名）、<code>slug</code>、<code>tags</code>（已有标签名）、
						<code>series</code>（系列 slug）、<code>cover</code>、
						<code>canonical_url</code>（转载原文链接）。
					</p>
					{(files.length > 0 || assets.length > 0) && (
						<p role="status" className="text-sm">
							{files.length} 个文稿 · {assets.length} 张备选图片
							{successes + failures > 0 &&
								` · 已生成 ${successes} 篇草稿，${failures} 篇未导入`}
						</p>
					)}
					{notice && (
						<p role="alert" className="text-sm text-destructive">
							{notice}
						</p>
					)}
					{files.length > 0 && (
						<ul className="space-y-3" aria-label="逐文件导入结果">
							{files.map((file) => {
								const result = results.get(file);
								return (
									<li
										key={filePath(file)}
										className="space-y-1 wrap-anywhere text-sm"
									>
										<div className="flex flex-wrap items-baseline gap-x-2">
											<strong>{filePath(file)}</strong>
											<span>
												{active === file
													? "正在导入…"
													: result?.ok
														? "已生成草稿"
														: result
															? "未导入"
															: "待导入"}
											</span>
											{result?.ok && !busy && canOpenDraft && (
												<Link
													to="/admin/posts/$id"
													params={{ id: result.id }}
													className="text-primary underline"
													aria-label={`编辑草稿：${result.title}`}
												>
													编辑草稿
												</Link>
											)}
										</div>
										{result && !result.ok && (
											<p className="text-destructive">{result.error}</p>
										)}
										{result && result.ignored.length > 0 && (
											<p className="text-muted-foreground">
												未导入的字段：{result.ignored.join("、")}。
											</p>
										)}
										{result && result.images.length > 0 && (
											<ul
												aria-label="图片处理结果"
												className="space-y-1 text-muted-foreground"
											>
												{result.images.map((image) => (
													<li key={`${image.source}:${image.detail}`}>
														{imageStatus[image.status]} ·{" "}
														<code>{image.source}</code>：{image.detail}
													</li>
												))}
											</ul>
										)}
									</li>
								);
							})}
						</ul>
					)}
				</DialogBody>
				<DialogFooter>
					<Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
						关闭
					</Button>
					{(remaining.length > 0 || !successes) && (
						<Button disabled={!remaining.length || busy} loading={busy} onClick={start}>
							{failures && failures === remaining.length
								? `重试 ${failures} 篇`
								: "生成草稿"}
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
