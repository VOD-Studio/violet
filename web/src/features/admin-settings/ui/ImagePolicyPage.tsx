import { updateImagePolicy } from "@entities/runtime-policy/api/client";
import { useImagePolicy } from "@entities/runtime-policy/api/queries";
import { useRuntimePolicyForm } from "@features/admin-settings/hooks/use-runtime-policy-form";
import { changedPolicyFields } from "@features/admin-settings/lib/runtime-policy-changes";
import { PolicyAdvanced, RuntimePolicyPage } from "@features/admin-settings/ui/RuntimePolicyPage";
import { PolicyField, PolicyNumber } from "@features/admin-settings/ui/runtime-policy-fields";
import { formatRelativeTime } from "@shared/lib/date";
import { Field, SettingsSection } from "@shared/ui/settings-form";
import { Alert, Badge, Segmented } from "@violet/ui";
import { useId } from "react";

type Cleanup = NonNullable<ReturnType<typeof useImagePolicy>["data"]>["cleanup"];

function cleanupLabel(cleanup: Cleanup | undefined): string {
	if (!cleanup) return "状态不可用";
	if (cleanup.running) return "清理中";
	if (cleanup.error) return "失败";
	return cleanup.last_finished_at ? "正常" : "尚未执行";
}

function cleanupTone(cleanup: Cleanup | undefined): "ok" | "warning" | "danger" | "neutral" {
	if (!cleanup) return "neutral";
	if (cleanup.error) return "danger";
	return cleanup.last_finished_at ? "ok" : "neutral";
}

