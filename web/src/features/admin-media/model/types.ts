import type { MediaFile } from "@entities/media/model/types";

/**
 * admin-media 模块类型定义
 *
 * 后台媒体管理的写操作请求体、权威引用详情与只读孤儿预览契约。
 * 通用领域读模型与目录查询见 entities/media。
 */

/**
 * UpdateMediaRequest - 更新素材元数据请求体
 *
 * 对接 PATCH /admin/media/{id}，所有字段可选。
 */
export interface UpdateMediaRequest {
	/** 替代文本/描述 */
	alt_text?: string;
	/** 自定义分类 */
	category?: string;
	/** 重命名，空则不变 */
	original_name?: string;
}

/** 素材引用保护语义（对齐后端 domain/upload/reference.go） */
export type MediaRefProtection = "active" | "draft" | "published" | "history";

/** 孤儿候选判定状态 */
export type OrphanCandidateState = "eligible" | "protected" | "undetermined";

/** 单条权威素材持有来源 */
export interface MediaReferenceItem {
	id: string;
	owner_type: string;
	owner_id: string;
	field: string;
	kind_label: string;
	protection: MediaRefProtection | string;
	is_protected: boolean;
	owner_title: string;
	owner_href?: string;
	created_at: string;
	updated_at: string;
}

/** 无法精确归一到本地素材表的路径提示 */
export interface UnresolvedMediaReference {
	id: string;
	owner_type: string;
	owner_id: string;
	field: string;
	kind_label: string;
	owner_title: string;
	owner_href?: string;
	raw_url: string;
	candidate_file_id?: string | null;
	reason: string;
	created_at: string;
}

/** 单素材完整持有来源与安全删除判定（GET /admin/media/{id}/references） */
export interface FileReferencesDetail {
	file: MediaFile;
	references: MediaReferenceItem[];
	unresolved: UnresolvedMediaReference[];
	can_delete: boolean;
	delete_block_reason?: string;
}

/** 单条核对失败来源说明 */
export interface FailedReferenceSource {
	source: string;
	error: string;
}

/** 全站引用核对批次（POST /admin/media/references/reconcile） */
export interface MediaReferenceAudit {
	id: string;
	status: "running" | "completed" | "partial" | "failed" | string;
	started_at: string;
	completed_at?: string | null;
	checked_sources: string[];
	failed_sources: FailedReferenceSource[];
	scanned_files: number;
	total_references: number;
	unresolved_count: number;
	error_message?: string;
}

/** 孤儿预览三类统计汇总 */
export interface OrphanPreviewSummary {
	eligible_count: number;
	eligible_bytes: number;
	protected_count: number;
	protected_bytes: number;
	undetermined_count: number;
	undetermined_bytes: number;
}

/** 单条孤儿预览候选条目 */
export interface OrphanCandidate {
	file: MediaFile;
	state: OrphanCandidateState;
	reason: string;
	age_days: number;
	remaining_days: number;
	reference_count: number;
	unresolved_hints?: UnresolvedMediaReference[];
}

/** 孤儿预览完整只读响应（GET /admin/media/orphans/preview） */
export interface OrphanPreviewResponse {
	audit: MediaReferenceAudit | null;
	protection_days: number;
	summary: OrphanPreviewSummary;
	items: OrphanCandidate[];
	page: number;
	limit: number;
	total: number;
	unresolved: UnresolvedMediaReference[];
}

/** 孤儿预览查询入参 */
export interface OrphanPreviewParams {
	protection_days?: number;
	state?: OrphanCandidateState | "";
	page?: number;
	limit?: number;
}

/** 批量删除中被引用拦截的单条素材说明 */
export interface DeleteBlockedMediaItem {
	file_id: string;
	original_name: string;
	reason: string;
	references: MediaReferenceItem[];
}

/** 批量删除响应（POST /admin/media/batch-delete） */
export interface BatchDeleteMediaResult {
	deleted: number;
	skipped: number;
	blocked: DeleteBlockedMediaItem[];
}
