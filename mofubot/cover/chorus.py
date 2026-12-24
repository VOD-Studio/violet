"""从整首歌里挑出最像副歌的一段，并且在两句之间下刀。

副歌的词和旋律都会原样再来一遍，主歌只有旋律重复，前奏和间奏没有人声。
因此在分离出来的人声里找重复，比在整首歌里找可靠。
"""

import numpy as np
from scipy import fft
from scipy.ndimage import uniform_filter1d

from .audio import RATE

FPS = 10
STEP = RATE // FPS
SIZE = 8192
# 两处连续这么多秒都对得上才算重复，相距太近的不算
SPAN, APART = 10.0, 15.0
# 人声停顿超过这么多秒才算两句之间
PAUSE = 0.3
SHORTEST = 15.0
# 开头留出换气的时间，结尾留出尾音
BEFORE, AFTER = 0.5, 1.2


def pick(song, vocals, seconds):
    """返回一段不超过 seconds 秒的起止时间，两端尽量在人声停顿处。"""
    length = len(song) / RATE
    if length <= seconds * 1.15:
        return 0.0, length
    voice = vocals.mean(1)
    lines = phrases(voice)
    if not lines:
        return 0.0, seconds
    repeat = _repeats(song.mean(1), voice)
    level = _level(voice)
    active = np.zeros(len(repeat))
    for start, end in lines:
        active[int(start * FPS) : int(np.ceil(end * FPS))] = 1
    typical = np.median(level[active[: len(level)] > 0])
    # 别处重复过、唱得比平时用力的地方分高。和这首歌里一般的演唱相比，高出的得分，低于它的和没有人声的扣分
    score = active * (repeat + 0.25 * np.clip((level - typical) / 10, -1, 1))
    usual = np.median(uniform_filter1d(score, 5 * FPS)[active > 0])
    sums = np.concatenate([[0], np.cumsum(score - usual)])
    # 整首都唱不够 SHORTEST 秒，或停顿太少时，才接受更短的
    for shortest in (SHORTEST, 0.0):
        best, choice = -np.inf, None
        for i, (start, _) in enumerate(lines):
            begin = max(start - BEFORE, lines[i - 1][1] if i else 0.0)
            for j in range(i, len(lines)):
                end = min(lines[j][1] + AFTER, lines[j + 1][0] if j + 1 < len(lines) else length)
                if end - begin > seconds:
                    break
                value = sums[min(int(end * FPS), len(score))] - sums[int(begin * FPS)]
                # 差不多好时取先唱的
                if end - begin >= shortest and value > best + 0.3:
                    best, choice = value, (begin, end)
        if choice:
            return choice
    # 从头唱到尾没有停顿
    width = int(seconds * FPS)
    begin = int(np.argmax(sums[width:] - sums[:-width])) / FPS
    return begin, begin + seconds


def phrases(voice, quiet=30.0):
    """单声道人声里每一句的起止时间。比响亮处低 quiet 分贝以上视为停顿。"""
    hop = RATE // 50
    frames = voice[: len(voice) // hop * hop].reshape(-1, hop).astype(np.float64)
    power = uniform_filter1d((frames**2).mean(1), 5)
    if not len(power) or power.max() < 1e-6:
        return []
    loud = power > max(np.percentile(power, 95) * 10 ** (-quiet / 10), 1e-7)
    edges = np.flatnonzero(np.diff(np.concatenate([[0], loud.astype(int), [0]])))
    lines = []
    for start, end in zip(edges[::2] / 50, edges[1::2] / 50):
        if lines and start - lines[-1][1] < PAUSE:
            lines[-1][1] = end
        else:
            lines.append([start, end])
    # 短促的杂音不算一句
    return [(start, end) for start, end in lines if end - start >= 0.2]


def _level(voice):
    frames = voice[: len(voice) // STEP * STEP].reshape(-1, STEP).astype(np.float64)
    return 10 * np.log10(uniform_filter1d((frames**2).mean(1), 2 * FPS) + 1e-9)


def _repeats(song, voice):
    """每一帧前后的内容在别处重复的程度，0 表示和随便两处一样，1 表示完全相同。"""
    whole, sung = _spectrum(song), _spectrum(voice)
    features = np.concatenate([_unit(_chroma(whole)), _unit(_chroma(sung)), _unit(_timbre(sung))])
    same = features.T @ features / 3
    frames, span = same.shape[0], int(SPAN * FPS)
    tops = np.zeros((2, frames))
    levels = []
    for lag in range(int(APART * FPS), frames - span):
        line = uniform_filter1d(np.diagonal(same, lag), span, mode="constant")
        levels.append(np.median(line))
        for part in (tops[:, : frames - lag], tops[:, lag:]):
            part[1] = np.maximum(part[1], np.minimum(part[0], line))
            part[0] = np.maximum(part[0], line)
    if not levels:
        return np.zeros(frames)
    base = np.median(levels)
    return np.clip((tops[0] * 0.6 + tops[1] * 0.4 - base) / max(1 - base, 1e-6), 0, 1)


def _spectrum(mono):
    padded = np.pad(mono, (SIZE // 2, SIZE))
    count = len(mono) // STEP
    frames = np.lib.stride_tricks.sliding_window_view(padded, SIZE)[: count * STEP : STEP]
    return np.abs(fft.rfft(frames * np.hanning(SIZE), axis=1, workers=-1)).T.astype(np.float32)


def _chroma(spectrum):
    freqs = np.arange(1, SIZE // 2 + 1) * RATE / SIZE
    notes = 12 * np.log2(freqs / 440)
    used = (freqs > 80) & (freqs < 2000)
    fold = np.exp(-0.5 * (((notes[None] - np.arange(12)[:, None] + 6) % 12 - 6) / 0.6) ** 2) * used
    return np.log1p(100 * (fold @ spectrum[1:]) / (spectrum.max() + 1e-9))


def _timbre(spectrum):
    freqs = np.arange(SIZE // 2 + 1) * RATE / SIZE
    edges = np.geomspace(150, 9000, 22)
    bands = np.stack([((freqs >= low) & (freqs < high)).astype(np.float32) for low, high in zip(edges, edges[1:])])
    return np.log(bands @ spectrum**2 + 1e-4 * (spectrum**2).max())


def _unit(rows):
    rows = uniform_filter1d(rows, 3, axis=1)
    rows = rows - rows.mean(1, keepdims=True)
    return rows / (np.linalg.norm(rows, axis=0, keepdims=True) + 1e-3 * np.linalg.norm(rows) / np.sqrt(rows.shape[1]) + 1e-9)
