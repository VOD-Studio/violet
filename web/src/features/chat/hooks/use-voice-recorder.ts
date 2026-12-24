import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { recordingToWav } from "../lib/voice-wav";

/** 到时自动发送，与 MofuBot 能听的长度相当。 */
export const MAX_VOICE_SECONDS = 60;
/** 短于这个时长多半是误触，不发送。 */
export const MIN_VOICE_MS = 800;
/** 音量的取样间隔。 */
export const VOICE_LEVEL_MS = 80;

export interface UseVoiceRecorderReturn {
	status: "idle" | "starting" | "recording" | "paused" | "encoding";
	/** 已录的秒数，不含暂停。 */
	seconds: number;
	/** 每 `VOICE_LEVEL_MS` 一个音量，0 到 1；逐帧绘制用，变化时不触发渲染。 */
	levels: RefObject<number[]>;
	/** 暂停后可以试听的录音，准备好之前为空。 */
	previewURL: string | null;
	start: () => void;
	pause: () => void;
	resume: () => void;
	/** 结束录音并交出文件，太短时丢弃并提示。 */
	finish: () => void;
	/** 丢弃录音。 */
	cancel: () => void;
}

interface Take {
	stream: MediaStream;
	recorder: MediaRecorder;
	/** 每次暂停都收成一段，各浏览器都能单独解码。 */
	segments: Blob[];
	/** 之前各段的毫秒数。 */
	recorded: number;
	startedAt: number;
	/** 暂停时已经转好的文件，接着录就作废。 */
	file: Promise<File> | null;
	readLevel: () => number;
	closeMeter: () => void;
}

/** 读取麦克风的实时音量；浏览器不支持时恒为 0，不影响录音。 */
function createMeter(stream: MediaStream): Pick<Take, "readLevel" | "closeMeter"> {
	if (typeof AudioContext === "undefined") return { readLevel: () => 0, closeMeter() {} };
	const context = new AudioContext();
	void context.resume();
	const analyser = context.createAnalyser();
	analyser.fftSize = 1024;
	context.createMediaStreamSource(stream).connect(analyser);
	const samples = new Float32Array(analyser.fftSize);
	return {
		readLevel() {
			analyser.getFloatTimeDomainData(samples);
			let sum = 0;
			for (const sample of samples) sum += sample * sample;
			return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length) * 4));
		},
		closeMeter: () => void context.close(),
	};
}

function record(take: Pick<Take, "stream" | "segments">): MediaRecorder {
	const recorder = new MediaRecorder(take.stream);
	recorder.ondataavailable = (event) => take.segments.push(event.data);
	recorder.start();
	return recorder;
}

/** 收好当前这一段，数据到齐后完成。 */
function closeSegment(take: Take): Promise<void> {
	take.recorded += Date.now() - take.startedAt;
	const { recorder } = take;
	if (recorder.state === "inactive") return Promise.resolve();
	return new Promise((resolve) => {
		recorder.onstop = () => resolve();
		recorder.stop();
	});
}

function release(take: Take) {
	if (take.recorder.state !== "inactive") take.recorder.stop();
	for (const track of take.stream.getTracks()) track.stop();
	take.closeMeter();
}

/**
 * 用麦克风录一段语音。`idle → starting → recording ⇄ paused → encoding → idle`。
 *
 * @param conversationID - 切换会话时丢弃录音，避免发到别的会话
 */
