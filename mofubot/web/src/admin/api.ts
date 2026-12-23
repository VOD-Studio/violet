const TOKEN = "mofubot:admin-token";

/** 后台凭据只在当前标签页内保存 */
export const token = {
	get: () => sessionStorage.getItem(TOKEN) ?? "",
	set: (value: string) => (value ? sessionStorage.setItem(TOKEN, value) : sessionStorage.removeItem(TOKEN)),
};

export class Unauthorized extends Error {}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
	const response = await fetch(`../v1/admin/${path}`, {
		method,
		headers: { authorization: `Bearer ${token.get()}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (response.status === 204) return undefined as T;
	const data = await response.json().catch(() => null);
	if (response.ok) return data as T;
	const message = data?.error?.message ?? `请求失败（${response.status}）`;
	throw response.status === 401 ? new Unauthorized(message) : new Error(message);
}

export interface Kind {
	id: string;
	label: string;
	default_base_url?: string;
	help?: string;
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
	api_key?: string;
}
export interface Model {
	id: string;
	provider_id: string;
	name: string;
	model: string;
	max_tokens: number;
	vision: boolean;
	extra?: Record<string, unknown>;
	price_input: number;
	price_output: number;
}
export interface Task {
	id: string;
	label: string;
	help: string;
	fallback?: string;
}
export interface ModelConfig {
	kinds: Kind[];
	tasks: Task[];
	providers: Provider[];
	models: Model[];
	routes: Record<string, string[]>;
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
	persona_id: string;
	timezone: string;
	widget: { enabled: boolean; color: string; position: string };
	limits: { guest_messages: number; user_messages: number; tokens: number };
	disabled_functions: string[];
	guests_allowed: boolean;
	retention_days: number;
}
export interface Persona {
	id: string;
	name: string;
	aliases?: string[];
	avatar?: string;
	identity: string;
	style: string;
	states?: string[];
	state_chance?: number;
	boundaries?: string;
	greeting: string;
	suggestions?: string[];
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
export interface UsageRow {
	day: string;
	task: string;
	model: string;
	calls: number;
	errors: number;
	input: number;
	output: number;
	cached: number;
	cost: number;
	avg_ms: number;
}
