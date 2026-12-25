const TOKEN = "mofubot:admin-token";

/** 后台凭据只在当前标签页内保存 */
export const token = {
	get: () => sessionStorage.getItem(TOKEN) ?? "",
	set: (value: string) => (value ? sessionStorage.setItem(TOKEN, value) : sessionStorage.removeItem(TOKEN)),
};

export class Unauthorized extends Error {}

async function fetchFile(path: string) {
	const response = await fetch(`../v1/admin/${path}`, { headers: { authorization: `Bearer ${token.get()}` } });
	if (!response.ok) throw new Error(`下载失败（${response.status}）`);
	return response;
}

/** 读取后台的文件，返回 data: 地址。页面的安全策略不允许播放 blob: 地址 */
export async function fileURL(path: string) {
	const blob = await (await fetchFile(path)).blob();
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

/** 下载后台的文件，name 省略时用服务端给出的文件名 */
export async function download(path: string, name?: string) {
	const response = await fetchFile(path);
	const link = document.createElement("a");
	link.href = URL.createObjectURL(await response.blob());
	link.download = name ?? /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "mofubot";
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
	const file = body instanceof Blob;
	const type = file ? "application/octet-stream" : "application/json";
	const response = await fetch(`../v1/admin/${path}`, {
		method,
		headers: { authorization: `Bearer ${token.get()}`, ...(body === undefined ? {} : { "content-type": type }) },
		body: file ? body : body === undefined ? undefined : JSON.stringify(body),
	});
	if (response.status === 204) return undefined as T;
	const data = await response.json().catch(() => null);
	if (response.ok) return data as T;
	const message = data?.error?.message ?? `请求失败（${response.status}）`;
	throw response.status === 401 ? new Unauthorized(message) : new Error(message);
}

/** 用网站后台给出的一次性登录码换取会话，并从地址栏清除登录码 */
export async function signIn() {
	const code = /^#login=([0-9a-f]+)$/.exec(location.hash)?.[1];
	if (!code) return;
	history.replaceState(null, "", location.pathname);
	token.set("");
	token.set((await api<{ token: string }>("POST", "session", { code })).token);
}

export interface Kind {
	id: string;
	label: string;
	default_base_url?: string;
	help?: string;
	/** 只提供语音合成 */
	speech_only?: boolean;
	/** 能创建和复刻音色 */
	makes_voices?: boolean;
}
/** 常见的模型服务，选好后只需填写密钥 */
export interface Vendor {
	id: string;
	label: string;
	kind: string;
	base_url: string;
	key_url?: string;
	/** 查看余额和用量的页面 */
	billing_url?: string;
	/** 添加之前应当知道的限制 */
	note?: string;
}
export interface Provider {
	id: string;
	kind: string;
	name: string;
	base_url: string;
	headers?: Record<string, string>;
	options?: Record<string, unknown>;
	enabled: boolean;
	has_key: boolean;
	keys?: ProviderKey[];
	/** 只用于新增来源，多个用空白隔开 */
	api_key?: string;
	/** 要增加的密钥，多个用空白隔开 */
	add_keys?: string;
	/** 要移除的密钥编号 */
	drop_keys?: string[];
	/** 已有密钥的新顺序，写密钥编号 */
	key_order?: string[];
	/** 除了密钥和名称之外一样的来源数量 */
	twins?: number;
}
export interface ProviderKey {
	id: string;
	/** 末尾几位，密钥太短时没有 */
	tail?: string;
	/** 暂时停用的原因 */
	trouble?: "limited" | "broke" | "refused";
}
/** 一个密钥的余额，没有查到时有 error */
export interface KeyBalance extends ProviderKey {
	balances: { amount: number; unit: string }[];
	error?: string;
}
export interface Tested {
	reply: string;
	/** shown 看得到内容，hidden 想过但服务商没有给出内容，none 没有思考。不是对话时没有 */
	thinking?: "shown" | "hidden" | "none";
}
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export interface Model {
	id: string;
	provider_id: string;
	name: string;
	model: string;
	max_tokens: number;
	vision: boolean;
	/** 空字符串由模型决定 */
	thinking: "" | ThinkingLevel;
	/** 能选的思考档位，由浅到深，不清楚时没有 */
	levels?: ThinkingLevel[];
	extra?: Record<string, unknown>;
	price_input: number;
	price_output: number;
	/** 命中缓存的输入价格 */
	price_cached: number;
	/** 价格来自公开价目表，每天更新 */
	price_listed: boolean;
	/** 从标识和公开价目表推断的用途 */
	use: Use;
	/** 服务商公布的下线日期，可能还没到 */
	retired?: string;
}
export interface Task {
	id: string;
	label: string;
	help: string;
	fallback?: string;
}
export interface ModelConfig {
	kinds: Kind[];
	vendors: Vendor[];
	tasks: Task[];
	providers: Provider[];
	models: Model[];
	routes: Record<string, string[]>;
	/** 每个来源最近 30 天的估算费用，单位是元 */
	spend: Record<string, number>;
	/** 每项任务最近 30 天的平均耗时，单位是毫秒 */
	speed: Record<string, number>;
	/** 各项任务里最近一次调用失败、之后还没有成功过的模型，键依次为任务 ID 和模型 ID */
	faults: Record<string, Record<string, { at: string; error: string }>>;
}
export interface ServiceStatus {
	version: string;
	/** 构建时的提交，本地构建时为空 */
	build: string;
	started_at: string;
	bytes: number;
	backup_at: string | null;
}
/** 来源提供的一个模型 */
/** voice 既能说又能听 */
export type Use = "chat" | "embedding" | "image" | "speech" | "song" | "cover" | "hearing" | "voice" | "other";
export interface CatalogModel {
	id: string;
	name?: string;
	use: Use;
	/** 价目表里的价格，查不到时为 0 */
	price_input: number;
	price_output: number;
	price_cached: number;
	/** 来源没有自己的标价，用的是其他服务的价格 */
	price_reference: boolean;
	vision: boolean;
	/** 服务商公布的下线日期，可能还没到 */
	retired?: string;
	/** 服务商拒绝使用它的说明 */
	refused?: string;
	/** 能选的思考档位，由浅到深，不清楚时没有 */
	levels?: ThinkingLevel[];
}
/** 自动选择模型的结果 */
export interface Detected {
	models: number;
	chosen: Record<string, string>;
	missing: string[];
}
export interface Site {
	id: string;
	name: string;
	enabled: boolean;
	online: boolean;
	documents: number;
	functions: number;
	hello: { name: string; url: string; origins: string[] | null };
}
/** 网站自己登记的名称优先，还没连接过时用后台填的 */
export const siteName = (site: Site) => site.hello.name || site.name;
export interface SiteFunction {
	name: string;
	title: string;
	description: string;
	group?: string;
	risk: "read" | "write" | "confirm";
	target?: string;
	public?: boolean;
	admin?: boolean;
}
export interface Settings {
	trace: boolean;
	persona_id: string;
	follow_persona: boolean;
	process: "off" | "steps" | "full";
	stream: boolean;
	timezone: string;
	widget: { enabled: boolean; color: string; position: string };
	limits: { guest_messages: number; user_messages: number; tokens: number; pictures: number; voices: number; songs: number };
	disabled_functions: string[];
	guests_allowed: boolean;
	retention_days: number;
	memory: boolean;
	chat: ChatSettings;
	journal: JournalSettings;
	/** 改写过的场景说明，空字符串使用内置的 */
	prompts: Record<string, string>;
}
export interface JournalSettings {
	diary: boolean;
	diary_time: string;
	diary_function: string;
	moments: number;
	moment_function: string;
}
export interface JournalEntry {
	slot: string;
	kind: "diary" | "moment";
	status: "running" | "done" | "skipped" | "failed" | "unknown";
	content: string;
	message: string;
	updated_at: string;
}
export interface Persona {
	id: string;
	name: string;
	aliases?: string[];
	avatar?: string;
	identity: string;
	style: string;
	/** 声音和语气的描述 */
	voice?: string;
	/** 没有选过音色时建议的音色，靠前的优先 */
	voice_hints?: { kind: string; voice: string; name?: string }[];
	/** 选好的音色，键为模型编号，只在这台服务上有意义 */
	voice_ids?: Record<string, string>;
	states?: string[];
	state_chance?: number;
	sticker_chance?: number;
	/** 没有设置过时用 VOICE_CHANCE */
	voice_chance?: number;
	/** 默认优先使用的表情包分组或在线套组地址 */
	sticker_groups?: string[];
	boundaries?: string;
	group?: string;
	private?: string;
	greeting: string;
	suggestions?: string[];
}
/** 语音模型可以使用的音色 */
export interface Voice {
	id: string;
	name?: string;
	note?: string;
	group?: string;
	/** 不知道时没有 */
	gender?: "female" | "male" | "neutral";
}
export interface PersonaLibrary {
	personas: Persona[];
	default: Persona;
	presets: Persona[];
	/** 每个网站现在由谁当值，键是网站编号 */
	on_duty: Record<string, { persona: string; mood: { text: string; at: string } }>;
}
/** 管理员补充的资料，列表里没有 body */
export interface AddedDocument {
	id: string;
	title: string;
	body?: string;
	url: string;
	updated_at: string;
}

export interface CallEntry {
	id: string;
	function: string;
	user_id: string;
	risk: string;
	arguments: string;
	status: string;
	message: string;
	created_at: string;
}
export interface ChatSettings {
	enabled: boolean;
	frequency: number;
	periods: { from: string; to: string; factor: number }[];
	blocked_words: string[];
	split: boolean;
	typing: boolean;
	typo_chance: number;
	learned: "off" | "approved" | "all";
	share_learned: boolean;
	learn_exclude: string[];
}
export interface Learned {
	id: string;
	room_id: string;
	room_name: string;
	kind: "expression" | "term";
	subject: string;
	content: string;
	status: "pending" | "approved" | "rejected";
	seen: number;
}
/** 试聊中的一次回复 */
export interface Rehearsal {
	texts: string[];
	sticker?: string;
	pictures?: string[];
	voice?: string;
	/** 语音说的内容 */
	voice_text?: string;
	/** 在聊天室里试聊时，它决定不接话 */
	silent?: boolean;
	why?: string;
}
/** 聊天室里最近的对话，以及它每次看过之后的决定 */
export interface Observation {
	messages: { id: string; name: string; self: boolean; automated: boolean; text: string; images: string; at: string }[];
	looks: { at: string; spoke: boolean; why: string }[];
	thinking: boolean;
	private: boolean;
}
/** 聊天室里记住的一件事，person 为空表示大家共同的事。 */
export interface RoomMemory {
	id: string;
	room_id: string;
	room_name: string;
	person: string;
	person_name: string;
	content: string;
	/** 内容里提到的人、事、物，提到同一样东西的记忆互相关联 */
	things: string[];
	importance: number;
	updated_at: string;
}
/** 一项记忆改动，id 为空是新增，content 为空是删除 */
export interface Revision extends RoomMemory {
	before: string;
}
export interface ChatRoom {
	id: string;
	name: string;
	direct: boolean;
	/** 网站以外的平台名称，在网站上时为空 */
	platform: string;
	listen: boolean;
	learn: boolean;
	remember: boolean;
	/** 相同的群互通，空表示不互通 */
	circle: string;
	/** 网站或 MofuBot 更新后把更新日志发到这个群 */
	announce: boolean;
	frequency: number | null;
	paused_until: string;
	active_at: string;
	/** 最近一句话，私聊里没有 */
	last: string;
}
export interface Sticker {
	id: string;
	description: string;
	emotions: string[];
	status: "pending" | "approved" | "rejected";
	source: string;
	note?: string;
	uses: number;
	/** 所在的分组，有一个启用就能用 */
	groups: string[];
}
/** 自己做的音色 */
export interface OwnVoice {
	id: string;
	name: string;
	note: string;
	gender: "" | "female" | "male" | "neutral";
	language: string;
	/** 在每个账号里的情况 */
	copies: { account: string; source: string; key: ProviderKey; ready: boolean; error?: string }[];
}
/** 账号里已有、还没有收进来的音色 */
export interface StrayVoice extends Voice {
	source: string;
	key: ProviderKey;
}
/** 等着做、正在做或没有做成的翻唱，做好后进歌单 */
export interface Cover {
	id: string;
	title: string;
	version: string;
	persona: string;
	state: "waiting" | "working" | "failed";
	/** 没有做成的原因 */
	error?: string;
	stage?: "queue" | "download" | "separate" | "convert" | "mix";
	/** 这个阶段的进度，0 到 1 */
	progress?: number;
}
export interface Covers {
	covers: Cover[];
	/** 还缺什么才能做翻唱，什么都不缺时为空 */
	trouble: string;
}
/** 歌单里的一首歌 */
export interface Song {
	id: string;
	title: string;
	/** 例如“原版”“抖音版”，可以为空 */
	version: string;
	/** 歌名的别的叫法 */
	names: string[];
	/** 用哪个人设的声音唱的，为空时谁都能唱 */
	persona: string;
	enabled: boolean;
	uses: number;
	size: number;
}
/** 一个在线套组和它的同步情况 */
export interface StickerKit {
	url: string;
	packs: { id: string; title: string }[];
	credit?: { title: string; url: string };
	total: number;
	done: number;
	syncing: boolean;
	error?: string;
}
/** 管理员上传的压缩包分组 */
export interface LocalStickerPack {
	id: string;
	title: string;
	count: number;
}
export interface StickerLibrary {
	stickers: Sticker[];
	/** off 是停用的分组 */
	settings: { collect: boolean; max_collected: number; kits: string[]; off: string[] };
	kits: StickerKit[];
	packs: LocalStickerPack[];
	can_analyze: boolean;
}
export interface PluginField {
	key: string;
	label: string;
	type: "text" | "secret" | "number" | "boolean" | "select";
	help?: string;
	required?: boolean;
	default?: string | number | boolean;
	options?: string[];
}
export interface PluginSettings extends Audience {
	enabled: boolean;
	config: Record<string, string | number | boolean>;
}
/** 市场里的一个插件 */
export interface Offer {
	/** 目录地址，自带的插件为 bundled */
	source: string;
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	homepage: string;
	/** 已安装的版本，没有安装时为空 */
	installed: string;
	/** 已安装的那份的来源，不知道时为空 */
	installed_from: string;
}
export interface Market {
	sources: { url: string; error: string }[];
	plugins: Offer[];
}
export interface Plugin {
	/** bundled、upload 或目录地址，不知道时为空 */
	source: string;
	manifest: {
		id: string;
		name: string;
		version: string;
		description?: string;
		author?: string;
		homepage?: string;
		config?: PluginField[];
	};
	settings: PluginSettings;
	state: "stopped" | "starting" | "running" | "failed";
	error?: string;
	secrets: string[];
	capabilities: {
		tools?: { name: string; title: string; description: string; read_only?: boolean; own_data?: boolean; admin?: boolean }[];
		commands?: { name: string; description: string; admin?: boolean }[];
		hooks?: string[];
		models?: { id: string; label: string }[];
	};
}
export interface UsageRow {
	day: string;
	site: string;
	task: string;
	model: string;
	calls: number;
	/** 不含中途取消的 */
	errors: number;
	stopped: number;
	input: number;
	output: number;
	cached: number;
	cost: number;
	avg_ms: number;
}
/** 一个模型在一天里因为同一个原因失败的调用 */
export interface UsageFailure {
	day: string;
	model: string;
	error: string;
	count: number;
	/** 之后又成功过 */
	recovered: boolean;
}
export const USAGE_DAYS = 30;
/** 按浏览器的时区划分日期 */
export const USAGE = `usage?days=${USAGE_DAYS}&offset=${-new Date().getTimezoneOffset()}`;
export interface Audience {
	access: string;
	sites: string[];
	/** 另行允许的用户 ID */
	people: string[] | null;
	/** 允许使用的聊天室，写作“网站 ID/聊天室 ID”，"*" 是全部，null 随 access 决定 */
	rooms: string[] | null;
}
/** MofuBot 能读写的一个文件夹 */
export interface FileFolder {
	name: string;
	path: string;
	write: boolean;
}
export interface FileSettings extends Audience {
	enabled: boolean;
	folders: FileFolder[];
}
export interface FileEntry {
	name: string;
	dir: boolean;
	size: number;
	modified: string;
}
export interface WebAccess extends Audience {
	read: boolean;
	search: string;
	base_url: string;
	api_key: string;
	/** 远程浏览器的调试地址 */
	browser: string;
}
export interface McpServer extends Audience {
	id: string;
	name: string;
	enabled: boolean;
	url: string;
	headers: Record<string, string>;
	command: string[];
	env: Record<string, string>;
}
/** 能独立完成任务的外部智能体 */
export interface ExternalAgent extends Audience {
	id: string;
	name: string;
	enabled: boolean;
	/** 它擅长什么，模型据此决定交给谁 */
	skill: string;
	url: string;
	headers: Record<string, string>;
	command: string[];
	env: Record<string, string>;
	dir: string;
}
/** 外部智能体的一次任务 */
export interface AgentRun {
	id: string;
	agent: string;
	owner: string;
	task: string;
	status: "running" | "done" | "failed" | "stopped";
	steps: { title: string; kind: string; status: string }[];
	result: string;
	started_at: string;
	ended_at: string | null;
}
export interface Connections {
	settings: { web: WebAccess; servers: McpServer[]; agents: ExternalAgent[] };
	status: { id: string; connected: boolean; error: string; tools: string[] }[];
	search_kinds: { id: string; label: string; help: string; default_base_url: string; needs_key: boolean }[];
}
export interface TraceStep {
	kind: "model" | "tool";
	name: string;
	status: string;
	input?: string;
	output?: string;
	ms: number;
	tokens: { input: number; output: number; cached?: number };
	cost?: number;
}
export interface Trace {
	id: string;
	created_at: string;
	owner: string;
	question: string;
	reply: string;
	error?: string;
	ms: number;
	tokens: number;
	cost: number;
	system?: string;
	prompt?: string;
	steps?: TraceStep[];
}

/** 一种可以接入的聊天平台 */
export interface PlatformKind {
	id: string;
	label: string;
	help: string;
	/** 接入前在平台上要做的事 */
	steps: string[];
	fields: { id: string; label: string; help: string; secret: boolean; optional: boolean }[];
	/** 用手机扫码接入，不需要填写 */
	scan: boolean;
	/** 由 MofuBot 生成密钥 */
	key: boolean;
	abilities: { pictures: boolean; voice: boolean; groups: boolean };
}
export interface PlatformAccount {
	id: string;
	kind: string;
	name: string;
	enabled: boolean;
	direct: "all" | "linked" | "none";
	groups: boolean;
	config: Record<string, string>;
}
export interface Platform extends PlatformAccount {
	status: { state: "off" | "connecting" | "online" | "error"; name: string; hint: string; error: string };
	/** 绑定了网站账号的人 */
	links: { person: string; name: string; owner: string; created_at: string }[];
}
export interface Platforms {
	kinds: PlatformKind[];
	platforms: Platform[];
}
/** 扫码接入的进展，code 表示要输入手机上显示的数字 */
export interface Scan {
	id: string;
	image?: string;
	state: "waiting" | "scanned" | "code" | "done" | "expired";
}
