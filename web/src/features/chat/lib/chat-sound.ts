const SOUND_MUTE_STORAGE_KEY = "violet:chat-sound-muted";
/** 连续消息爆发时的提示音最小间隔（毫秒），防止刷屏吵人。 */
const SOUND_THROTTLE_MS = 2000;

let sharedAudioContext: AudioContext | null = null;
let lastPlayedAt = 0;
const listeners = new Set<() => void>();

function notifyListeners() {
	for (const listener of listeners) {
		listener();
	}
}

/** 订阅静音状态变化（含跨标签页 storage 同步），供 hook 使用。 */
export function subscribeChatSoundMuted(listener: () => void): () => void {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === SOUND_MUTE_STORAGE_KEY) {
			listener();
		}
	};
	if (typeof window !== "undefined") {
		window.addEventListener("storage", onStorage);
	}
	return () => {
		listeners.delete(listener);
		if (typeof window !== "undefined") {
			window.removeEventListener("storage", onStorage);
		}
	};
}

/** 当前是否已关闭聊天新消息提示音（默认开启）。 */
export function isChatSoundMuted(): boolean {
	try {
		return (
			typeof window !== "undefined" &&
			window.localStorage.getItem(SOUND_MUTE_STORAGE_KEY) === "1"
		);
	} catch {
		return false;
	}
}

/** 持久化切换聊天新消息提示音开关。 */
export function setChatSoundMuted(muted: boolean): void {
	try {
		if (typeof window !== "undefined") {
			if (muted) {
				window.localStorage.setItem(SOUND_MUTE_STORAGE_KEY, "1");
			} else {
				window.localStorage.removeItem(SOUND_MUTE_STORAGE_KEY);
			}
		}
	} catch {
		// 隐私模式下 localStorage 不可写时静默忽略。
	}
	notifyListeners();
}

function getAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const Ctor =
		window.AudioContext ??
		(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!Ctor) return null;
	if (!sharedAudioContext) {
		try {
			sharedAudioContext = new Ctor();
		} catch {
			return null;
		}
	}
	return sharedAudioContext;
}

/** 在首次用户手势后解锁浏览器 AudioContext，确保后台来消息时可发声。 */
export function unlockChatSound(): void {
	const ctx = getAudioContext();
	if (ctx && ctx.state === "suspended") {
		void ctx.resume().catch(() => {});
	}
}

function scheduleNotificationTone(ctx: AudioContext, mentioned: boolean): boolean {
	try {
		const start = ctx.currentTime;
		const notes = mentioned ? [659.25, 880] : [587.33];
		notes.forEach((frequency, index) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = "sine";
			osc.frequency.setValueAtTime(frequency, start + index * 0.08);
			gain.gain.setValueAtTime(0.0001, start + index * 0.08);
			gain.gain.exponentialRampToValueAtTime(0.08, start + index * 0.08 + 0.015);
			gain.gain.exponentialRampToValueAtTime(0.0001, start + index * 0.08 + 0.14);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(start + index * 0.08);
			osc.stop(start + index * 0.08 + 0.15);
		});
		return true;
	} catch {
		return false;
	}
}

/**
 * 使用 Web Audio 合成极短轻柔的提示音（零外部音频依赖）。
 * 提及消息使用略明亮的双音提示；普通消息使用柔和单音；自动节流防连响。
 */
export function playChatNotificationSound(options?: { mentioned?: boolean }): boolean {
	if (isChatSoundMuted()) return false;
	const now = Date.now();
	if (now - lastPlayedAt < SOUND_THROTTLE_MS) return false;
	const ctx = getAudioContext();
	if (!ctx) return false;
	const mentioned = Boolean(options?.mentioned);

	if (ctx.state === "running") {
		lastPlayedAt = now;
		return scheduleNotificationTone(ctx, mentioned);
	}
	if (ctx.state === "suspended") {
		void ctx
			.resume()
			.then(() => {
				if (ctx.state !== "running" || isChatSoundMuted()) return;
				const resumedAt = Date.now();
				if (resumedAt - lastPlayedAt < SOUND_THROTTLE_MS) return;
				lastPlayedAt = resumedAt;
				scheduleNotificationTone(ctx, mentioned);
			})
			.catch(() => {});
	}
	return false;
}

/** 仅供单测重置节流时间戳与音频上下文。 */
export function resetChatSoundStateForTest(): void {
	lastPlayedAt = 0;
	sharedAudioContext = null;
}
