import { brotliCompressSync, gzipSync, constants as zlibConstants } from "node:zlib";
import { anonymousRenderVariant } from "./visitor-cookies";

/** 响应头：`miss` 现渲染并存下，`hit` 用新鲜副本，`stale` 渲染失败后用旧副本。 */
export const HTML_CACHE_HEADER = "x-ssr-cache";

/** 小于该阈值的 HTML 不做预压缩，避免小文本压缩开销和体积反增。 */
const MIN_PRECOMPRESS_BYTES = 1024;

export interface AnonymousHtmlCacheOptions {
	/** 哪些路径的匿名页面可以在游客之间共享 */
	cacheable: (pathname: string) => boolean;
	/** 副本的新鲜期，也是内容更新后游客最迟看到新版的时间 */
	ttlMs: number;
	/** 过了新鲜期、重新渲染又失败时，旧副本还能顶替多久 */
	staleIfErrorMs: number;
	/** 全部副本正文的字节上限，超出时淘汰最久没被读到的 */
	maxBytes: number;
	/** @default Date.now */
	now?: () => number;
}

interface Entry {
	body: Uint8Array<ArrayBuffer>;
	br?: Uint8Array<ArrayBuffer>;
	gzip?: Uint8Array<ArrayBuffer>;
	sizeBytes: number;
	headers: [string, string][];
	storedAt: number;
}

type CoalesceOutcome = { kind: "stored"; entry: Entry } | { kind: "failed" } | { kind: "bypass" };

function toOwnedUint8Array(buf: Buffer): Uint8Array<ArrayBuffer> {
	const copy = new Uint8Array(new ArrayBuffer(buf.byteLength));
	copy.set(buf);
	return copy;
}

