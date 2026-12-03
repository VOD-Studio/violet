/** 全站支持接入内容风控的 UGC 场景标识。 */
export type ModerationScene =
	| "comment"
	| "friendlink"
	| "chat"
	| "tweet"
	| "profile"
	| "custom_emoji";

/** 风控引擎输出的最终处置动作；多条规则同时命中时按严格度取高（block > spam > review > mask > allow）。 */
export type ModerationAction = "allow" | "mask" | "review" | "spam" | "block";

/** 词条类型：word 敏感词、whitelist 白名单词（覆盖子串防误杀）、regex Go RE2 正则。 */
export type ModerationTermKind = "word" | "whitelist" | "regex";

/** 词条或正则的业务分类标签，用于后台筛选与审核工作台展示命中归类。 */
export type ModerationTermCategory = "prohibited" | "ad" | "abuse" | "custom";

/** 词条严重度，决定命中后映射到场景策略的哪一档处置动作；whitelist 固定为 none。 */
export type ModerationTermSeverity = "block" | "review" | "mask" | "none";

/** 词条来源：builtin 表示系统精简种子（支持一键恢复），custom 表示后台手工或导入维护。 */
export type ModerationTermSource = "builtin" | "custom";

/** 黑名单匹配维度；link_domain 自动向下匹配子域名。 */
export type ModerationBlacklistKind = "ip_hash" | "email" | "email_domain" | "link_domain";

/** 单个 UGC 场景的当前风控策略及该场景允许的合法动作元信息。 */
export interface ScenePolicyView {
	scene: ModerationScene;
	label: string;
	description: string;
	/** 该场景支持的合法动作子集（即发即出场景如 chat/tweet 不含 review 与 spam）。 */
	allowed_actions: ModerationAction[];
	/** 是否支持按登录用户历史已过审数触发信任免审。 */
	supports_trust: boolean;
	enabled: boolean;
	/** 开启后，具备管理角色的提交者直接跳过风控判定。 */
	exempt_admin: boolean;
	/** 命中 severity=block 词条时的动作。 */
	prohibited_action: ModerationAction;
	/** 命中 severity=review 词条时的动作。 */
	sensitive_action: ModerationAction;
	/** 命中 severity=mask 词条时的动作。 */
	mild_action: ModerationAction;
	/** 命中外链超限或广告类正则时的动作。 */
	ad_action: ModerationAction;
	/** 命中黑名单（IP 哈希 / 邮箱 / 邮箱域名 / 外链域名）时的动作。 */
	blacklist_action: ModerationAction;
	/** 允许的最大外链数；-1 表示不限制，0 表示禁止任何外链。 */
	max_links: number;
	/** 登录用户历史已过审评论达到此阈值且未命中硬规则时跳过人工审核；0 表示关闭。 */
	trust_approved_threshold: number;
	/** 是否开启 LLM 语义复核（T3 接入后生效）。 */
	llm_enabled: boolean;
	/** LLM 超时或故障时的降级动作，避免外部模型异常阻塞主流程。 */
	llm_fallback_action: ModerationAction;
	updated_at: string;
}

/** 更新单个场景风控策略的提交载荷；各动作必须位于该场景的 allowed_actions 内。 */
export interface UpdateScenePolicyRequest {
	enabled: boolean;
	exempt_admin: boolean;
	prohibited_action: ModerationAction;
	sensitive_action: ModerationAction;
	mild_action: ModerationAction;
	ad_action: ModerationAction;
	blacklist_action: ModerationAction;
	max_links: number;
	trust_approved_threshold: number;
	llm_enabled: boolean;
	llm_fallback_action: ModerationAction;
}

/** 单条敏感词、白名单词或 RE2 正则规则。 */
export interface ModerationTerm {
	id: string;
	kind: ModerationTermKind;
	/** 词条文本或 Go RE2 正则表达式（同 kind 下不区分大小写唯一）。 */
	pattern: string;
	category: ModerationTermCategory;
	severity: ModerationTermSeverity;
	enabled: boolean;
	source: ModerationTermSource;
	/** 命中时向审核员展示的规则说明。 */
	note: string;
	created_at: string;
	updated_at: string;
}

/** 词库列表筛选参数；空串表示不过滤。 */
export interface TermFilterParams {
	kind?: ModerationTermKind | "";
	category?: ModerationTermCategory | "";
	source?: ModerationTermSource | "";
	q?: string;
}

/** 新增词条载荷；kind 为 whitelist 时后端自动归为 category=custom、severity=none。 */
export interface CreateTermRequest {
	kind: ModerationTermKind;
	pattern: string;
	category?: ModerationTermCategory;
	severity?: ModerationTermSeverity;
	enabled?: boolean;
	note?: string;
}

