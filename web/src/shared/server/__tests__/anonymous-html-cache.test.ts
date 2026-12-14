// @vitest-environment node
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { createAnonymousHtmlCache } from "../anonymous-html-cache";

const TTL = 60_000;
const STALE_IF_ERROR = 300_000;

function page(body: BodyInit, init: ResponseInit = {}) {
	return new Response(body, {
		...init,
		headers: { "content-type": "text/html; charset=utf-8", ...init.headers },
	});
}

function setup(maxBytes = 1024) {
	const clock = { now: 0 };
	// 每次渲染产出不同的内容，读到哪一份一目了然
	const render = vi.fn(async () => page(`渲染 ${render.mock.calls.length}`));
	const serve = createAnonymousHtmlCache({
		cacheable: (pathname) => pathname.startsWith("/blog/"),
		ttlMs: TTL,
		staleIfErrorMs: STALE_IF_ERROR,
		maxBytes,
		now: () => clock.now,
	});
	async function open(path: string, init: RequestInit = {}) {
		const response = await serve(new Request(`https://violet.test${path}`, init), render);
		return {
			body: await response.text(),
			status: response.status,
			cache: response.headers.get("x-ssr-cache"),
			age: response.headers.get("age"),
			cacheControl: response.headers.get("cache-control"),
		};
	}
	return { clock, render, open };
}

const withCookie = (cookie: string): RequestInit => ({ headers: { cookie } });

describe("匿名 HTML 缓存", () => {
	it("游客重复打开同一篇文章，第二次起直接用已渲染的页面", async () => {
		const { open, render } = setup();
		expect(await open("/blog/a")).toMatchObject({
			body: "渲染 1",
			cache: "miss",
			cacheControl: "private, no-store",
		});
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1", cache: "hit" });
		expect(await open("/blog/b")).toMatchObject({ body: "渲染 2", cache: "miss" });
		expect(render).toHaveBeenCalledTimes(2);
	});

	it("登录读者的页面每次单独渲染，不存也不读游客的副本", async () => {
		const { open } = setup();
		await open("/blog/a");
		const session = withCookie("appearance=dark; violet_session=abc");
		expect(await open("/blog/a", session)).toMatchObject({
			body: "渲染 2",
			cache: null,
			cacheControl: "private, no-store",
		});
		expect(await open("/blog/a", session)).toMatchObject({ body: "渲染 3", cache: null });
		// 登录读者渲染出的页面没有流进游客的副本
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1", cache: "hit" });
	});

	it("外观偏好不同的游客各有一份，偏好相同的共用", async () => {
		const { open } = setup();
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1" });
		expect(await open("/blog/a", withCookie("appearance=dark"))).toMatchObject({
			body: "渲染 2",
			cache: "miss",
		});
		expect(await open("/blog/a", withCookie("violet_csrf=t; appearance=dark"))).toMatchObject({
			body: "渲染 2",
			cache: "hit",
		});
	});

	it("名单外的路径、带查询串的地址与非 GET 请求不经过缓存", async () => {
		const { open, render } = setup();
		for (const [path, init] of [
			["/about", {}],
			["/blog/a?comment=7", {}],
			["/blog/a", { method: "POST" }],
		] as const) {
			expect(await open(path, init)).toMatchObject({ cache: null });
			expect(await open(path, init)).toMatchObject({ cache: null });
		}
		expect(render).toHaveBeenCalledTimes(6);
	});
});

