/** 短于这个时间的上传多半在本机缓冲里，测不准。 */
const MIN_MS = 800;

let measured: number | undefined;

/** 记下一次上传到现在为止的速度，时间太短的不算。 */
export function recordUploadSpeed(bytes: number, elapsedMs: number) {
	if (elapsedMs >= MIN_MS && bytes > 0) measured = (bytes / elapsedMs) * 1000;
}

/** 最近测到的上传速度，字节每秒；这次打开页面还没传过东西时没有。 */
export function uploadSpeed(): number | undefined {
	return measured;
}
