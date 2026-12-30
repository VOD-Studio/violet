/** 系统或宿主（`data-motion="reduce"`）要求减少动态时返回真。 */
export function reducedMotion(element: Element): boolean {
	return Boolean(
		element.closest('[data-motion="reduce"]') ||
			window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
	);
}