describe("缓存副本的安全与新鲜度", () => {
	it("过期后重新渲染并让更新后的文章在新鲜期内可见", async () => {
		const { clock, open, render } = setup();
		await open("/blog/a");
		clock.now = TTL - 1;
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1", cache: "hit" });
		clock.now = TTL;
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 2", cache: "miss" });
		expect(render).toHaveBeenCalledTimes(2);
	});

	it("过期重渲染失败时返回旧版，超过故障容忍期则交付错误", async () => {
		const { clock, open, render } = setup();
		await open("/blog/a");
		clock.now = TTL;
		render.mockRejectedValueOnce(new Error("API down"));
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1", cache: "stale" });
		clock.now = TTL + STALE_IF_ERROR;
		render.mockImplementationOnce(async () => page("暂时不可用", { status: 503 }));
		expect(await open("/blog/a")).toMatchObject({
			body: "暂时不可用",
			status: 503,
			cache: null,
		});
	});

	it("带 Set-Cookie 的响应不留副本，随后无 cookie 的响应仍需重新渲染", async () => {
		const { open, render } = setup();
		render.mockImplementationOnce(async () =>
			page("迁移偏好", { headers: { "set-cookie": "appearance=dark; Path=/" } }),
		);
		expect(await open("/blog/a")).toMatchObject({
			body: "迁移偏好",
			cache: null,
			cacheControl: "private, no-store",
		});
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 2", cache: "miss" });
	});

	it("Authorization 请求、响应禁止共享时不读写副本", async () => {
		const { open, render, clock } = setup();
		await open("/blog/a");
		expect(
			await open("/blog/a", { headers: { authorization: "Bearer secret" } }),
		).toMatchObject({ body: "渲染 2", cache: null });
		render.mockImplementationOnce(async () =>
			page("不可共享", { headers: { "cache-control": "private, no-store" } }),
		);
		clock.now = TTL;
		expect(await open("/blog/a")).toMatchObject({ body: "不可共享", cache: null });
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 4", cache: "miss" });
	});

	it("数据仍在流动时不命中；流中断不存入残缺页面", async () => {
		const { open, render } = setup();
		render.mockImplementationOnce(async () => {
			const body = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode("前半截"));
					controller.error(new Error("断流"));
				},
			});
			return page(body);
		});
		await expect(open("/blog/a")).rejects.toThrow("断流");
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 2", cache: "miss" });
	});

	it("旧副本过期后即使新 HTML 传了一半才断流，也回退到完整旧页", async () => {
		const { clock, open, render } = setup();
		await open("/blog/a");
		clock.now = TTL;
		render.mockImplementationOnce(async () =>
			page(
				new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode("新版的前半截"));
						controller.error(new Error("stream aborted"));
					},
				}),
			),
		);
		expect(await open("/blog/a")).toMatchObject({ body: "渲染 1", cache: "stale" });
	});

	it("容量超限时淘汰最久没访问的副本；大于容量的页面不保存", async () => {
		const { open } = setup(12);
		await open("/blog/a");
		await open("/blog/b");
		expect(await open("/blog/a")).toMatchObject({ cache: "miss" });
		const large = setup(1);
		await large.open("/blog/a");
		expect(await large.open("/blog/a")).toMatchObject({ cache: "miss" });
	});
});