function buildEntry(
	body: Uint8Array<ArrayBuffer>,
	headers: [string, string][],
	storedAt: number,
): Entry {
	let br: Uint8Array<ArrayBuffer> | undefined;
	let gzip: Uint8Array<ArrayBuffer> | undefined;
	if (body.byteLength >= MIN_PRECOMPRESS_BYTES) {
		// 质量 4（文本模式）在 100KB HTML 上耗时 <2ms，压缩率仍明显优于 gzip -6。
		const brBuf = brotliCompressSync(body, {
			params: {
				[zlibConstants.BROTLI_PARAM_QUALITY]: 4,
				[zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
			},
		});
		if (brBuf.byteLength < body.byteLength) {
			br = toOwnedUint8Array(brBuf);
		}
		const gzBuf = gzipSync(body, { level: 6 });
		if (gzBuf.byteLength < body.byteLength) {
			gzip = toOwnedUint8Array(gzBuf);
		}
	}
	return {
		body,
		br,
		gzip,
		sizeBytes: body.byteLength + (br?.byteLength ?? 0) + (gzip?.byteLength ?? 0),
		headers,
		storedAt,
	};
}

function acceptsEncoding(header: string | null, encoding: string): boolean {
	if (!header) return false;
	for (const part of header.split(",")) {
		const [rawToken, ...params] = part.split(";");
		if (rawToken?.trim().toLowerCase() !== encoding) continue;
		for (const param of params) {
			const [k, v] = param.split("=");
			if (k?.trim().toLowerCase() === "q") {
				const q = Number.parseFloat(v?.trim() ?? "");
				if (!Number.isNaN(q) && q <= 0) return false;
			}
		}
		return true;
	}
	return false;
}

function appendVary(headers: Headers, token: string) {
	const existing = headers.get("vary");
	if (!existing) {
		headers.set("vary", token);
		return;
	}
	const parts = existing.split(",").map((part) => part.trim().toLowerCase());
	if (!parts.includes(token.toLowerCase())) {
		headers.set("vary", `${existing}, ${token}`);
	}
}

function withPrivateNoStore(response: Response): Response {
	if (!(response.headers.get("content-type") ?? "").startsWith("text/html")) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.set("cache-control", "private, no-store");
	headers.set("x-accel-expires", "0");
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

/**
 * 只在游客之间共享的 SSR 页面缓存，常驻当前进程。
 *
 * 带着名单外 cookie 的请求既不读也不写；副本按路径与访客偏好指纹区分，
 * 落缓存时预压缩 br/gzip 消除每请求重复压缩，并在未命中或过期刷新期间合并并发渲染（singleflight）。
 * 默认无偏好游客响应附带 `X-Accel-Expires` 供前置 Nginx 做短时微缓存，其余变体一律标 `0`。
 *
 * @returns 处理单个请求的函数：命中或复用在途渲染时不重复调用 `render`
 */
export function createAnonymousHtmlCache({
	cacheable,
	ttlMs,
	staleIfErrorMs,
	maxBytes,
	now = Date.now,
}: AnonymousHtmlCacheOptions) {
	// Map 保持插入顺序：读到的副本重新插到末尾，开头就是最久没被读到的
	const entries = new Map<string, Entry>();
	const inflight = new Map<string, Promise<CoalesceOutcome>>();
	let totalBytes = 0;
	const ttlSeconds = Math.max(1, Math.floor(ttlMs / 1000));

	function resolveKey(request: Request): { key: string; isDefaultVariant: boolean } | null {
		if (request.method !== "GET" || request.headers.has("authorization")) return null;
		const url = new URL(request.url);
		// 查询串可能改变渲染结果，任意取值还会撑大副本数量
		if (url.search || !cacheable(url.pathname)) return null;
		const variant = anonymousRenderVariant(request.headers.get("cookie") ?? "");
		if (variant === null) return null;
		return {
			key: `${url.pathname}\n${variant}`,
			isDefaultVariant: variant === "",
		};
	}

	function drop(key: string) {
		const entry = entries.get(key);
		if (!entry) return;
		totalBytes -= entry.sizeBytes;
		entries.delete(key);
	}

	function store(key: string, entry: Entry): boolean {
		drop(key);
		if (entry.sizeBytes > maxBytes) return false;
		entries.set(key, entry);
		totalBytes += entry.sizeBytes;
		for (const oldest of entries.keys()) {
			// 除字节数外也限制副本数，避免大量空/极短页面占着键与 header。
			if (totalBytes <= maxBytes && entries.size <= 128) break;
			drop(oldest);
		}
		return true;
	}

	function replay(
		entry: Entry,
		state: "hit" | "stale" | "miss",
		request: Request,
		isDefaultVariant: boolean,
	): Response {
		const headers = new Headers(entry.headers);
		const elapsedMs = Math.max(0, now() - entry.storedAt);
		if (state !== "miss") {
			headers.set("age", String(Math.floor(elapsedMs / 1000)));
		}
		headers.set(HTML_CACHE_HEADER, state);
		headers.set("cache-control", "private, no-store");
		if (state !== "stale" && isDefaultVariant) {
			const remainingSec = Math.max(1, Math.ceil((ttlMs - elapsedMs) / 1000));
			headers.set("x-accel-expires", String(remainingSec));
		} else {
			headers.set("x-accel-expires", "0");
		}
		appendVary(headers, "Accept-Encoding");

		const acceptEncoding = request.headers.get("accept-encoding");
		let payload: Uint8Array<ArrayBuffer> = entry.body;
		if (entry.br && acceptsEncoding(acceptEncoding, "br")) {
			headers.set("content-encoding", "br");
			payload = entry.br;
		} else if (entry.gzip && acceptsEncoding(acceptEncoding, "gzip")) {
			headers.set("content-encoding", "gzip");
			payload = entry.gzip;
		} else {
			headers.delete("content-encoding");
		}
		headers.set("content-length", String(payload.byteLength));
		return new Response(payload, { status: 200, headers });
	}

	return async function serve(
		request: Request,
		render: () => Response | Promise<Response>,
	): Promise<Response> {
		const resolved = resolveKey(request);
		if (resolved === null) {
			if (!cacheable(new URL(request.url).pathname)) return render();
			return withPrivateNoStore(await render());
		}
		const { key, isDefaultVariant } = resolved;

		const cached = entries.get(key);
		const age = cached ? now() - cached.storedAt : Number.POSITIVE_INFINITY;
		if (cached && age < ttlMs) {
			entries.delete(key);
			entries.set(key, cached);
			return replay(cached, "hit", request, isDefaultVariant);
		}
		const fallback = cached && age < ttlMs + staleIfErrorMs ? cached : undefined;

		const pending = inflight.get(key);
		if (pending) {
			const outcome = await pending;
			if (outcome.kind === "stored") {
				if (entries.has(key)) {
					entries.delete(key);
					entries.set(key, outcome.entry);
				}
				return replay(outcome.entry, "hit", request, isDefaultVariant);
			}
			if (outcome.kind === "failed" && fallback) {
				return replay(fallback, "stale", request, isDefaultVariant);
			}
			return withPrivateNoStore(await render());
		}

		let resolveInflight!: (outcome: CoalesceOutcome) => void;
		const inflightPromise = new Promise<CoalesceOutcome>((resolve) => {
			resolveInflight = resolve;
		});
		let settled = false;
		const finish = (outcome: CoalesceOutcome) => {
			if (settled) return;
			settled = true;
			if (inflight.get(key) === inflightPromise) {
				inflight.delete(key);
			}
			resolveInflight(outcome);
		};
		inflight.set(key, inflightPromise);

		let response: Response;
		try {
			response = await render();
		} catch (error) {
			finish({ kind: "failed" });
			if (fallback) return replay(fallback, "stale", request, isDefaultVariant);
			throw error;
		}
		if (response.status >= 500 && fallback) {
			void response.body?.cancel().catch(() => {});
			finish({ kind: "failed" });
			return replay(fallback, "stale", request, isDefaultVariant);
		}

		const cacheControl = response.headers.get("cache-control") ?? "";
		const isHtml = (response.headers.get("content-type") ?? "").startsWith("text/html");
		const shareable =
			response.status === 200 &&
			response.body !== null &&
			!response.headers.has("set-cookie") &&
			!/(?:^|,)\s*(private|no-store|no-cache)(?:\s|=|,|$)/i.test(cacheControl) &&
			!response.headers.has("vary") &&
			isHtml;
		if (!shareable || !response.body) {
			// 页面已变为不可共享结果（404、跳转、写 cookie 或禁止缓存），立即失效旧副本并放行等待者独立渲染
			drop(key);
			finish({ kind: "bypass" });
			return withPrivateNoStore(response);
		}

		const outgoing = new Headers(response.headers);
		outgoing.set("cache-control", "private, no-store");
		outgoing.set(HTML_CACHE_HEADER, "miss");
		outgoing.set("x-accel-expires", isDefaultVariant ? String(ttlSeconds) : "0");
		appendVary(outgoing, "Accept-Encoding");
		const storedAt = now();
		const headers = [...response.headers];
		if (fallback) {
			// 有旧版时必须先读完新流：一旦向客户端发送首字节，断流后就不能再换回旧页；
			// 读流失败前保留 entries 中的旧副本，便于同批等待者一并走 stale 兜底。
			let body: Uint8Array<ArrayBuffer>;
			try {
				body = new Uint8Array(await response.arrayBuffer());
			} catch {
				finish({ kind: "failed" });
				return replay(fallback, "stale", request, isDefaultVariant);
			}
			const entry = buildEntry(body, headers, storedAt);
			const stored = store(key, entry);
			finish(stored ? { kind: "stored", entry } : { kind: "bypass" });
			return replay(entry, "miss", request, isDefaultVariant);
		}

		// 冷缓存首次回源边发边存：流完整走完才落库并唤醒等待者，断流或客户端取消都不留下残缺页且释放 inflight
		const reader = response.body.getReader();
		let chunks: Uint8Array[] | null = [];
		let size = 0;
		const stream = new ReadableStream<Uint8Array>({
			async pull(controller) {
				try {
					const { done, value } = await reader.read();
					if (done) {
						if (chunks) {
							const body = new Uint8Array(size);
							let offset = 0;
							for (const chunk of chunks) {
								body.set(chunk, offset);
								offset += chunk.byteLength;
							}
							const entry = buildEntry(body, headers, storedAt);
							const stored = store(key, entry);
							finish(stored ? { kind: "stored", entry } : { kind: "bypass" });
						} else {
							drop(key);
							finish({ kind: "bypass" });
						}
						controller.close();
						return;
					}
					if (chunks) {
						size += value.byteLength;
						if (size > maxBytes) chunks = null;
						else chunks.push(value);
					}
					controller.enqueue(value);
				} catch (error) {
					finish({ kind: "failed" });
					controller.error(error);
				}
			},
			cancel(reason) {
				finish({ kind: "failed" });
				return reader.cancel(reason);
			},
		});
		return new Response(stream, {
			status: response.status,
			statusText: response.statusText,
			headers: outgoing,
		});
	};
}
