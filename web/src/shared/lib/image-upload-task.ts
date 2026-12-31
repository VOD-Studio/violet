export interface UploadedImage {
	id: string;
	url: string;
	width: number;
	height: number;
	size: number;
}

/** 分几步的上传现在做到哪一步，percent 是这一步自己的进度。 */
export interface UploadStep {
	kind: "compress" | "upload";
	percent: number;
}

/** 上传任务可由输入框和提交后的预览共同持有；最后一个持有者放手时取消没传完的上传并释放本地 URL。 */
export interface ImageUploadTask {
	file: File;
	previewURL: string;
	readonly result: UploadedImage | undefined;
	readonly progress: number;
	/** 只有分几步的上传才有。 */
	readonly step?: UploadStep;
	/** 返回可重复调用的释放函数。 */
	retain: () => () => void;
	/** 复用进行中的上传和成功结果；失败后再次调用会重试，没有持有者后不再开始。 */
	upload: (onProgress?: (percent: number) => void) => Promise<UploadedImage>;
}

export interface ImageUploadReference {
	/** 当前正文占位符的 ID，上传完成前为本地 ID。 */
	id: string;
	task: ImageUploadTask;
}

export function createImageUploadTask(
	file: File,
	upload: (
		file: File,
		onProgress: (percent: number, step?: UploadStep) => void,
		signal: AbortSignal,
	) => Promise<UploadedImage>,
): ImageUploadTask {
	const previewURL = URL.createObjectURL(file);
	let holders = 0;
	let controller = new AbortController();
	let result: UploadedImage | undefined;
	let pending: Promise<UploadedImage> | undefined;
	let progress = 0;
	let step: UploadStep | undefined;
	const listeners = new Set<(percent: number) => void>();
	return {
		file,
		previewURL,
		get result() {
			return result;
		},
		get progress() {
			return progress;
		},
		get step() {
			return step;
		},
		retain() {
			holders++;
			if (controller.signal.aborted) controller = new AbortController();
			let released = false;
			return () => {
				if (released) return;
				released = true;
				if (--holders > 0) return;
				controller.abort();
				pending = undefined;
				URL.revokeObjectURL(previewURL);
			};
		},
		async upload(onProgress) {
			if (result) return result;
			const { signal } = controller;
			signal.throwIfAborted();
			if (onProgress) {
				listeners.add(onProgress);
				onProgress(progress);
			}
			try {
				if (!pending) {
					const current = upload(
						file,
						(percent, current) => {
							progress = percent;
							step = current;
							for (const listener of listeners) listener(percent);
						},
						signal,
					)
						.then((image) => {
							result = image;
							return image;
						})
						.finally(() => {
							if (pending === current) pending = undefined;
						});
					pending = current;
				}
				return await pending;
			} finally {
				if (onProgress) listeners.delete(onProgress);
			}
		},
	};
}
