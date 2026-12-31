/** 快于这个时间传完一片，说明带宽有富余，可以多传一片。 */
const FAST_MS = 1000;
/** 慢于这个时间说明线路已经排队，退回一次一片，给消息等小请求让路。 */
const SLOW_MS = 2000;
const MAX_PARALLEL = 3;

/** 分片发送的输入与回调。 */
export interface SendChunksOptions {
	/** 还没上传的分片序号，按顺序开始发送。 */
	pending: number[];
	/** 发送一片，成功时返回它的字节数。 */
	send: (index: number, onSent: (bytes: number) => void) => Promise<number>;
	/** 已保存和正在发送的字节数之和，不含开始前就已上传的部分。 */
	onProgress: (bytes: number) => void;
	signal?: AbortSignal;
}

/**
 * 按线路快慢决定同时发送几片，最多 3 片。
 *
 * 上传与其他接口共用一条连接，排在前面的分片越多，后面的请求等得越久。
 *
 * @remarks 某一片失败后不再开始新的，等已经发出的都有结果才抛出错误，它们的成功结果仍然有效。
 */
export async function sendChunks({ pending, send, onProgress, signal }: SendChunksOptions) {
	const queue = [...pending];
	const sending = new Map<number, number>();
	const active = new Set<Promise<void>>();
	const failures: unknown[] = [];
	let saved = 0;
	let parallel = 1;
	const report = () => onProgress([...sending.values()].reduce((sum, sent) => sum + sent, saved));
	const run = async (index: number) => {
		const started = performance.now();
		sending.set(index, 0);
		try {
			const size = await send(index, (bytes) => {
				if (!sending.has(index)) return;
				sending.set(index, bytes);
				report();
			});
			saved += size;
			const elapsed = performance.now() - started;
			if (elapsed > SLOW_MS) parallel = 1;
			else if (elapsed < FAST_MS) parallel = Math.min(MAX_PARALLEL, parallel + 1);
		} catch (error) {
			failures.push(error);
		} finally {
			// 没传完的分片要重新发送，进度退回到服务端已保存的部分
			sending.delete(index);
			report();
		}
	};
	while (queue.length || active.size) {
		while (queue.length && active.size < parallel && !failures.length && !signal?.aborted) {
			const task = run(queue.shift() as number).finally(() => active.delete(task));
			active.add(task);
		}
		if (!active.size) break;
		await Promise.race(active);
	}
	signal?.throwIfAborted();
	if (failures.length) throw failures[0];
}
