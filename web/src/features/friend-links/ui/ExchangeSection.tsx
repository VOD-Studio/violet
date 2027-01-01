import type { SiteSettings } from "@features/settings/model/types";
import { useDebouncedValue } from "@shared/hooks/use-debounced-value";
import { LakeSheet } from "@shared/ui/lake-page";
import { WaterButton } from "@violet/ui";
import { useState } from "react";
import { isSiteUrl } from "../lib/site-host";
import { EMPTY_FORM, type FriendLinkForm } from "../model/application-form";
import { type Applicant, ApplyForm } from "./ApplyForm";
import { ExchangeIdentity } from "./ExchangeIdentity";
import { FriendCard } from "./FriendCard";
import styles from "./Friends.module.css";

export interface ExchangeSectionProps {
	settings?: SiteSettings;
	settingsFailed: boolean;
	applicant?: Applicant;
}

/** 交换友链：左边是这里的信息和你会有的样子，右边是申请表，边写边看。 */
export function ExchangeSection({ settings, settingsFailed, applicant }: ExchangeSectionProps) {
	const [form, setForm] = useState<FriendLinkForm>(EMPTY_FORM);
	const [sent, setSent] = useState(false);
	return (
		<LakeSheet
			id="apply"
			tabIndex={-1}
			aria-labelledby="exchange-title"
			className={styles.exchange}
		>
			<div className={styles.columns}>
				<div>
					<h2 id="exchange-title">交换友链</h2>
					<p className={styles.lead}>先把这里加到你的站上，再告诉我你的。</p>
					{settings ? (
						<ExchangeIdentity settings={settings} />
					) : (
						<p role="status" className={styles.feedback}>
							{settingsFailed
								? "这里的信息没加载出来，刷新一下试试。"
								: "正在加载这里的信息…"}
						</p>
					)}
					<h3>你会这样出现</h3>
					<div className={styles.preview}>
						<Preview form={form} />
					</div>
				</div>
				{sent ? (
					<div role="status" className={styles.sent}>
						<h2>申请送出去了</h2>
						<p className={styles.lead}>
							我看过以后，你的站就会出现在上面。
							{applicant && "结果会在通知里告诉你。"}
						</p>
						<WaterButton
							variant="soft"
							onClick={() => {
								setForm(EMPTY_FORM);
								setSent(false);
							}}
						>
							再申请一个
						</WaterButton>
					</div>
				) : (
					<ApplyForm
						form={form}
						onFormChange={setForm}
						applicant={applicant}
						onSent={() => setSent(true)}
					/>
				)}
			</div>
		</LakeSheet>
	);
}

/** 头像等停笔再去取，免得每写一个字都请求一次半截的地址。 */
function Preview({ form }: { form: FriendLinkForm }) {
	const avatar = useDebouncedValue(form.avatar_url.trim(), 600);
	const rss = form.rss_url.trim();
	return (
		<FriendCard
			preview
			link={{
				name: form.name.trim() || "你的站",
				url: form.url.trim() || "example.com",
				avatar_url: isSiteUrl(avatar) ? avatar : null,
				description: form.description.trim() || "一句话简介会写在这里。",
				site_status: "up",
				feed_status: "ok",
				latest_title: "你最近的一篇",
				latest_url: isSiteUrl(rss) ? rss : "",
				latest_published_at: null,
			}}
		/>
	);
}
