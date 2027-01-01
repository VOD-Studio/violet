import { useUpdateProfile } from "@features/auth/api/mutations";
import { useQueryClient } from "@tanstack/react-query";
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
	Field,
	Input,
	Switch,
	WaterButton,
} from "@violet/ui";
import { useId, useState } from "react";
import type { PublicProfile } from "../model/public-profile";

/** 公开字段独立保存；未填写的偏好不会从阅读历史补全。 */
export function PublicPreferencesDialog({ profile }: { profile: PublicProfile }) {
	const [open, setOpen] = useState(false);
	const [location, setLocation] = useState(profile.location);
	const [website, setWebsite] = useState(profile.website);
	const [topics, setTopics] = useState(profile.public_reading_preferences.join("，"));
	const [showComments, setShowComments] = useState(profile.show_comments !== false);
	const [showAnnotations, setShowAnnotations] = useState(profile.show_annotations !== false);
	const queryClient = useQueryClient();
	const [error, setError] = useState("");
	const update = useUpdateProfile();
	const dirty =
		location !== profile.location ||
		website !== profile.website ||
		topics !== profile.public_reading_preferences.join("，") ||
		showComments !== (profile.show_comments !== false) ||
		showAnnotations !== (profile.show_annotations !== false);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (next) {
					setLocation(profile.location);
					setWebsite(profile.website);
					setTopics(profile.public_reading_preferences.join("，"));
					setShowComments(profile.show_comments !== false);
					setShowAnnotations(profile.show_annotations !== false);
					setError("");
				}
				setOpen(next);
			}}
		>
			<DialogTrigger asChild>
				<WaterButton variant="soft" size="sm">
					编辑公开的资料
				</WaterButton>
			</DialogTrigger>
			<DialogContent dirty={dirty}>
				<DialogHeader>
					<DialogTitle>公开资料与常读</DialogTitle>
					<DialogDescription>
						保存后所有访客可见。常读仅展示你主动填写的主题，不会读取或公开阅读历史。评论与批注可以分别不在主页展示。
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-4"
					onSubmit={async (event) => {
						event.preventDefault();
						setError("");
						try {
							await update.mutateAsync({
								location,
								website,
								public_reading_preferences: topics
									.split(/[,，\n]/)
									.map((value) => value.trim())
									.filter(Boolean),
								show_comments: showComments,
								show_annotations: showAnnotations,
							});
							// 动态列表随开关变化，旧的分页缓存不再准确
							await queryClient.invalidateQueries({
								queryKey: ["public-profile-activity", profile.username],
							});
							setOpen(false);
						} catch (error) {
							setError(error instanceof Error ? error.message : "保存失败，请重试");
						}
					}}
				>
					<Field label="所在地" optional>
						<Input
							maxLength={100}
							value={location}
							onChange={(event) => setLocation(event.target.value)}
						/>
					</Field>
					<Field label="网站" optional>
						<Input
							type="url"
							maxLength={2048}
							placeholder="https://example.com"
							value={website}
							onChange={(event) => setWebsite(event.target.value)}
						/>
					</Field>
					<Field
						label="常读主题"
						optional
						hint="用逗号分隔，最多 8 项，每项最多 30 字。清空后不再公开任何主题。"
					>
						<Input value={topics} onChange={(event) => setTopics(event.target.value)} />
					</Field>
					<fieldset className="space-y-3">
						<legend className="mb-1 text-sm font-medium">在主页展示</legend>
						<VisibilitySwitch
							label="评论"
							hint="含文章评论和推文评论，关闭后动态与计数都不再显示"
							checked={showComments}
							onCheckedChange={setShowComments}
						/>
						<VisibilitySwitch
							label="批注"
							hint="关闭后动态与计数都不再显示，原文里的批注不受影响"
							checked={showAnnotations}
							onCheckedChange={setShowAnnotations}
						/>
					</fieldset>
					{error && (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					)}
					<DialogFooter>
						<Button type="submit" loading={update.isPending}>
							保存公开资料
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** 一行展示开关，说明文字与开关通过 aria 关联。 */
function VisibilitySwitch({
	label,
	hint,
	checked,
	onCheckedChange,
}: {
	label: string;
	hint: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	const labelId = useId();
	const hintId = useId();
	return (
		<div className="flex items-start justify-between gap-4">
			<div>
				<p id={labelId} className="text-sm">
					{label}
				</p>
				<p id={hintId} className="text-xs text-muted-foreground">
					{hint}
				</p>
			</div>
			<Switch
				aria-labelledby={labelId}
				aria-describedby={hintId}
				checked={checked}
				onCheckedChange={onCheckedChange}
			/>
		</div>
	);
}
