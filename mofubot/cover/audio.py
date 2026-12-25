"""音频的读写与响度包络。内部统一为 44.1 kHz、形状 (采样数, 2) 的 float32。"""

import io

import numpy as np
import soundfile as sf
import soxr
from scipy.signal import oaconvolve

RATE = 44100
# 一首歌最长 15 分钟，更长的多半是整张专辑或播客
LONGEST = 15 * 60


class Unusable(Exception):
    """音频不能用来翻唱，说明会直接给管理员看。"""


def decode(path, longest=LONGEST):
    """读取 MP3、WAV、FLAC 或 OGG，超过 longest 秒时拒绝。"""
    try:
        with sf.SoundFile(path) as file:
            if file.frames > longest * file.samplerate:
                raise Unusable(f"音频超过 {longest // 60} 分钟")
            samples, rate = file.read(dtype="float32", always_2d=True), file.samplerate
    except sf.LibsndfileError as error:
        raise Unusable("无法读取音频，支持 MP3、WAV、FLAC 和 OGG") from error
    samples = samples[:, :2] if samples.shape[1] > 1 else np.repeat(samples, 2, axis=1)
    if not len(samples) or not np.isfinite(samples).all():
        raise Unusable("音频是空的或已经损坏")
    return resample(samples, rate, RATE)


def encode(samples):
    """编码成约 160 kbps 的 MP3。"""
    out = io.BytesIO()
    sf.write(out, samples, RATE, format="MP3", subtype="MPEG_LAYER_III", bitrate_mode="CONSTANT", compression_level=0.5)
    return out.getvalue()


def resample(samples, rate, to):
    return samples if rate == to else soxr.resample(samples, rate, to).astype(np.float32)


def fit(samples, length):
    """截断或在末尾补零到指定长度。"""
    samples = samples[:length]
    return np.pad(samples, [(0, length - len(samples))] + [(0, 0)] * (samples.ndim - 1))


def smooth(values, width):
    """按标准差 width 个采样做高斯平滑，窗口再长也不会变慢。"""
    reach = int(4 * width + 0.5)
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / width) ** 2)
    padded = np.pad(values, reach, mode="reflect" if len(values) > reach else "edge")
    return oaconvolve(padded, kernel / kernel.sum(), mode="valid")


def loudness(samples, width):
    """单声道信号随时间变化的有效值，width 是平滑的秒数。"""
    return np.sqrt(np.maximum(smooth(samples.astype(np.float64) ** 2, width * RATE), 0) + 1e-9)
