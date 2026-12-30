import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { recordingToWav } from "../lib/voice-wav";
import { useParkedVoice } from "./use-chat-draft";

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

interface Microphone {
	stream: MediaStream;
	recorder: MediaRecorder;
	readLevel: () => number;
	closeMeter: () => void;
}

interface Take {
	/** 从别的会话回来接着用的录音，麦克风要到继续录时才重新打开。 */
	microphone: Microphone | null;
	/** 每次暂停都收成一段，各浏览器都能单独解码。 */
	segments: Blob[];
	/** 之前各段的毫秒数。 */
	recorded: number;
	startedAt: number;
	/** 暂停时已经转好的文件，接着录就作废。 */
	file: Promise<File> | null;
}

/** 读取麦克风的实时音量；浏览器不支持时恒为 0，不影响录音。 */
function createMeter(stream: MediaStream): Pick<Microphone, "readLevel" | "closeMeter"> {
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

function record(stream: MediaStream, segments: Blob[]): MediaRecorder {
	const recorder = new MediaRecorder(stream);
	recorder.ondataavailable = (event) => segments.push(event.data);
	recorder.start();
	return recorder;
}

function stopTracks(stream: MediaStream) {
	for (const track of stream.getTracks()) track.stop();
}

/** 打开麦克风并开始录，开不了时关掉已经打开的部分并抛错。 */
function listen(stream: MediaStream, segments: Blob[]): Microphone {
	try {
		return { stream, recorder: record(stream, segments), ...createMeter(stream) };
	} catch (error) {
		stopTracks(stream);
		throw error;
	}
}

/** 收好当前这一段，数据到齐后完成。 */
function closeSegment(take: Take): Promise<void> {
	take.recorded += Date.now() - take.startedAt;
	const recorder = take.microphone?.recorder;
	if (!recorder || recorder.state === "inactive") return Promise.resolve();
	return new Promise((resolve) => {
		recorder.onstop = () => resolve();
		recorder.stop();
	});
}

function release({ microphone }: Take) {
	if (!microphone) return;
	if (microphone.recorder.state !== "inactive") microphone.recorder.stop();
	stopTracks(microphone.stream);
	microphone.closeMeter();
}

function explainMicrophoneError(error: unknown) {
	if (!(error instanceof DOMException)) return "录音启动失败，请重试";
	return error.name === "NotAllowedError"
		? "没有麦克风权限，请在浏览器里允许后重试"
		: "没有找到可用的麦克风";
}

/**
 * 用麦克风录一段语音。`idle → starting → recording ⇄ paused → encoding → idle`。
 *
 * @param conversationID - 切换会话时暂停录音并留在原来的会话，回来可以接着录或发送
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
	const parkedVoice = useParkedVoice(conversationID);
	// 每次开始或取消都会更换，用来识别已经作废的异步结果。
	const sessionRef = useRef(0);
	/** 正在处理、处理完就发出的录音；切换会话不影响它，只有取消才作废。 */
	const sendingRef = useRef({ cancelled: false });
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
		sendingRef.current.cancelled = true;
		if (takeRef.current) release(takeRef.current);
		takeRef.current = null;
		setPreviewURL(null);
		setStatus("idle");
	}, []);

	const finish = useCallback(async () => {
		const take = takeRef.current;
		if (!take) return;
		const running = !take.file;
		if (take.recorded + (running ? Date.now() - take.startedAt : 0) < MIN_VOICE_MS) {
			cancel();
			toast("说话时间太短");
			return;
		}
		const session = sessionRef.current;
		// 处理期间可能切走，仍要发到录音所在的会话
		const deliver = onRecordedRef.current;
		// 从这里起只等结果，重复点发送不会再走一遍
		takeRef.current = null;
		const sending = { cancelled: false };
		sendingRef.current = sending;
		setStatus("encoding");
		try {
			if (!take.file) await closeSegment(take);
			release(take);
			const file = await (take.file ?? recordingToWav(take.segments));
			if (!sending.cancelled) deliver(file);
		} catch {
			if (!sending.cancelled) toast.error("录音处理失败，请重试");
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
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			if (sessionRef.current !== session) {
				stopTracks(stream);
				return;
			}
			const segments: Blob[] = [];
			takeRef.current = {
				microphone: listen(stream, segments),
				segments,
				recorded: 0,
				startedAt: Date.now(),
				file: null,
			};
			setStatus("recording");
		} catch (error) {
			if (sessionRef.current !== session) return;
			setStatus("idle");
			toast.error(explainMicrophoneError(error));
		}
	}, []);

	/** 停在暂停状态，文件转好后给出试听地址。 */
	const showPaused = useCallback(async (take: Take, file: Promise<File>) => {
		const session = sessionRef.current;
		setStatus("paused");
		try {
			const url = URL.createObjectURL(await file);
			if (sessionRef.current === session && take.file === file) setPreviewURL(url);
			else URL.revokeObjectURL(url);
		} catch {
			// 发送时会用同一个结果，由那里提示
		}
	}, []);

	const pause = useCallback(() => {
		const take = takeRef.current;
		if (!take || take.file) return;
		take.file = closeSegment(take).then(() => recordingToWav(take.segments));
		for (const track of take.microphone?.stream.getTracks() ?? []) track.enabled = false;
		void showPaused(take, take.file);
	}, [showPaused]);

	const resume = useCallback(async () => {
		const take = takeRef.current;
		if (!take?.file) return;
		const session = sessionRef.current;
		const { file } = take;
		// 上一段还没收好就接着录会丢掉它
		await file.catch(() => undefined);
		// 等待期间可能又点了一次，先到的已经接着录了
		const outdated = () =>
			sessionRef.current !== session || takeRef.current !== take || take.file !== file;
		if (outdated()) return;
		try {
			if (take.microphone) {
				for (const track of take.microphone.stream.getTracks()) track.enabled = true;
				take.microphone.recorder = record(take.microphone.stream, take.segments);
			} else {
				setStatus("starting");
				const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
				if (outdated()) {
					stopTracks(stream);
					return;
				}
				take.microphone = listen(stream, take.segments);
			}
		} catch (error) {
			if (outdated()) return;
			setStatus("paused");
			toast.error(explainMicrophoneError(error));
			return;
		}
		take.file = null;
		take.startedAt = Date.now();
		setPreviewURL(null);
		setStatus("recording");
	}, []);

	useEffect(() => {
		if (status !== "recording") return;
		const timer = window.setInterval(() => {
			const take = takeRef.current;
			if (!take) return;
			levels.current.push(take.microphone?.readLevel() ?? 0);
			const elapsed = Math.floor((take.recorded + Date.now() - take.startedAt) / 1000);
			setSeconds(elapsed);
			if (elapsed >= MAX_VOICE_SECONDS) void finish();
		}, VOICE_LEVEL_MS);
		return () => window.clearInterval(timer);
	}, [status, finish]);

	// 赶在绘制前换成新会话的录音，不会闪一下上一个会话的
	useLayoutEffect(() => {
		const parked = parkedVoice.take();
		if (parked) {
			takeRef.current = { ...parked, microphone: null, startedAt: 0 };
			levels.current = parked.levels;
			setSeconds(Math.floor(parked.recorded / 1000));
			void showPaused(takeRef.current, parked.file);
		}
		return () => {
			const take = takeRef.current;
			if (take) {
				const file =
					take.file ?? closeSegment(take).then(() => recordingToWav(take.segments));
				// 失败时由发送或试听提示，这里只避免未处理的拒绝
				file.catch(() => undefined);
				release(take);
				if (take.recorded >= MIN_VOICE_MS) {
					parkedVoice.put({
						segments: take.segments,
						recorded: take.recorded,
						file,
						levels: levels.current,
					});
				}
			}
			sessionRef.current++;
			takeRef.current = null;
			levels.current = [];
			setPreviewURL(null);
			setStatus("idle");
		};
	}, [parkedVoice, showPaused]);

	return { status, seconds, levels, previewURL, start, pause, resume, finish, cancel };
}
