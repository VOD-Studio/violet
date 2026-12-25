"""用 Seed-VC 换声。

Seed-VC 按 GPL-3.0 发布。这里只调用它自己的推理入口，不复制它的代码；它的源码由 Dockerfile 按固定提交取得。
"""

import argparse
import os
import sys
import tempfile
import types
from pathlib import Path

import numpy as np

from .audio import RATE

NAME = "Seed-VC"
# 参考音越长越像，但每段都要连它一起算。12 秒之后不再明显变好
REFERENCE = 12.0
# 模型一次最多处理 30 秒，减去参考音后留一点余量
LONGEST = 17.5
# 再多几步，咬字和音色都没有变好，时间却成倍增加
STEPS = 10

SEED = "Plachta/Seed-VC/resolve/257283f9f41585055e8f858fba4fd044e5caed6e"
VOCODER = "nvidia/bigvgan_v2_44khz_128band_512x/resolve/95a9d1dcb12906c03edd938d77b9333d6ded7dfb"
WHISPER = "openai/whisper-small/resolve/973afd24965f72e36ca33b3055d56a652f456b4d"
WEIGHTS = {
    "seed-vc/model.pth": (f"{SEED}/DiT_seed_v2_uvit_whisper_base_f0_44k_bigvgan_pruned_ft_ema_v2.pth", 820865494, "42aef93ffe65857c840d270252fa040f7ba04514945ec460f3ac1ac2a96de684"),
    "seed-vc/model.yml": (f"{SEED}/config_dit_mel_seed_uvit_whisper_base_f0_44k.yml", 2408, "ff86f343b08c2def405f075022eeb10dafba23c4eda36d151010f4ca6d7a1a0a"),
    "bigvgan/bigvgan_generator.pt": (f"{VOCODER}/bigvgan_generator.pt", 489041291, "d9fe7ec6bd0b44ed9d66973d5012d8181c1570b01e5c72df51973e241dccd357"),
    "bigvgan/config.json": (f"{VOCODER}/config.json", 1403, "65b7f487bfaf15256056a75f6667ef5f640214c981922a111927873705ea4ddb"),
    "whisper/model.safetensors": (f"{WHISPER}/model.safetensors", 966995080, "1d7734884874f1a1513ed9aa760a4f8e97aaa02fd6d93a3a85d27b2ae9ca596b"),
    "whisper/config.json": (f"{WHISPER}/config.json", 1967, "e6a2b489da1b5aed65a8eb8d1e7466fa867ad5643a8bc138ba708bd56b2875c4"),
    "whisper/preprocessor_config.json": (f"{WHISPER}/preprocessor_config.json", 184990, "9b5cd03a36fbb8a627c64d98a5b5b126ead95a77720723944487311f0110b666"),
    "rmvpe.pt": ("lj1995/VoiceConversionWebUI/resolve/e6d0c1a17da07c33557852f9dfa2bd44cc75737d/rmvpe.pt", 181184272, "6d62215f4306e3ca278246188607209f09af3dc77ed4232efdd069798c4ec193"),
}


class Engine:
    """code 是 Seed-VC 源码的目录，weights 是模型文件的目录。"""

    def __init__(self, code, weights):
        import torch
        import yaml

        weights = Path(weights).resolve()
        self.torch = torch
        self.folder = tempfile.TemporaryDirectory()
        # 它按相对路径读取自己的配置
        os.chdir(code)
        sys.path.insert(0, str(code))
        # 只有训练别的版本时才用到，装上会多带几百兆依赖
        for name in ("dac", "dac.nn", "dac.nn.quantize"):
            sys.modules[name] = types.ModuleType(name)
        sys.modules["dac.nn.quantize"].VectorQuantize = None
        import hf_utils
        import transformers

        local = {"rmvpe.pt": weights / "rmvpe.pt", "campplus_cn_common.bin": Path(code) / "campplus_cn_common.bin"}
        hf_utils.load_custom_model_from_hf = lambda repo, name, config_filename=None: str(local[name])
        if not torch.cuda.is_available():
            # 入口固定用半精度载入，处理器上既慢又不完整
            load = transformers.WhisperModel.from_pretrained
            transformers.WhisperModel.from_pretrained = lambda name, **_: load(name, dtype=torch.float32)
        config = yaml.safe_load((weights / "seed-vc/model.yml").read_text())
        config["model_params"]["speech_tokenizer"]["name"] = str(weights / "whisper")
        config["model_params"]["vocoder"]["name"] = str(weights / "bigvgan")
        Path(self._file("model.yml")).write_text(yaml.safe_dump(config))
        import inference

        self.options = argparse.Namespace(
            source=self._file("source.wav"), target=self._file("voice.wav"), output=self.folder.name, diffusion_steps=STEPS,
            length_adjust=1.0, inference_cfg_rate=0.7, f0_condition=True, auto_f0_adjust=False, semi_tone_shift=0,
            checkpoint=str(weights / "seed-vc/model.pth"), config=self._file("model.yml"), fp16=torch.cuda.is_available(),
        )
        self.inference = inference
        parts = inference.load_models(self.options)
        inference.load_models = lambda _: parts
        self.pitch = parts[2]
        self.tick = lambda: None
        parts[0].cfm.estimator.register_forward_hook(lambda *_: self.tick())
        self.result = None
        inference.torchaudio.save = lambda _, samples, rate: setattr(self, "result", samples[0].numpy())

    def _file(self, name):
        return os.path.join(self.folder.name, name)

    def notes(self, samples):
        """逐帧的音高，每秒 100 帧，没有唱出音高的地方为 0。"""
        import torchaudio

        mono = torchaudio.functional.resample(self.torch.from_numpy(samples)[None], RATE, 16000)[0]
        return np.asarray(self.pitch(mono, thred=0.03))

    def voice(self, samples):
        """设定目标声音，之后的 sing 都用它。"""
        self._write(self.options.target, samples[: int(REFERENCE * RATE)])

    def sing(self, samples, shift, tick):
        """把一段不超过 LONGEST 秒的单声道人声换成目标声音，shift 是移调的半音数。每算完一步调用一次 tick。"""
        self._write(self.options.source, samples)
        self.options.semi_tone_shift, self.tick = shift, tick
        # 每段用同样的噪声，音色前后一致，重做时结果也不变
        self.torch.manual_seed(0)
        self.inference.main(self.options)
        return self.result

    def _write(self, path, samples):
        import soundfile as sf

        sf.write(path, samples, RATE, subtype="FLOAT")