export function useVoiceRecorder(
	conversationID: string,
	onRecorded: (file: File) => void,
): UseVoiceRecorderReturn {
	const [status, setStatus] = useState<UseVoiceRecorderReturn["status"]>("idle");
	const [seconds, setSeconds] = useState(0);
	const [previewURL, setPreviewURL] = useState<string | null>(null);
	const levels = useRef<number[]>([]);
	const takeRef = useRef<Take | null>(null);
	// 每次开始或取消都会更换，用来识别已经作废的异步结果。
	const sessionRef = useRef(0);
	const onRecordedRef = useRef(onRecorded);
	onRecordedRef.current = onRecorded;

	useEffect(
		() => () => {
			if (previewURL) URL.revokeObjectURL(previewURL);
		},
		[previewURL],
	);

	const cancel = useCallback(() => {
		sessionRef.current++;
		if (takeRef.current) release(takeRef.current);
		takeRef.current = null;
		setPreviewURL(null);
		setStatus("idle");
	}, []);

	const finish = useCallback(async () => {
		const take = takeRef.current;
		if (!take) return;
		const running = take.recorder.state !== "inactive" && !take.file;
		if (take.recorded + (running ? Date.now() - take.startedAt : 0) < MIN_VOICE_MS) {
			cancel();
			toast("说话时间太短");
			return;
		}
		const session = sessionRef.current;
		// 从这里起只等结果，重复点发送不会再走一遍
		takeRef.current = null;
		setStatus("encoding");
		try {
			if (!take.file) await closeSegment(take);
			release(take);
			const file = await (take.file ?? recordingToWav(take.segments));
			if (sessionRef.current === session) onRecordedRef.current(file);
		} catch {
			if (sessionRef.current === session) toast.error("录音处理失败，请重试");
		}
		if (sessionRef.current === session) {
			setPreviewURL(null);
			setStatus("idle");
		}
	}, [cancel]);

	const start = useCallback(async () => {
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
			toast.error("当前浏览器或网页地址不支持录音");
			return;
		}
		const session = ++sessionRef.current;
		setSeconds(0);
		levels.current = [];
		setStatus("starting");
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (error) {
			if (sessionRef.current !== session) return;
			setStatus("idle");
			toast.error(
				error instanceof DOMException && error.name === "NotAllowedError"
					? "没有麦克风权限，请在浏览器里允许后重试"
					: "没有找到可用的麦克风",
			);
			return;
		}
		if (sessionRef.current !== session) {
			for (const track of stream.getTracks()) track.stop();
			return;
		}
		const segments: Blob[] = [];
		try {
			takeRef.current = {
				stream,
				segments,
				recorder: record({ stream, segments }),
				recorded: 0,
				startedAt: Date.now(),
				file: null,
				...createMeter(stream),
			};
			setStatus("recording");
		} catch {
			for (const track of stream.getTracks()) track.stop();
			setStatus("idle");
			toast.error("录音启动失败，请重试");
		}
	}, []);

	const pause = useCallback(async () => {
		const take = takeRef.current;
		if (!take || take.file) return;
		const session = sessionRef.current;
		setStatus("paused");
		const file = closeSegment(take).then(() => recordingToWav(take.segments));
		take.file = file;
		for (const track of take.stream.getTracks()) track.enabled = false;
		try {
			const url = URL.createObjectURL(await file);
			if (sessionRef.current === session && take.file === file) setPreviewURL(url);
			else URL.revokeObjectURL(url);
		} catch {
			// 发送时会用同一个结果，由那里提示
		}
	}, []);

	const resume = useCallback(async () => {
		const take = takeRef.current;
		if (!take?.file) return;
		const session = sessionRef.current;
		const { file } = take;
		// 上一段还没收好就接着录会丢掉它
		await file.catch(() => undefined);
		// 等待期间可能又点了一次，先到的已经接着录了
		if (sessionRef.current !== session || takeRef.current !== take || take.file !== file) {
			return;
		}
		take.file = null;
		for (const track of take.stream.getTracks()) track.enabled = true;
		take.recorder = record(take);
		take.startedAt = Date.now();
		setPreviewURL(null);
		setStatus("recording");
	}, []);

	useEffect(() => {
		if (status !== "recording") return;
		const timer = window.setInterval(() => {
			const take = takeRef.current;
			if (!take) return;
			levels.current.push(take.readLevel());
			const elapsed = Math.floor((take.recorded + Date.now() - take.startedAt) / 1000);
			setSeconds(elapsed);
			if (elapsed >= MAX_VOICE_SECONDS) void finish();
		}, VOICE_LEVEL_MS);
		return () => window.clearInterval(timer);
	}, [status, finish]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在切换会话和卸载时丢弃
	useEffect(() => cancel, [conversationID, cancel]);

	return { status, seconds, levels, previewURL, start, pause, resume, finish, cancel };
}
