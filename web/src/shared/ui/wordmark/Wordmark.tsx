import { WORDMARK_DOT, WORDMARK_PATH, WORDMARK_VIEW_BOX } from "./shape";

/** 手写的「violet」，字随文字颜色走，i 上的点是珊瑚色。装饰用，名称由外面的链接给。 */
export function Wordmark({ className }: { className?: string }) {
	return (
		<svg viewBox={WORDMARK_VIEW_BOX} aria-hidden="true" className={className}>
			<path fill="currentColor" d={WORDMARK_PATH} />
			<circle {...WORDMARK_DOT} r="6.7" fill="var(--lake-coral)" />
		</svg>
	);
}
