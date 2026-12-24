import { useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";

export interface FileDrag {
	/** 拖着的东西里有图片或视频，可以选择直接看还是按原文件发。 */
	media: boolean;
	/** 当前位置松手会按原文件发送。 */
	asFile: boolean;
}

/** 标在松手后按原文件发送的区域上。 */
export const DROP_AS_FILE = "data-drop-as-file";

/**
 * 从系统里拖文件到 `target` 任意位置时接住，返回拖动状态；没有拖动或不在范围内时为 null。
 *
 * @remarks 拖到范围外松手不会让浏览器离开本页去打开文件；页面里的图片、文字和已由别处处理的拖动不受影响。
 */
export function useFileDrop(
	target: HTMLElement | null,
	onDrop: (files: File[], asFile: boolean) => void,
): FileDrag | null {
	const [drag, setDrag] = useState<FileDrag | null>(null);
	const receive = useEffectEvent(onDrop);

	useEffect(() => {
		if (!target) return;
		// 拖页面里的图片时浏览器也会报告带有文件
		let internal = false;
		const inside = (node: EventTarget | null) => node instanceof Node && target.contains(node);
		const asFile = (event: DragEvent) =>
			event.target instanceof Element && event.target.closest(`[${DROP_AS_FILE}]`) !== null;
		const accepts = (event: DragEvent): event is DragEvent & { dataTransfer: DataTransfer } =>
			!internal &&
			!event.defaultPrevented &&
			Boolean(event.dataTransfer?.types.includes("Files"));

		const onDragStart = () => {
			internal = true;
		};
		const onDragEnd = () => {
			internal = false;
		};
		const onDragOver = (event: DragEvent) => {
			if (!accepts(event)) return;
			event.preventDefault();
			if (!inside(event.target)) {
				event.dataTransfer.dropEffect = "none";
				setDrag(null);
				return;
			}
			event.dataTransfer.dropEffect = "copy";
			const next: FileDrag = {
				media: [...event.dataTransfer.items].some((item) =>
					/^(image|video)\//.test(item.type),
				),
				asFile: asFile(event),
			};
			setDrag((current) =>
				current?.media === next.media && current.asFile === next.asFile ? current : next,
			);
		};
		const onDragLeave = (event: DragEvent) => {
			if (!inside(event.relatedTarget)) setDrag(null);
		};
		const onDropped = (event: DragEvent) => {
			setDrag(null);
			if (!accepts(event)) return;
			event.preventDefault();
			if (!inside(event.target)) return;
			const items = [...event.dataTransfer.items].filter((item) => item.kind === "file");
			const files = items.flatMap((item) => {
				if (item.webkitGetAsEntry?.()?.isDirectory) return [];
				return item.getAsFile() ?? [];
			});
			if (files.length < items.length) {
				toast.error("不能直接发送文件夹，可以压缩成 zip 再发");
			}
			if (files.length > 0) receive(files, asFile(event));
		};

		window.addEventListener("dragstart", onDragStart);
		window.addEventListener("dragend", onDragEnd);
		window.addEventListener("dragenter", onDragOver);
		window.addEventListener("dragover", onDragOver);
		window.addEventListener("dragleave", onDragLeave);
		window.addEventListener("drop", onDropped);
		return () => {
			window.removeEventListener("dragstart", onDragStart);
			window.removeEventListener("dragend", onDragEnd);
			window.removeEventListener("dragenter", onDragOver);
			window.removeEventListener("dragover", onDragOver);
			window.removeEventListener("dragleave", onDragLeave);
			window.removeEventListener("drop", onDropped);
		};
	}, [target]);

	return drag;
}
