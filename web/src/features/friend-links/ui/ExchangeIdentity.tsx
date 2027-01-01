import type { SiteSettings } from "@features/settings/model/types";
import { copyText } from "@shared/lib/clipboard";
import { iconProps, WaterButton } from "@violet/ui";
import { Copy } from "lucide-react";
import { useState } from "react";
import styles from "./Friends.module.css";

/** 只复制服务端公开设置；没填的值不生成示例或猜测地址。 */
export function ExchangeIdentity({
	settings,
}: {
	settings: Pick<SiteSettings, "site_name" | "site_url" | "avatar_url" | "bio">;
}) {
	const [feedback, setFeedback] = useState("");
	let avatar = settings.avatar_url;
	try {
		avatar = avatar ? new URL(avatar, settings.site_url).href : "";
	} catch {
		avatar = "";
	}
	const fields = [
		["名称", settings.site_name],
		["地址", settings.site_url],
		["头像", avatar],
		["简介", settings.bio],
	];

	const copy = async (label: string, value: string, button: HTMLButtonElement) => {
		const copied = await copyText(value);
		setFeedback(copied ? `已复制${label}` : `复制${label}失败，请选中文字复制`);
		// 剪贴板不可用时的退路会借用一个临时输入框，焦点要还回来
		if (document.activeElement === document.body) button.focus();
	};

	return (
		<>
			<dl className={styles.identity}>
				{fields.map(([label, value]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd data-empty={!value || undefined}>{value || "还没有填"}</dd>
						{value && (
							<WaterButton
								variant="ghost"
								iconOnly
								aria-label={`复制${label}`}
								onClick={(event) => void copy(label, value, event.currentTarget)}
							>
								<Copy {...iconProps(20)} aria-hidden="true" />
							</WaterButton>
						)}
					</div>
				))}
			</dl>
			<p role="status" className={styles.feedback}>
				{feedback}
			</p>
		</>
	);
}
