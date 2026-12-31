export interface VideoPlayerState {
	isPlaying: boolean;
	/** 秒。 */
	currentTime: number;
	/** 秒，元数据没到时为 0。 */
	duration: number;
	/** 当前位置所在那一段已缓冲到第几秒。 */
	bufferedEnd: number;
	/** 0–1。 */
	volume: number;
	isMuted: boolean;
	playbackRate: number;
	/** 该出画面了，数据还没到。 */
	isWaiting: boolean;
	isEnded: boolean;
	/** 放出过画面，封面可以撤下。 */
	hasStarted: boolean;
}

/** 放不出来的原因：没取到，或浏览器不支持这种编码。 */
export type VideoError = "network" | "unsupported";

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** 从小窗口放大时交给大窗口的现场，两边接着同一个画面放。 */
export interface VideoSnapshot {
	/** 小窗口所在的元素，放大和收起的动画以它为起点。 */
	origin: HTMLElement;
	time: number;
	/** 大窗口打开后要不要接着放；还没放过的视频视为要放。 */
	playing: boolean;
	/** 视频自身的宽高比，元数据没到时为空。 */
	ratio?: number;
	/** 当前画面，大窗口取到数据前先显示它。 */
	frame?: HTMLCanvasElement;
	/** 大窗口关闭时告诉小窗口放到哪了，关闭前在放就接着放。 */
	resume: (time: number, playing: boolean) => void;
}

/** 同一个视频的一档清晰度。 */
export interface VideoSource {
	id: string;
	label: string;
	/** 画面短边的像素。 */
	side: number;
	/** 放得顺需要的码率，比特每秒；本机文件为 0。 */
	bitrate: number;
	/** 还没传完时没有。 */
	url?: string;
	/** 菜单里名称下面的一行，例如大小。 */
	detail?: string;
}

export interface VideoPlayerProps {
	url: string;
	/** 能选的清晰度，从清楚到省流量，含 url 这一份；大窗口里至少两档时可以换。 */
	sources?: readonly VideoSource[];
	/** 用于读屏名称和下载文件名。 */
	name?: string;
	/** 没播放时盖在上面的封面，缺省时显示第一帧。 */
	poster?: string;
	/** compact 用于聊天里的小窗口，只留播放、进度和静音。 */
	size?: "full" | "compact";
	autoPlay?: boolean;
	/** 从第几秒开始。 */
	startAt?: number;
	/** 数据没到时先显示的画面，优先于封面。 */
	frame?: HTMLCanvasElement;
	/** 给出时右上角有放大按钮。 */
	onExpand?: (snapshot: VideoSnapshot) => void;
	/** 播放位置变化，秒。 */
	onTime?: (time: number) => void;
	/** 开始放过之后，播放与暂停的变化。 */
	onPlayingChange?: (playing: boolean) => void;
	/** 从视频自身读到的宽高与时长。 */
	onMetadata?: (metadata: { width: number; height: number; duration: number }) => void;
	/** 在画面上按下，供外层做拖动关闭。 */
	onSurfacePointerDown?: (event: React.PointerEvent) => void;
	/** 画面四周不填底色，由外层决定。 */
	bare?: boolean;
	className?: string;
	style?: React.CSSProperties;
}

export interface VideoPreviewProps extends Pick<VideoPlayerProps, "url" | "name" | "poster"> {
	/** 传入时在画面下方显示尺寸、时长与体积。 */
	metadata?: VideoMetadata;
	className?: string;
}

export interface VideoMetadata {
	width?: number;
	height?: number;
	/** 字节。 */
	size?: number;
	/** 秒，不传则从视频读取。 */
	duration?: number;
}
