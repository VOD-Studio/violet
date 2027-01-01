import { useAppearanceFade } from "@shared/ui/appearance-transition";
import { LakeBackground, WaterStageProvider } from "@shared/ui/water-stage";
import { LakeFooter } from "@widgets/Footer/LakeFooter/LakeFooter";
import { LakeBar } from "@widgets/Header/LakeBar/LakeBar";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface LakeShellProps {
	/** 服务端已知的登录态，顶栏首帧据此显示。 */
	isAuthenticated: boolean;
	children: ReactNode;
}

/**
 * 湖面页面的外壳：垫底的湖、顶栏和沉在水里的页脚。
 * 由根布局统一挂载，站内跳转时湖和顶栏留在原地，只换中间的内容。
 */
export function LakeShell({ isAuthenticated, children }: LakeShellProps) {
	const footerRef = useRef<HTMLElement>(null);
	useAppearanceFade();
	// 菜单、浮层和提示都挂在 body 下，配色跟着页面走
	useIsomorphicLayoutEffect(() => {
		document.body.classList.add("site-lake");
		return () => document.body.classList.remove("site-lake");
	}, []);
	return (
		<WaterStageProvider>
			<LakeBackground coverRef={footerRef} />
			<LakeBar isAuthenticated={isAuthenticated} />
			{/* 岸和漂来的封面会伸出屏幕外，不让整页能左右滚 */}
			<div className="overflow-x-clip">{children}</div>
			<LakeFooter ref={footerRef} />
		</WaterStageProvider>
	);
}
