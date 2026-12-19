/** 操作日志动作与资源的中文标签；列表筛选和系统页最近操作共用。 */

/** 操作类型选项（与后端受控枚举对齐） */
export const AUDIT_ACTION_OPTIONS = [
	{ value: "", label: "全部动作" },
	{ value: "create", label: "创建" },
	{ value: "update", label: "更新" },
	{ value: "delete", label: "删除" },
	{ value: "publish", label: "发布" },
	{ value: "unpublish", label: "取消发布" },
	{ value: "archive", label: "归档" },
	{ value: "change_password", label: "改密码" },
	{ value: "verify_email", label: "邮箱验证" },
	{ value: "change_username", label: "改用户名" },
	{ value: "update_role", label: "改角色" },
	{ value: "update_status", label: "改状态" },
	{ value: "batch_update", label: "批量更新" },
	{ value: "update_perms", label: "改权限" },
	{ value: "update_config", label: "改配置" },
	{ value: "approve", label: "审核通过" },
	{ value: "reject", label: "标记垃圾" },
	{ value: "login", label: "登录" },
	{ value: "logout", label: "登出" },
	{ value: "login_failed", label: "登录失败" },
	{ value: "fetch_feed", label: "拉取订阅" },
	{ value: "pause_feed", label: "暂停订阅" },
	{ value: "resume_feed", label: "恢复订阅" },
];

/** 资源类型选项（与后端订阅者映射对齐） */
export const AUDIT_RESOURCE_OPTIONS = [
	{ value: "", label: "全部资源" },
	{ value: "user", label: "用户" },
	{ value: "post", label: "文章" },
	{ value: "role", label: "角色" },
	{ value: "announcement", label: "公告" },
	{ value: "comment", label: "评论" },
	{ value: "settings", label: "站点设置" },
	{ value: "api_token", label: "访问令牌" },
	{ value: "auth", label: "认证" },
	{ value: "subscription", label: "订阅" },
	{ value: "friendlink", label: "友链" },
	{ value: "tweet", label: "推文" },
];

const toLabelMap = (options: readonly { value: string; label: string }[]) =>
	new Map(options.filter((o) => o.value !== "").map((o) => [o.value, o.label]));

const ACTION_LABELS = toLabelMap(AUDIT_ACTION_OPTIONS);
const RESOURCE_LABELS = toLabelMap(AUDIT_RESOURCE_OPTIONS);

/** auditActionLabel - 动作中文名；未登记的新动作原样显示，避免误译。 */
export const auditActionLabel = (action: string) => ACTION_LABELS.get(action) ?? action;

/** auditResourceLabel - 资源类型中文名；未登记的类型原样显示。 */
export const auditResourceLabel = (type: string) => RESOURCE_LABELS.get(type) ?? type;
