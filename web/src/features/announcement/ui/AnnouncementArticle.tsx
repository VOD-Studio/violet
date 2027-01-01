import type { Announcement } from "@features/settings/model/types";
import { useArticleImagePreview } from "@shared/hooks/use-article-image-preview";
import { copyText } from "@shared/lib/clipboard";
import { formatRecentDate, formatTime, SITE_TIME_ZONE } from "@shared/lib/date";
import { LAKE_PROSE } from "@shared/ui/lake-prose";
import ArticleContent from "@shared/ui/markdown-preview/ArticleContent";
import { iconProps, WaterButton } from "@violet/ui";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { readAnnouncementIds, writeAnnouncementIds } from "../lib/read-ids";
import styles from "./Announcement.module.css";

/** 一条公告现在的处境：还没到时间、正在生效、已经过去或被停用。 */
export type AnnouncementStatus = "scheduled" | "active" | "ended";

const STATUS: Record<AnnouncementStatus, string> = {
	active: "生效中",
	scheduled: "还没开始",
	ended: "已收起",
};

export interface AnnouncementArticleProps {
	announcement: Announcement;
	status: AnnouncementStatus;
}

/** 一条公告的整页：处境、正文、从什么时候到什么时候、影响哪里；看过以后顶上的浮条不再出现。 */
export function AnnouncementArticle({ announcement, status }: AnnouncementArticleProps) {
	const images = useArticleImagePreview();
	const { id, title, start_time, end_time, affects, content_html, content_md } = announcement;
	const html = content_html?.trim() ? content_html : undefined;
	const body = html ?? (content_md || announcement.content);
	const facts = [
		{ label: "从", value: moment(start_time) },
		{ label: "到", value: moment(end_time) },
		{ label: "影响", value: affects?.join("、") },
	].filter((fact) => fact.value);

	return (
		<article className={styles.card}>
			<p className={styles.status} data-status={status}>
				{STATUS[status]}
			</p>
			<h1>{title}</h1>
			<p className={styles.sent}>{moment(announcement.created_at)} 发的</p>
			{body && (
				<div
					data-article-content
					className={styles.body}
					onClick={images.bind.onClick}
					onKeyDown={images.bind.onKeyDown}
				>
					<ArticleContent
						content={body}
						contentType={html ? "html" : content_md ? "markdown" : "auto"}
						className={LAKE_PROSE}
					/>
				</div>
			)}
			{facts.length > 0 && (
				<dl>
					{facts.map((fact) => (
						<div key={fact.label}>
							<dt>{fact.label}</dt>
							<dd>{fact.value}</dd>
						</div>
					))}
				</dl>
			)}
			<div className={styles.actions}>
				<ReadButton id={id} />
				<WaterButton
					variant="soft"
					onClick={async () => {
						if (await copyText(String(id))) toast.success(`编号 ${id} 复制好了`);
						else toast.error("没复制成，再试一次");
					}}
				>
					复制编号
				</WaterButton>
			</div>
			{images.preview}
		</article>
	);
}

/** 看没看过只有浏览器知道，第一帧先按没看过画。 */
function ReadButton({ id }: { id: number }) {
	const [read, setRead] = useState(false);
	useEffect(() => setRead(readAnnouncementIds().has(id)), [id]);
	if (read)
		return (
			<p role="status" className={styles.read}>
				<Check {...iconProps(18)} aria-hidden="true" />
				看过了
			</p>
		);
	return (
		<WaterButton
			onClick={() => {
				writeAnnouncementIds(readAnnouncementIds().add(id));
				setRead(true);
			}}
		>
			知道了
		</WaterButton>
	);
}

function moment(value: string | undefined) {
	if (!value) return "";
	return `${formatRecentDate(value)} ${formatTime(value, "minute", "", SITE_TIME_ZONE)}`;
}
