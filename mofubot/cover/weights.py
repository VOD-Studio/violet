"""模型文件的下载与校验。

文件都在 Hugging Face 上，按固定版本下载，校验值一致才使用，因此可以换成任何镜像站。
"""

import hashlib
import os
import time
import urllib.request
from pathlib import Path

BLOCK = 1 << 20
RETRIES = 6

UVR = "Politrees/UVR_resources/resolve/929e057b81aa49bc2e6490bef8671f47b2c120f6/models/MDXNet"

# 本地路径: (下载路径, 字节数, sha256)。各自的许可见 README
SEPARATION = {
    "vocals.onnx": (f"{UVR}/Kim_Vocal_2.onnx", 66759214, "ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b"),
    "lead.onnx": (f"{UVR}/UVR_MDXNET_KARA_2.onnx", 52786726, "bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4"),
}


class Broken(Exception):
    """模型文件下载失败，说明会给管理员看。"""


def ensure(folder, files, report=lambda done, total: None):
    """补齐缺少的文件，中断后从断开处继续。下载时用 report 报告已有的与全部的字节数。"""
    site = os.environ.get("HF_ENDPOINT", "https://huggingface.co").rstrip("/")
    total = sum(size for _, size, _ in files.values())
    ready = 0
    for name, (path, size, digest) in files.items():
        target = Path(folder) / name
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            _fetch(f"{site}/{path}", target, size, digest, lambda done, before=ready: report(before + done, total))
        ready += size


def _fetch(url, target, size, digest, report):
    part = target.with_name(target.name + ".part")
    failed, problem = 0, None
    while failed < RETRIES:
        before = part.stat().st_size if part.exists() else 0
        if before < size:
            try:
                _download(url, part, before, report)
                problem = "中途断开"
            except OSError as error:
                problem = error
            have = part.stat().st_size if part.exists() else 0
            if have < size:
                # 只要有进展就接着下，一直没有进展才放弃
                failed = 0 if have > before else failed + 1
                time.sleep(min(2**failed, 30) if failed else 0)
                continue
        with part.open("rb") as file:
            if hashlib.file_digest(file, "sha256").hexdigest() == digest:
                part.replace(target)
                return
        part.unlink()
        failed, problem = failed + 1, "校验值不符"
    raise Broken(f"模型文件 {target.name} 下载失败：{problem}")


def _download(url, part, have, report):
    request = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
    with urllib.request.urlopen(request, timeout=60) as response:
        # 服务器不支持续传时会从头给
        if have and response.status != 206:
            have = 0
        with part.open("ab" if have else "wb") as file:
            while block := response.read(BLOCK):
                file.write(block)
                have += len(block)
                report(have)