describe("并发回源合并（singleflight）", () => {
	function deferred<T>() {
		let resolve!: (value: T) => void;
		let reject!: (reason?: unknown) => void;
		const promise = new Promise<T>((res, rej) => {
			resolve = res;
			reject = rej;
		});
		return { promise, resolve, reject };
	}

	it("冷缓存同键并发请求只触发一次渲染，等待者复用完整副本", async () => {
		const gate = deferred<void>();
		const { open, render } = setup();
		render.mockImplementationOnce(async () => {
			await gate.promise;
			return page("冷启动首页");
		});

		const pending = [open("/blog/a"), open("/blog/a"), open("/blog/a")];
		gate.resolve();
		const [first, second, third] = await Promise.all(pending);

		expect(render).toHaveBeenCalledTimes(1);
		expect(first).toMatchObject({ body: "冷启动首页", cache: "miss" });
		expect(second).toMatchObject({ body: "冷启动首页", cache: "hit" });
		expect(third).toMatchObject({ body: "冷启动首页", cache: "hit" });
	});

	it("过期刷新期间同键并发请求合并为一次渲染，避免击穿", async () => {
		const { clock, open, render } = setup();
		await open("/blog/a");
		clock.now = TTL;

		const gate = deferred<void>();
		render.mockImplementationOnce(async () => {
			await gate.promise;
			return page("刷新后的新版");
		});

		const pending = [open("/blog/a"), open("/blog/a"), open("/blog/a")];
		gate.resolve();
		const [first, second, third] = await Promise.all(pending);

		expect(render).toHaveBeenCalledTimes(2);
		expect(first).toMatchObject({ body: "刷新后的新版", cache: "miss" });
		expect(second).toMatchObject({ body: "刷新后的新版", cache: "hit" });
		expect(third).toMatchObject({ body: "刷新后的新版", cache: "hit" });
	});

	it("偏好指纹不同的并发请求各自渲染，互不串用", async () => {
		const lightGate = deferred<void>();
		const darkGate = deferred<void>();
		const { open, render } = setup();
		render
			.mockImplementationOnce(async () => {
				await lightGate.promise;
				return page("浅色版");
			})
			.mockImplementationOnce(async () => {
				await darkGate.promise;
				return page("深色版");
			});

		const lightReq = open("/blog/a", withCookie("appearance=light"));
		const darkReq = open("/blog/a", withCookie("appearance=dark"));
		darkGate.resolve();
		lightGate.resolve();
		const [light, dark] = await Promise.all([lightReq, darkReq]);

		expect(render).toHaveBeenCalledTimes(2);
		expect(light).toMatchObject({ body: "浅色版", cache: "miss" });
		expect(dark).toMatchObject({ body: "深色版", cache: "miss" });
	});

	it("过期刷新失败时，同批并发请求全部回退到旧副本而不重复打后端", async () => {
		const { clock, open, render } = setup();
		await open("/blog/a");
		clock.now = TTL;

		const gate = deferred<void>();
		render.mockImplementationOnce(async () => {
			await gate.promise;
			throw new Error("upstream 502");
		});

		const pending = [open("/blog/a"), open("/blog/a"), open("/blog/a")];
		gate.resolve();
		const results = await Promise.all(pending);

		expect(render).toHaveBeenCalledTimes(2);
		for (const res of results) {
			expect(res).toMatchObject({ body: "渲染 1", cache: "stale" });
		}
	});

	it("领跑请求返回不可共享响应（如 Set-Cookie）时，等待者独立渲染不共享响应头", async () => {
		const gate = deferred<void>();
		const { open, render } = setup();
		render
			.mockImplementationOnce(async () => {
				await gate.promise;
				return page("写入 cookie", {
					headers: { "set-cookie": "appearance=dark; Path=/" },
				});
			})
			.mockImplementationOnce(async () => page("等待者独立渲染"));

		const pending = [open("/blog/a"), open("/blog/a")];
		gate.resolve();
		const [first, second] = await Promise.all(pending);

		expect(render).toHaveBeenCalledTimes(2);
		expect(first).toMatchObject({ body: "写入 cookie", cache: null });
		expect(second).toMatchObject({ body: "等待者独立渲染", cache: null });
	});

	it("领跑流中途中断后释放合并锁，等待者自动重试且不留残缺缓存", async () => {
		const gate = deferred<void>();
		const { open, render } = setup();
		render
			.mockImplementationOnce(async () => {
				await gate.promise;
				const body = new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode("残缺前半截"));
						controller.error(new Error("stream broken"));
					},
				});
				return page(body);
			})
			.mockImplementationOnce(async () => page("恢复后的完整页"));

		const firstReq = open("/blog/a");
		const secondReq = open("/blog/a");
		gate.resolve();

		await expect(firstReq).rejects.toThrow("stream broken");
		expect(await secondReq).toMatchObject({ body: "恢复后的完整页", cache: null });
		expect(render).toHaveBeenCalledTimes(2);
	});
});

