import { useSharedElement } from "@shared/lib/view-transition";
import { cn } from "cn";
import type { ReactNode } from "react";
import { CoverPicture, type CoverPictureProps } from "./CoverPicture";
import styles from "./Waterside.module.css";

export interface SharedPictureProps extends CoverPictureProps {
	/** 封面属于哪个实体，与点击时登记的意图对得上就跟着页面转场飞过去。 */
	id: string;
	/** 同一张封面在来源页出现多次时区分是哪一张，目标页不传。 */
	instance?: string;
	/** 印在封面上的东西，跟着封面一起升起来。 */
	children?: ReactNode;
}

/** 水边封面里的图，放在带 `data-cover` 的元素里、作为它的第一个子元素。 */
export function SharedPicture({ id, instance, children, ...picture }: SharedPictureProps) {
	const shared = useSharedElement({ name: "cover", id, instance });
	return (
		<span
			className={cn(styles.picture, shared.className)}
			style={shared.style}
			data-shared={shared.style ? "" : undefined}
		>
			<CoverPicture {...picture} />
			{children}
		</span>
	);
}
