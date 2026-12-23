import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { recordingToWav } from "../lib/voice-wav";

/** 到时自动发送，与 MofuBot 能听的长度相当。 */
export const MAX_VOICE_SECONDS = 60;

export interface UseVoiceRecorderReturn {
	status: "idle" | "starting" | "recording" | "encoding";
	/** 已录的秒数。 */
	seconds: number;
	start: () => void;
	/** 结束录音并交出文件。 */
	finish: () => void;
	/** 丢弃录音。 */
	cancel: () => void;
}

/**
 * 用麦克风录一段语音。`idle → starting → recording → encoding → idle`。
 *
 * @param conversationID - 切换会话时丢弃录音，避免发到别的会话
 */
export function useVoiceRecorder(
	conversationID: string,
	onRecorded: (file: File) => void,
): UseVoiceRecorderReturn {
	const [status, setStatus] = useState<UseVoiceRecorderReturn["status"]>("idle");
	const [seconds, setSeconds] = useState(0);
	const recorderRef = useRef<MediaRecorder | null>(null);
	// 每次开始或取消都会更换，用来识别已经作废的异步结果。
	const sessionRef = useRef(0);
	const onRecordedRef = useRef(onRecorded);
	onRecordedRef.current = onRecorded;

	const cancel = useCallback(() => {
		sessionRef.current++;
		const recorder = recorderRef.current;
		recorderRef.current = null;
		if (recorder && recorder.state !== "inactive") recorder.stop();
		setStatus("idle");
	}, []);

	const finish = useCallback(() => {
		const recorder = recorderRef.current;
		if (recorder?.state !== "recording") return;
		setStatus("encoding");
		recorder.stop();
	}, []);

	const start = useCallback(async () => {
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
			toast.error("当前浏览器或网页地址不支持录音");
			return;
		}
		const session = ++sessionRef.current;
		const active = () => sessionRef.current === session;
		setSeconds(0);
		setStatus("starting");
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (error) {
			if (!active()) return;
			setStatus("idle");
			toast.error(
				error instanceof DOMException && error.name === "NotAllowedError"
					? "没有麦克风权限，请在浏览器里允许后重试"
					: "没有找到可用的麦克风",
			);
			return;
		}
		const release = () => {
			for (const track of stream.getTracks()) track.stop();
		};
		if (!active()) {
			release();
			return;
		}
		const chunks: Blob[] = [];
		const recorder = new MediaRecorder(stream);
		recorder.ondataavailable = (event) => chunks.push(event.data);
		recorder.onstop = async () => {
			release();
			if (!active()) return;
			recorderRef.current = null;
			try {
				const file = await recordingToWav(new Blob(chunks, { type: recorder.mimeType }));
				if (active()) onRecordedRef.current(file);
			} catch {
				if (active()) toast.error("录音处理失败，请重试");
			}
			if (active()) setStatus("idle");
		};
		recorderRef.current = recorder;
		recorder.start();
		setStatus("recording");
	}, []);

	useEffect(() => {
		if (status !== "recording") return;
		const startedAt = Date.now();
		const timer = window.setInterval(() => {
			const elapsed = Math.floor((Date.now() - startedAt) / 1000);
			setSeconds(elapsed);
			if (elapsed >= MAX_VOICE_SECONDS) finish();
		}, 250);
		return () => window.clearInterval(timer);
	}, [status, finish]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在切换会话和卸载时丢弃
	useEffect(() => cancel, [conversationID, cancel]);

	return { status, seconds, start, finish, cancel };
}