/** 局部更新词条载荷；仅传入需要变更的字段。 */
export interface UpdateTermRequest {
	pattern?: string;
	category?: ModerationTermCategory;
	severity?: ModerationTermSeverity;
	enabled?: boolean;
	note?: string;
}

/** 批量导入载荷：txt 按行解析（# 注释行跳过），csv 支持 kind,pattern,category,severity,note 列。 */
export interface ImportTermsRequest {
	format: "txt" | "csv";
	content: string;
	default_kind?: ModerationTermKind;
	default_category?: ModerationTermCategory;
	default_severity?: ModerationTermSeverity;
}

/** 批量导入或恢复内置种子的执行汇总。 */
export interface ImportTermsResult {
	created: number;
	updated: number;
	skipped: number;
	/** 解析或校验失败的行错误摘要（最多返回前 20 条）。 */
	errors?: string[];
}

/** 黑名单记录；value 经后端规范化为小写并去除外链协议与路径。 */
export interface BlacklistEntry {
	id: string;
	kind: ModerationBlacklistKind;
	value: string;
	reason: string;
	enabled: boolean;
	created_at: string;
	updated_at: string;
}

/** 黑名单列表筛选参数。 */
export interface BlacklistFilterParams {
	kind?: ModerationBlacklistKind | "";
	q?: string;
}

/** 新增黑名单载荷。 */
export interface CreateBlacklistRequest {
	kind: ModerationBlacklistKind;
	value: string;
	reason?: string;
	enabled?: boolean;
}

/** 局部更新黑名单载荷。 */
export interface UpdateBlacklistRequest {
	value?: string;
	reason?: string;
	enabled?: boolean;
}

/** 单条真实命中的风控规则摘要，供试测沙箱与后台评论审核工作台展示。 */
export interface ModerationRuleHit {
	/** 触发来源：local（本地规则快照）或 llm（语义复核）。 */
	source: string;
	/** 命中维度：word / regex / link_limit / blacklist。 */
	rule_type: string;
	category: string;
	/** 命中的文本字段名；IP/邮箱黑名单命中时省略。 */
	field?: string;
	/** 面向审核员的命中原因说明。 */
	label: string;
	action: ModerationAction;
}

/** 在线试测沙箱入参；不写入任何业务数据或日志。 */
export interface TestEvaluateRequest {
	scene: ModerationScene;
	/** 快捷测试正文；未传 fields 时自动映射到 fields.body。 */
	text?: string;
	fields?: Record<string, string>;
	links?: string[];
	email?: string;
	ip_hash?: string;
	exempt?: boolean;
	approved_count?: number;
}

/** 风控引擎单次评估的完整结果。 */
export interface ModerationDecision {
	action: ModerationAction;
	/** 仅当 action === "mask" 时返回按原文位置精准替换 *** 后的字段副本。 */
	sanitized?: Record<string, string>;
	hits: ModerationRuleHit[];
	reason?: string;
	/** 未命中硬规则且满足历史过审阈值时为 true。 */
	trusted?: boolean;
	/** 因管理员豁免直接放行时为 true。 */
	exempted?: boolean;
	/** 自动提取与显式传入的外链总数。 */
	link_count: number;
}

export const ACTION_LABELS: Record<ModerationAction, string> = {
	allow: "放行",
	mask: "打码放行",
	review: "转人工待审",
	spam: "自动标垃圾",
	block: "直接拦截",
};

export const ACTION_TONES: Record<
	ModerationAction,
	"neutral" | "ok" | "warning" | "danger" | "accent"
> = {
	allow: "ok",
	mask: "accent",
	review: "warning",
	spam: "danger",
	block: "danger",
};

export const TERM_KIND_LABELS: Record<ModerationTermKind, string> = {
	word: "敏感词",
	whitelist: "白名单词",
	regex: "正则规则",
};

export const TERM_CATEGORY_LABELS: Record<ModerationTermCategory, string> = {
	prohibited: "违禁",
	ad: "广告引流",
	abuse: "辱骂攻击",
	custom: "自定义",
};

export const TERM_SEVERITY_LABELS: Record<ModerationTermSeverity, string> = {
	block: "严禁",
	review: "高敏",
	mask: "轻度",
	none: "免检",
};

export const BLACKLIST_KIND_LABELS: Record<ModerationBlacklistKind, string> = {
	ip_hash: "IP 哈希",
	email: "邮箱",
	email_domain: "邮箱域名",
	link_domain: "外链域名",
};
