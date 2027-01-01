import { iconProps, WaterButton, type WaterButtonProps } from "@violet/ui";
import { Lock } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import styles from "./auth-page.module.css";

/** 表单最后那颗占满一行的按钮。 */
export function AuthSubmit(props: Omit<WaterButtonProps, "className" | "type">) {
	return <WaterButton type="submit" className={styles.submit} {...props} />;
}

/** 整张表的错误，写在按钮上面；没有时不占位置。 */
export function AuthFailure({ children }: { children: ReactNode }) {
	if (!children) return null;
	return (
		<p role="alert" className={styles.failure}>
			{children}
		</p>
	);
}

/** 表单下面的出口：忘记密码、去注册、再发一次。 */
export function AuthExits({ children }: { children: ReactNode }) {
	return <div className={styles.exits}>{children}</div>;
}

/** 表单上面关于邀请的一句话。 */
export function AuthNote(props: Omit<ComponentProps<"div">, "className">) {
	return <div className={styles.note} {...props} />;
}

export interface AuthClosedProps {
	/** 原因是刚核对出来的，要念出来。 */
	alert?: boolean;
	children: ReactNode;
	/** 唯一的出口，一个链接。 */
	exit: ReactNode;
}

/** 现在进不来时，代替整张表单。 */
export function AuthClosed({ alert = false, children, exit }: AuthClosedProps) {
	return (
		<div className={styles.closed}>
			<Lock {...iconProps(24)} aria-hidden="true" />
			<p role={alert ? "alert" : undefined}>{children}</p>
			<WaterButton asChild className={styles.submit}>
				{exit}
			</WaterButton>
		</div>
	);
}