describe("预压缩协商与前置微缓存头", () => {
	it("大于 1KB 的页面命中时按 Accept-Encoding 直出预压缩 br / gzip 字节流", async () => {
		const clock = { now: 0 };
		const html = `<!doctype html><html><body>${"<p>Violet 预压缩页面内容</p>".repeat(80)}</body></html>`;
		const render = vi.fn(async () => page(html));
		const serve = createAnonymousHtmlCache({
			cacheable: (pathname) => pathname.startsWith("/blog/"),
			ttlMs: TTL,
			staleIfErrorMs: STALE_IF_ERROR,
			maxBytes: 1024 * 1024,
			now: () => clock.now,
		});

		// 首次 miss 流式透传原文，不让前置缓存未压缩流，随后命中即输出预压缩 br/gzip 并附正值 X-Accel-Expires
		const first = await serve(new Request("https://violet.test/blog/long"), render);
		expect(await first.text()).toBe(html);
		expect(first.headers.get("x-ssr-cache")).toBe("miss");
		expect(first.headers.get("x-accel-expires")).toBe("0");

		// 优先返回 br
		const brRes = await serve(
			new Request("https://violet.test/blog/long", {
				headers: { "accept-encoding": "gzip, deflate, br" },
			}),
			render,
		);
		expect(brRes.headers.get("x-ssr-cache")).toBe("hit");
		expect(brRes.headers.get("content-encoding")).toBe("br");
		expect(brRes.headers.get("vary")).toContain("Accept-Encoding");
		const brBytes = Buffer.from(await brRes.arrayBuffer());
		expect(brBytes.byteLength).toBeLessThan(Buffer.byteLength(html));
		expect(brotliDecompressSync(brBytes).toString("utf-8")).toBe(html);

		// br 被禁用（q=0）时回退到预压缩 gzip
		const gzRes = await serve(
			new Request("https://violet.test/blog/long", {
				headers: { "accept-encoding": "br;q=0, gzip" },
			}),
			render,
		);
		expect(gzRes.headers.get("content-encoding")).toBe("gzip");
		const gzBytes = Buffer.from(await gzRes.arrayBuffer());
		expect(gunzipSync(gzBytes).toString("utf-8")).toBe(html);

		// 不声明压缩编码时返回原文
		const rawRes = await serve(new Request("https://violet.test/blog/long"), render);
		expect(rawRes.headers.get("content-encoding")).toBeNull();
		expect(await rawRes.text()).toBe(html);
		expect(render).toHaveBeenCalledTimes(1);
	});

	it("仅默认匿名游客输出正值 X-Accel-Expires，偏好变体、登录态与 stale 一律置 0", async () => {
		const clock = { now: 0 };
		const render = vi.fn(async () => page(`渲染 ${render.mock.calls.length}`));
		const serve = createAnonymousHtmlCache({
			cacheable: (pathname) => pathname === "/" || pathname.startsWith("/blog/"),
			ttlMs: 20_000,
			staleIfErrorMs: 120_000,
			maxBytes: 1024 * 1024,
			now: () => clock.now,
		});

		const anonMiss = await serve(new Request("https://violet.test/"), render);
		await anonMiss.text();
		expect(anonMiss.headers.get("x-accel-expires")).toBe("0");
		expect(anonMiss.headers.get("cache-control")).toBe("private, no-store");

		clock.now = 5_000;
		const anonHit = await serve(
			new Request("https://violet.test/", { headers: { cookie: "violet_csrf=abc" } }),
			render,
		);
		expect(anonHit.headers.get("x-ssr-cache")).toBe("hit");
		expect(anonHit.headers.get("x-accel-expires")).toBe("15");

		// 带外观偏好 cookie：不进入前置默认微缓存
		const darkRes = await serve(
			new Request("https://violet.test/", { headers: { cookie: "appearance=dark" } }),
			render,
		);
		await darkRes.text();
		expect(darkRes.headers.get("x-accel-expires")).toBe("0");

		// 登录态：必须置 0
		const authedRes = await serve(
			new Request("https://violet.test/", { headers: { cookie: "violet_session=secret" } }),
			render,
		);
		await authedRes.text();
		expect(authedRes.headers.get("x-accel-expires")).toBe("0");

		// 过期失败回退 stale：必须置 0
		clock.now = 20_000;
		render.mockRejectedValueOnce(new Error("boom"));
		const staleRes = await serve(new Request("https://violet.test/"), render);
		expect(staleRes.headers.get("x-ssr-cache")).toBe("stale");
		expect(staleRes.headers.get("x-accel-expires")).toBe("0");
	});
});
