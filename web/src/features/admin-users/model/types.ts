/**
 * admin-users 模块类型定义
 *
 * 对接后端 /admin/users 系列接口
 */

import type { PageQuery } from "@shared/api/types";

/**
 * AdminUserDTO - 后台用户列表返回的用户对象
 *
 * 字段名与后端 useradmin service 的 DTO 对应
 */
export interface AdminUserDTO {
	/** 用户 ID（UUID 字符串） */
	id: string;
	/** 用户名 */
	username: string;
	/** 显示名（可空，空时回退 username） */
	display_name: string;
	/** 邮箱 */
	email: string;
	/** 角色：user / admin / superadmin */
	role: string;
	/** 是否为 root 用户 */
	is_root: boolean;
	/** 邮箱是否已验证 */
	email_verified: boolean;
	/** 账户是否启用 */
	is_active: boolean;
	/** 是否已注销（软删除） */
	is_deleted: boolean;
	/** 个人简介 */
	bio: string;
	/** 头像 URL */
	avatar_url: string;
	/** 创建时间（RFC3339） */
	created_at: string;
	/** 可用的登录方式：设置了密码、已绑定 GitHub / Google；后端按此顺序返回 */
	login_methods?: LoginMethod[];
}

export type LoginMethod = "password" | "github" | "google";

export const LOGIN_METHOD_LABELS: Record<LoginMethod, string> = {
	password: "密码",
	github: "GitHub",
	google: "Google",
};

/**
 * ListUsersRequest - 用户列表请求参数
 */
export interface ListUsersRequest extends PageQuery {
	/** 角色筛选（可选） */
	role?: string;
	/** 状态筛选（可选） */
	is_active?: boolean;
	/** 注销状态筛选：缺省仅活跃；deleted 仅已注销 */
	status?: "active" | "deleted";
	/** 关键词搜索（用户名/邮箱，可选） */
	keyword?: string;
}

/**
 * CreateUserRequest - 创建用户请求
 */
export interface CreateUserRequest {
	/** 用户名 */
	username: string;
	/** 邮箱 */
	email: string;
	/** 密码，至少 6 位 */
	password: string;
	/** 角色，缺省 user */
	role?: string;
	/** 是否启用，缺省 true */
	is_active?: boolean;
}

/**
 * UpdateUserRequest - 更新用户请求（部分更新）
 */
export interface UpdateUserRequest {
	/** 用户名 */
	username?: string;
	/** 显示名（可空，空时回退 username） */
	display_name?: string;
	/** 邮箱 */
	email?: string;
	/** 密码 */
	password?: string;
	/** 角色 */
	role?: string;
	/** 是否启用 */
	is_active?: boolean;
}

/**
 * UpdateUserRoleRequest - 修改用户角色请求
 */
export interface UpdateUserRoleRequest {
	/** 角色 */
	role: string;
}

/**
 * UpdateUserStatusRequest - 修改用户状态请求
 */
export interface UpdateUserStatusRequest {
	/** 是否启用 */
	is_active: boolean;
}

/**
 * BatchUpdateStatusRequest - 批量修改状态请求
 */
export interface BatchUpdateStatusRequest {
	/** 用户 ID 列表 */
	ids: string[];
	/** 是否启用 */
	is_active: boolean;
}

/**
 * BatchUpdateRoleRequest - 批量修改角色请求
 */
export interface BatchUpdateRoleRequest {
	/** 用户 ID 列表 */
	ids: string[];
	/** 角色 */
	role: string;
}

/**
 * BatchUpdateResponse - 批量操作响应
 */
export interface BatchUpdateResponse {
	/** 受影响的记录数 */
	affected: number;
}
