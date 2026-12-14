import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { createServerEntry } from "@tanstack/react-start/server-entry";
import { createAnonymousHtmlCache } from "./shared/server/anonymous-html-cache";

// 最多存 32 MiB（含 br/gzip 预压缩副本）；覆盖首页、博客、关于、友链、更新日志及公开内容列表/详情页，
// 发布/编辑后最迟 20 秒重取，短时故障允许旧页兜底 2 分钟。
const PUBLIC_CACHEABLE_PATH =
	/^\/(?:(?:blog|about|friends|changelog|projects|notes|galleries|series)(?:\/[^/]+)?)?\/?$/;

const serve = createAnonymousHtmlCache({
	cacheable: (path) => PUBLIC_CACHEABLE_PATH.test(path),
	ttlMs: 20_000,
	staleIfErrorMs: 120_000,
	maxBytes: 32 * 1024 * 1024,
});
const render = createStartHandler(defaultStreamHandler);

export default createServerEntry({
	fetch: (...args) => serve(args[0], () => render(...args)),
});
