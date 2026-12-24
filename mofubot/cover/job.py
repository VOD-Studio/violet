"""一次翻唱的完整流程。

在单独的进程里运行：结束后内存和显存全部归还，取消时直接结束进程。
用法：python -m cover.job <目录> <选项 JSON>。目录里要有 song 和 voice，成品写到 out.mp3。
"""

import json
import os
import sys
from pathlib import Path

import numpy as np

from . import audio, chorus, separate
from .audio import RATE, Unusable
from .engines import ENGINES
from .steady import steady

# 段与段的接缝处交叉淡化的秒数
SEAM = 0.1
# 停顿超过这么多秒才算唱完一段
BREAK = 2.0
# 成品最长的秒数，再长就超过歌单每首 10 MB 的上限
LONGEST = 8 * 60


def cover(folder, options, report):
    """按 options 做出翻唱，返回选用的起点、时长和移调。

    start 与 seconds 是取用的范围。只有 seconds 时自动选副歌，都没有时唱整首。
    """
    weights, engine = Path(options["weights"]), ENGINES[options["model"]]
    song = audio.decode(folder / "song")
    voice = reference(audio.decode(folder / "voice", 120).mean(1))
    start, seconds, length = options.get("start"), options.get("seconds"), len(song) / RATE
    if start and start >= length - 5:
        raise Unusable("起点已经超过歌曲的长度")
    if min(seconds or length, length - (start or 0)) > LONGEST:
        raise Unusable(f"一次最多做 {LONGEST // 60} 分钟，请只取其中一段")
    vocalist = separate.load(weights / "vocals.onnx", size=7680, bins=3072)
    if start is None and seconds:
        vocals = vocalist(song, lambda done: report("separate", done * 0.9))
        begin, end = chorus.pick(song, vocals, seconds)
    else:
        begin = start or 0.0
        end = min(begin + seconds, length) if seconds else length
        # 两端多取一点，边缘也分离得干净
        a, b = max(int((begin - 3) * RATE), 0), int((end + 3) * RATE)
        vocals = np.zeros_like(song)
        vocals[a:b] = vocalist(song[a:b], lambda done: report("separate", done * 0.9))
    del vocalist
    piece = slice(int(begin * RATE), int(end * RATE))
    song, vocals = song[piece], vocals[piece]
    lead = separate.load(weights / "lead.onnx", size=5120, bins=2048, rest=1.065)(vocals, lambda done: report("separate", 0.9 + done * 0.1))
    mono = lead.mean(1)
    parts = segments(mono, engine.LONGEST)
    if sum(b - a for a, b in parts) < 3:
        raise Unusable("没有听到足够的人声，换一首或换一段")

    report("convert", 0.0)
    singer = engine.Engine(options["code"][options["model"]], weights)
    singer.voice(voice)
    sample = np.concatenate([mono[int(a * RATE) : int(b * RATE)] for a, b in parts])[: 40 * RATE]
    move = octaves(middle(singer.notes(sample)), middle(singer.notes(voice)))
    sung, done, total = np.zeros_like(mono), 0, len(parts) * engine.STEPS

    def tick():
        nonlocal done
        done += 1
        report("convert", min(done / total, 0.99))

    for a, b in parts:
        a, b = max(int((a - SEAM / 2) * RATE), 0), min(int((b + SEAM / 2) * RATE), len(mono))
        original = mono[a:b]
        raw = audio.fit(singer.sing(original, move, tick), len(original))
        follow = audio.loudness(original, 0.06)
        raw = raw * np.clip(follow / audio.loudness(raw, 0.06), 0, 4) * np.clip(follow / 0.004, 0, 1)
        sung[a:b] += steady(raw, original) * ramp(len(original), SEAM, SEAM)

    report("mix", 0.0)
    # 伴奏与和声原样保留，只换掉主唱
    out = song - lead + sung[:, None]
    out *= ramp(len(out), 0.3 if begin > 0 else 0.01, chorus.AFTER if end < length else 0.01)[:, None]
    out *= min(1.0, 0.98 / max(np.abs(out).max(), 1e-6))
    (folder / "out.mp3").write_bytes(audio.encode(out))
    return {"start": round(begin, 2), "seconds": round(len(out) / RATE, 2), "shift": move}