function formatBytes(bytes: number): string {
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function ImagePolicyPage({ embedded }: { embedded?: boolean } = {}) {
	const form = useRuntimePolicyForm(useImagePolicy(), updateImagePolicy, changedPolicyFields);
	const draft = form.draft;
	const cleanup = form.query.data?.cleanup ?? form.baseline?.cleanup;
	const cleanupId = useId();
	return (
		<RuntimePolicyPage title="图片" form={form} embedded={embedded}>
			{draft && (
				<>
					<SettingsSection title="缩略图与格式">
						<PolicyNumber
							name="thumbnail_width"
							label="缩略图宽度（像素）"
							help="后续生成的 JPEG 缩略图目标宽度。"
							value={draft.thumbnail_width}
							onChange={(thumbnail_width) =>
								form.change({ ...draft, thumbnail_width })
							}
						/>
						<PolicyNumber
							name="thumbnail_quality"
							label="缩略图质量"
							help="JPEG 质量范围 1–100，数值越高通常文件越大。"
							max={100}
							value={draft.thumbnail_quality}
							onChange={(thumbnail_quality) =>
								form.change({ ...draft, thumbnail_quality })
							}
						/>
						<PolicyField
							name="webp_mode"
							label="转成 WebP"
							help="无损保留像素；有损按下面的质量参数压缩。动画和透明通道照素材保留规则处理。"
						>
							{(_id, state) => (
								<Segmented
									aria-label="WebP 模式"
									value={draft.webp_mode}
									disabled={state.disabled}
									onValueChange={(value) =>
										form.change({ ...draft, webp_mode: value })
									}
									segments={[
										{ value: "lossless", label: "无损" },
										{ value: "lossy", label: "有损" },
									]}
								/>
							)}
						</PolicyField>
						<PolicyNumber
							name="webp_quality"
							label="WebP 质量"
							help="有损模式的质量参数；无损模式用作编码努力程度参数。范围 1–100。"
							max={100}
							value={draft.webp_quality}
							onChange={(webp_quality) => form.change({ ...draft, webp_quality })}
						/>
						<PolicyNumber
							name="webp_method"
							label="WebP 编码强度"
							help="范围 0–6；强度越高通常耗时越长，不保证所有图片更小。"
							min={0}
							max={6}
							value={draft.webp_method}
							onChange={(webp_method) => form.change({ ...draft, webp_method })}
						/>
					</SettingsSection>
					<SettingsSection title="缓存">
						<Field label="缓存清理" htmlFor={cleanupId}>
							<output
								id={cleanupId}
								className="flex flex-wrap items-center gap-2.5 text-sm"
							>
								<Badge tone={cleanupTone(cleanup)}>{cleanupLabel(cleanup)}</Badge>
								{cleanup ? (
									<span className="text-muted-foreground">
										{cleanup.last_finished_at
											? `上次清理 ${formatRelativeTime(cleanup.last_finished_at)}`
											: "还没清理过"}{" "}
										· 移除 {cleanup.removed_entries} 条 · 释放{" "}
										{formatBytes(cleanup.removed_bytes)} · 剩余{" "}
										{formatBytes(cleanup.remaining_bytes)}
									</span>
								) : null}
							</output>
						</Field>
						{cleanup?.error ? (
							<Alert tone="danger" compact title={cleanup.error} />
						) : null}
					</SettingsSection>
					<PolicyAdvanced note="缓存与编码上限，一般不用改">
						<PolicyNumber
							name="memory_max_entries"
							label="内存缓存条目（个）"
							help="达到上限时淘汰可重建的内存缓存，不删除正式素材。"
							value={draft.memory_max_entries}
							onChange={(memory_max_entries) =>
								form.change({ ...draft, memory_max_entries })
							}
						/>
						<PolicyNumber
							name="memory_max_bytes"
							label="内存缓存容量（字节）"
							help="限制缓存内容的总字节数。"
							value={draft.memory_max_bytes}
							onChange={(memory_max_bytes) =>
								form.change({ ...draft, memory_max_bytes })
							}
						/>
						<PolicyNumber
							name="memory_ttl_seconds"
							label="内存缓存保留期（秒）"
							help="缓存超过保留期后失效，下次访问重新生成。"
							value={draft.memory_ttl_seconds}
							onChange={(memory_ttl_seconds) =>
								form.change({ ...draft, memory_ttl_seconds })
							}
						/>
						<PolicyNumber
							name="disk_max_bytes"
							label="磁盘缓存容量（字节）"
							help="清理先删除过期缓存，再按确定顺序收敛容量；仅作用于可重建缓存。"
							value={draft.disk_max_bytes}
							onChange={(disk_max_bytes) => form.change({ ...draft, disk_max_bytes })}
						/>
						<PolicyNumber
							name="disk_ttl_seconds"
							label="磁盘缓存保留期（秒）"
							help="超过保留期的缓存由专用维护任务清理。"
							value={draft.disk_ttl_seconds}
							onChange={(disk_ttl_seconds) =>
								form.change({ ...draft, disk_ttl_seconds })
							}
						/>
						<PolicyNumber
							name="cleanup_interval_seconds"
							label="清理间隔（秒）"
							help="专用缓存维护周期，不调用正式素材清理。"
							value={draft.cleanup_interval_seconds}
							onChange={(cleanup_interval_seconds) =>
								form.change({ ...draft, cleanup_interval_seconds })
							}
						/>
						<PolicyNumber
							name="max_source_dimension"
							label="源图单边上限（像素）"
							help="完整解码前校验源图宽高，不能用输出尺寸替代源图限制。"
							value={draft.max_source_dimension}
							onChange={(max_source_dimension) =>
								form.change({ ...draft, max_source_dimension })
							}
						/>
						<PolicyNumber
							name="max_source_pixels"
							label="源图总像素上限（像素）"
							help="完整解码前校验宽乘高，超限拒绝处理。"
							value={draft.max_source_pixels}
							onChange={(max_source_pixels) =>
								form.change({ ...draft, max_source_pixels })
							}
						/>
						<PolicyNumber
							name="max_concurrent"
							label="编码并发数（个）"
							help="每个实例允许同时处理的编码任务上限。"
							value={draft.max_concurrent}
							onChange={(max_concurrent) => form.change({ ...draft, max_concurrent })}
						/>
						<PolicyNumber
							name="encode_timeout_seconds"
							label="编码超时（秒）"
							help="超时终止编码，不将失败输出作为有效图片。"
							value={draft.encode_timeout_seconds}
							onChange={(encode_timeout_seconds) =>
								form.change({ ...draft, encode_timeout_seconds })
							}
						/>
						<PolicyNumber
							name="max_input_bytes"
							label="编码输入上限（字节）"
							help="进入图片处理管线的最大输入大小。"
							value={draft.max_input_bytes}
							onChange={(max_input_bytes) =>
								form.change({ ...draft, max_input_bytes })
							}
						/>
						<PolicyNumber
							name="max_output_bytes"
							label="编码输出上限（字节）"
							help="编码输出超过此值时明确失败。"
							value={draft.max_output_bytes}
							onChange={(max_output_bytes) =>
								form.change({ ...draft, max_output_bytes })
							}
						/>
					</PolicyAdvanced>
				</>
			)}
		</RuntimePolicyPage>
	);
}
