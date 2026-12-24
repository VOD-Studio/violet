/** 带上这个属性的 audio 与 video 同一时间只放一个。 */
export const EXCLUSIVE_MEDIA = { "data-exclusive-media": true } as const;

/** 开始播放一段声音或视频时，暂停页面上其他带 `EXCLUSIVE_MEDIA` 的。 */
export function pauseOtherMedia(current: HTMLMediaElement) {
	for (const media of document.querySelectorAll<HTMLMediaElement>("[data-exclusive-media]")) {
		if (media !== current) media.pause();
	}
}
