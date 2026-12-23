import "react";

declare module "react" {
	interface CSSProperties {
		/** 样式里用到的变量 */
		[name: `--${string}`]: string | number;
	}
}
