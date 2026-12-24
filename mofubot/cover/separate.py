"""用 MDX-Net 模型分离人声。

模型接收一段双声道频谱，给出同样大小的频谱。这里负责切段、加窗和拼接。
"""

import numpy as np
from scipy import fft
from scipy.signal import get_window

HOP, FRAMES = 1024, 256
CHUNK = HOP * (FRAMES - 1)


class Separator:
    """run 接收并返回形状 (1, 4, bins, FRAMES) 的频谱，四个通道依次是左右声道的实部与虚部。

    size 与 bins 是模型训练时的傅里叶长度和保留的频点数。rest 不为 0 时，模型给出的是要去掉的部分，
    结果为输入减去它的 rest 倍。
    """

    def __init__(self, run, size, bins, rest=0.0):
        self.run, self.size, self.bins, self.rest = run, size, bins, rest
        self.window = get_window("hann", size).astype(np.float32)

    def __call__(self, samples, report=lambda done: None):
        edge = self.size // 2
        # 首尾各垫一段，让真正的内容避开窗口的两端
        padded = np.pad(samples, ((edge, CHUNK), (0, 0)))
        weight = np.hanning(CHUNK + 2)[1:-1, None].astype(np.float32)
        total, share = np.zeros_like(padded), np.zeros((len(padded), 1), np.float32)
        starts = range(0, edge + len(samples), CHUNK * 3 // 4)
        for done, start in enumerate(starts):
            piece = padded[start : start + CHUNK]
            length = len(piece)
            piece = np.pad(piece, ((0, CHUNK - length), (0, 0)))
            total[start : start + length] += (self._chunk(piece) * weight)[:length]
            share[start : start + length] += weight[:length]
            report((done + 1) / len(starts))
        found = (total / np.maximum(share, 1e-6))[edge : edge + len(samples)]
        return samples - self.rest * found if self.rest else found

    def _chunk(self, piece):
        edge = self.size // 2
        wide = np.pad(piece.T, ((0, 0), (edge, edge)), mode="reflect")
        frames = np.lib.stride_tricks.sliding_window_view(wide, self.size, axis=1)[:, ::HOP] * self.window
        spectrum = fft.rfft(frames, axis=-1, workers=-1)[..., : self.bins]
        spectrum[..., :3] = 0
        planes = np.stack([spectrum[0].real, spectrum[0].imag, spectrum[1].real, spectrum[1].imag])
        found = self.run(planes.transpose(0, 2, 1)[None].astype(np.float32))[0].transpose(0, 2, 1)
        full = np.zeros((2, FRAMES, self.size // 2 + 1), np.complex64)
        full[..., : self.bins] = np.stack([found[0] + 1j * found[1], found[2] + 1j * found[3]])
        frames = fft.irfft(full, self.size, axis=-1, workers=-1) * self.window
        out, norm = np.zeros((2, CHUNK + self.size), np.float32), np.zeros(CHUNK + self.size, np.float32)
        for i in range(FRAMES):
            out[:, i * HOP : i * HOP + self.size] += frames[:, i]
            norm[i * HOP : i * HOP + self.size] += self.window**2
        return (out / np.maximum(norm, 1e-6))[:, edge : edge + CHUNK].T


def load(path, **shape):
    """载入 ONNX 模型，在处理器上运行。"""
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.log_severity_level = 3
    # 预先保留的内存有 1 GB 以上，关掉后速度不变
    options.enable_cpu_mem_arena = options.enable_mem_pattern = False
    session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
    name = session.get_inputs()[0].name
    return Separator(lambda planes: session.run(None, {name: planes})[0], **shape)
