import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { ConfirmationRequired, MofuBot, SiteError } from "../src/index.ts";

/** 用真实的服务端二进制验证，避免两种语言的 SDK 各自理解协议 */
const binary = process.env.MOFUBOT_BIN ?? join(import.meta.dirname, "../../../bin/mofubot");
const siteKey = "test-site-key-0123456789-0123456789";
const adminToken = "test-admin-token-0123456789";
const dir = mkdtempSync(join(tmpdir(), "mofubot-"));
const stop = new AbortController();
let env: NodeJS.ProcessEnv;
let endpoint = "";
let server: ReturnType<typeof spawn>;
let running: Promise<void>;
let bot: MofuBot;

async function until(check: () => Promise<boolean>): Promise<void> {
	for (let i = 0; i < 200; i++) {
		if (await check().catch(() => false)) return;
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	throw new Error("等待超时");
}

async function admin(path: string, body?: unknown) {
	const response = await fetch(endpoint + path, {
		method: body ? "POST" : "GET",
		headers: { authorization: `Bearer ${adminToken}` },
		body: body ? JSON.stringify(body) : undefined,
	});
	return response.json();
}

before(async () => {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
	const { port } = probe.address() as { port: number };
	await new Promise((resolve) => probe.close(resolve));
	endpoint = `http://127.0.0.1:${port}`;
	env = {
		...process.env,
		MOFUBOT_ADDR: `127.0.0.1:${port}`,
		MOFUBOT_DATA_DIR: dir,
		MOFUBOT_ADMIN_TOKEN: adminToken,
		MOFUBOT_SITES: `library=${siteKey}`,
	};
	server = spawn(binary, ["serve"], { env, stdio: "inherit" });
	await until(async () => (await fetch(`${endpoint}/healthz`)).ok);

	const { privateKey } = generateKeyPairSync("ed25519");
	const book = {
		id: "book:1",
		type: "book",
		title: "海边的风",
		body: "一本关于灯塔的小说。",
		url: "https://library.example/1",
		updated_at: "2026-01-01T00:00:00Z",
		revision: "1",
	};
	bot = new MofuBot({
		endpoint,
		siteKey,
		identityKey: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
		site: { name: "小镇图书馆", url: "https://library.example", origins: ["https://library.example"] },
		source: { manifest: async () => [{ id: book.id, revision: book.revision }], documents: async () => [book] },
	});
	bot
		.handle(
			{ name: "opening_hours", title: "开放时间", description: "查询开放时间", risk: "read", public: true },
			() => "9:00-18:00",
		)
		.handle({ name: "my_loans", title: "我的借阅", description: "查询本人借阅", risk: "read" }, (_: unknown, { user }) => {
			if (user?.sub === "nobody") throw new SiteError("no_card", "没有借书证");
			return [`${user?.name} 借了《海边的风》`];
		})
		.handle({ name: "renew", title: "续借", description: "续借一本书", risk: "confirm" }, (_: unknown, { callId }) => {
			throw new ConfirmationRequired({ id: callId, title: "确认续借", expires_at: new Date(Date.now() + 60_000).toISOString() });
		});
	running = bot.run(stop.signal);
	await until(async () => (await admin("/v1/admin/sites")).sites[0].documents === 1);
});

after(async () => {
	stop.abort();
	await running;
	const closed = new Promise((resolve) => server.once("exit", resolve));
	server.kill();
	await closed;
	rmSync(dir, { recursive: true });
});

test("通过一致性检查", async () => {
	const { stdout } = await promisify(execFile)(binary, ["check", "library"], { env: { ...env, MOFUBOT_ENDPOINT: endpoint } });
	assert.match(stdout, /符合接入协议/);
});

test("撤销后的身份不能再读取对话", async () => {
	const token = bot.signIdentity({ sub: "1", name: "阿禾", jti: "phone" });
	const read = () =>
		fetch(`${endpoint}/v1/widget/${bot.siteId}/conversations`, { headers: { authorization: `Bearer ${token}` } });
	assert.equal((await read()).status, 200);
	await bot.revokeIdentities("phone");
	assert.equal((await read()).status, 401);
});

test("按调用者身份返回结果，并拒绝伪造身份", async () => {
	const call = (name: string, identity = "") =>
		admin(`/v1/admin/sites/${bot.siteId}/calls`, { function: name, arguments: {}, identity });
	const token = bot.signIdentity({ sub: "1", name: "阿禾" });
	assert.deepEqual((await call("my_loans", token)).content, ["阿禾 借了《海边的风》"]);
	assert.equal((await call("my_loans")).error.code, "login_required");
	assert.equal((await call("my_loans", bot.signIdentity({ sub: "nobody", name: "x" }))).error.code, "no_card");
	const [head, , signature] = token.split(".");
	const forged = Buffer.from(JSON.stringify({ sub: "2", aud: "mofubot", exp: 9e9, jti: "x" })).toString("base64url");
	assert.equal((await call("my_loans", `${head}.${forged}.${signature}`)).error.code, "invalid_identity");
	assert.equal((await call("renew", token)).status, "confirmation_required");
});

test("列出聊天室里能用的命令", async () => {
	const quiet = async (direct: boolean) =>
		(await bot.chatCommands({ room: { id: "r1", direct } })).find((command) => command.name === "quiet");
	assert.deepEqual((await quiet(false))?.aliases, ["安静"]);
	assert.equal((await quiet(false))?.requires_mention, true);
	assert.equal((await quiet(true))?.requires_mention, undefined);
	await assert.rejects(bot.chatCommands({ room: { id: "" } }), SiteError);
});

// 服务端只在真的有人点歌时才发出请求，因此这里直接扮演它。
test("有人点歌时提供原曲，没有时说明原因", async () => {
	const requests = [
		{ id: "song_1", title: "雨天" },
		{ id: "song_2", title: "雪天" },
	];
	const received: Record<string, unknown> = {};
	const stopSongs = new AbortController();
	const fake = createHttpServer(async (request, response) => {
		let body = "";
		for await (const chunk of request) body += chunk;
		received[request.url ?? ""] = JSON.parse(body);
		response.setHeader("content-type", "application/json");
		if (request.url === "/v1/site") response.end(JSON.stringify({ site_id: "s1" }));
		else if (request.url === "/v1/site/events")
			response.end(JSON.stringify({ events: requests.splice(0).map((song) => ({ type: "song", song })) }));
		else response.writeHead(204).end();
	});
	await new Promise<void>((resolve) => fake.listen(0, "127.0.0.1", resolve));
	const site = new MofuBot({
		endpoint: `http://127.0.0.1:${(fake.address() as { port: number }).port}`,
		siteKey,
		site: { name: "唱片店", url: "https://records.example", origins: [] },
		onSong: async ({ title }) => (title === "雨天" ? { title, audio: "data:audio/mpeg;base64,AAAA" } : null),
	});
	const done = site.run(stopSongs.signal);
	await until(async () => "/v1/site/songs/song_1/result" in received && "/v1/site/songs/song_2/result" in received);
	stopSongs.abort();
	await done;
	fake.closeAllConnections();
	await new Promise((resolve) => fake.close(resolve));
	assert.equal((received["/v1/site"] as { songs: boolean }).songs, true);
	assert.deepEqual(received["/v1/site/songs/song_1/result"], { title: "雨天", audio: "data:audio/mpeg;base64,AAAA" });
	assert.deepEqual(received["/v1/site/songs/song_2/result"], { error: { code: "not_found", message: "没有这首歌" } });
});
