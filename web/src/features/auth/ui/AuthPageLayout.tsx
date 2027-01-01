import { LakePage } from "@shared/ui/lake-page";
import type { ReactNode } from "react";
import styles from "./auth-page.module.css";

export interface AuthPageLayoutProps {
	title: string;
	description: ReactNode;
	children: ReactNode;
}

/** 账号入口共用的排法：左边说这是哪一步，右边一张卡放表单。 */
export function AuthPageLayout({ title, description, children }: AuthPageLayoutProps) {
	return (
		<LakePage aria-labelledby="auth-heading" className={styles.page}>
			<div className={styles.intro}>
				<h1 id="auth-heading">{title}</h1>
				<div>{description}</div>
			</div>
			<div className={styles.card}>{children}</div>
		</LakePage>
	);
}