def reference(voice):
    """去掉参考音首尾的空白，并统一响度。"""
    lines = chorus.phrases(voice, 35.0)
    voice = voice[int(lines[0][0] * RATE) : int(lines[-1][1] * RATE)] if lines else voice[:0]
    if len(voice) < 3 * RATE:
        raise Unusable("参考的声音不足 3 秒")
    voice = voice * (0.1 / np.sqrt((voice**2).mean()))
    return (voice * min(1.0, 0.95 / np.abs(voice).max())).astype(np.float32)


def segments(voice, longest):
    """把人声分成不超过 longest 秒的几段，返回起止秒数。没有人声的地方跳过。

    太短的一段听不出前后文，咬字会含糊，所以连续唱的部分平分成几段，再各自挪到附近最轻的地方断开。
    """
    lines = chorus.phrases(voice, 40.0)
    stretches = []
    for i, (start, end) in enumerate(lines):
        # 句首的气声和句尾的余音也要包含进来
        start = max(start - 0.15, (lines[i - 1][1] + start) / 2 if i else 0.0)
        end = min(end + 0.15, (lines[i + 1][0] + end) / 2 if i + 1 < len(lines) else len(voice) / RATE)
        if stretches and (start - stretches[-1][1] < BREAK or end - stretches[-1][0] <= longest):
            stretches[-1][1] = end
        else:
            stretches.append([start, end])
    pieces = []
    for start, end in stretches:
        # 每段留出余量，断开的位置才有地方挪
        count = int(np.ceil((end - start) / (longest * 0.85)))
        each = (end - start) / count
        reach = min(each / 4, (longest - each) / 2)
        cuts = [start]
        for i in range(1, count):
            begin = start + each * i - reach
            quiet = audio.loudness(voice[int(begin * RATE) : int((begin + reach * 2) * RATE)], 0.03)
            cuts.append(begin + int(np.argmin(quiet)) / RATE)
        pieces += zip(cuts, [*cuts[1:], end])
    return pieces


def octaves(singing, speaking):
    """返回移调的半音数。只移整八度，这样才和原来的伴奏同调。

    唱歌通常比说话高几个半音，所以比说话低 5 个半音以内、高 13 个半音以内都不用移。
    """
    gap = 12 * np.log2(singing / speaking)
    if -5 <= gap <= 13:
        return 0
    return min((-24, -12, 12, 24), key=lambda move: abs(gap + move - 4))


def middle(notes):
    """有音高的部分的中位频率。"""
    notes = notes[notes > 0]
    if len(notes) < 100:
        raise Unusable("没有听出音高，换一首或换一段")
    return float(np.median(notes))


def ramp(length, rise, fall):
    """开头和结尾线性淡入淡出的增益，秒数分别是 rise 与 fall。"""
    at = np.arange(length) + 0.5
    return np.clip(np.minimum(at / (rise * RATE), at[::-1] / (fall * RATE)), 0, 1).astype(np.float32)


def main():
    # 库会往标准输出打印内容，进度改用另外的描述符
    out = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)
    last = None

    def report(stage, progress):
        nonlocal last
        line = {"stage": stage, "progress": round(progress, 2)}
        if line != last:
            last = line
            print(json.dumps(line), file=out)

    try:
        print(json.dumps({"done": cover(Path(sys.argv[1]).resolve(), json.loads(sys.argv[2]), report)}), file=out)
    except Unusable as error:
        print(json.dumps({"error": str(error)}), file=out)


if __name__ == "__main__":
    main()
