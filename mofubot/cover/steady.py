"""消除换声后长音里的抖动。

扩散模型逐帧生成频谱，长音的各个频段会以每秒 3 到 12 次的速度忽强忽弱，听起来像颤音。
这里只把长音处各频段自己的起伏抹平。原唱只用来判断哪里是长音和跟随整体响度，它的音色不会带进来。
"""

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import butter, istft, sosfiltfilt, stft

from .audio import RATE, fit, loudness, smooth

SIZE, HOP = 1024, 256
FPS = RATE / HOP
# 每个频段最多调整的分贝数
LIMIT = 6.0
# 原唱的频谱每秒变化低于这么多分贝时视为长音
HELD = 90.0


def steady(sung, lead):
    """sung 是换声后的人声，lead 是对应的原唱，两者都是等长的单声道。"""
    if len(lead) < SIZE * 8:
        return follow(sung, lead)
    freqs, _, ours = stft(sung, RATE, nperseg=SIZE, noverlap=SIZE - HOP)
    _, _, theirs = stft(lead, RATE, nperseg=SIZE, noverlap=SIZE - HOP)
    edges = np.geomspace(120, 11500, 15)
    centers = np.sqrt(edges[:-1] * edges[1:])
    log = np.log(np.maximum(freqs, 40))
    bands = np.stack([
        np.interp(log, np.log([low / 1.25, center, high * 1.25]), [0, 1, 0])
        for low, center, high in zip(edges, centers, edges[1:])
    ])

    def level(spectrum):
        return 10 * np.log10(gaussian_filter1d(bands @ np.abs(spectrum) ** 2, 0.010 * FPS, axis=1) + 1e-9)

    mine, original = level(ours), level(theirs)
    wobble = sosfiltfilt(butter(2, 2.5, "high", fs=FPS, output="sos"), np.clip(mine, mine.max() - 60, None), axis=1)
    calm = gaussian_filter1d(np.clip(original, original.max() - 45, None), 0.015 * FPS, axis=1)
    change = gaussian_filter1d(np.abs(np.gradient(calm, axis=1)).mean(0) * FPS, 0.03 * FPS)
    held = gaussian_filter1d(np.clip((HELD - change) / (HELD * 0.4), 0, 1), 0.025 * FPS)
    loud = 20 * np.log10(gaussian_filter1d(np.sqrt((np.abs(theirs) ** 2).sum(0)), 0.02 * FPS) + 1e-9)
    gain = np.clip(-wobble, -LIMIT, LIMIT) * held * np.clip((loud - loud.max() + 35) / 10, 0, 1)
    curve = np.stack([np.interp(log, np.log(centers), column) for column in gain.T], axis=1)
    _, out = istft(ours * 10 ** (curve / 20), RATE, nperseg=SIZE, noverlap=SIZE - HOP)
    return follow(fit(out, len(lead)), lead)


def follow(sung, lead):
    """让 sung 的响度跟随 lead，lead 静音的地方也静音。"""
    gain = np.clip(loudness(lead, 0.015) / loudness(sung, 0.015), 0.35, 2.8)
    quiet = np.clip(smooth(np.sqrt(lead.astype(np.float64) ** 2 + 1e-12), 0.06 * RATE) / 0.003, 0, 1)
    return (sung * gain * quiet).astype(np.float32)
