"""不需要模型文件，也不需要 torch 和 onnxruntime。"""

import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import soundfile as sf

from cover import audio, chorus, job, separate
from cover.audio import RATE
from cover.steady import steady


def tone(freqs, seconds, level=0.1):
    at = np.arange(int(seconds * RATE)) / RATE
    return (level * sum(np.sin(2 * np.pi * f * at) for f in freqs) / len(freqs)).astype(np.float32)


def voice(notes, each, level=0.1):
    """每个音是一句：谐波丰富，前后留出停顿。"""
    lines = []
    for note, tilt in notes:
        line = tone([note * k for k in range(1, 9)], each - 0.5, 1)
        line = np.sign(line) * np.abs(line) ** tilt
        lines.append(np.pad(line / np.abs(line).max() * level * job.ramp(len(line), 0.02, 0.02), (0, int(0.5 * RATE))))
    return np.concatenate(lines)


class Files(unittest.TestCase):
    def test_reads_what_it_writes(self):
        samples = np.stack([tone([440], 2), tone([660], 2)], 1)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "song")
            path.write_bytes(audio.encode(samples))
            back = audio.decode(path)
            self.assertLess(abs(len(back) - len(samples)), 5000)
            self.assertAlmostEqual(np.abs(np.fft.rfft(back[:RATE, 1])).argmax(), 660, delta=1)
            sf.write(path, samples[:: 2, 0], RATE // 2, format="FLAC")
            self.assertEqual(audio.decode(path).shape, samples.shape)

    def test_refuses_what_it_cannot_use(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "song")
            path.write_bytes(b"#EXTM3U\nhttp://example.com/a.mp3")
            with self.assertRaises(audio.Unusable):
                audio.decode(path)
            sf.write(path, np.zeros(RATE * 3), RATE, format="WAV")
            with self.assertRaisesRegex(audio.Unusable, "超过"):
                audio.decode(path, longest=2)


class Separation(unittest.TestCase):
    def test_pieces_fit_back_together(self):
        """模型原样返回频谱时，拼起来就是原来的声音。"""
        samples = np.random.default_rng(0).standard_normal((RATE * 9 + 123, 2)).astype(np.float32) * 0.1
        low = audio.resample(audio.resample(samples, RATE, 16000), 16000, RATE)[: len(samples)]
        seen = []
        same = separate.Separator(lambda planes: planes, size=5120, bins=2048)
        found = same(low, seen.append)
        self.assertLess(np.abs(found - low)[2000:-2000].max(), 0.02)
        self.assertEqual(seen[-1], 1)
        rest = separate.Separator(lambda planes: planes, size=5120, bins=2048, rest=1.0)
        self.assertLess(np.abs(rest(low))[2000:-2000].max(), 0.02)


class Chorus(unittest.TestCase):
    def test_finds_the_part_that_repeats(self):
        verse = [voice([(n, t) for n in (220, 247, 262, 294)], 5) for t in (1.0, 2.2, 0.6)]
        chorus_part = voice([(330, 1.4), (392, 0.7), (440, 1.8), (349, 1.0)], 5, 0.16)
        sung = np.concatenate([verse[0], chorus_part, verse[1], chorus_part, verse[2]])
        band = np.concatenate([tone(c, 20) for c in ((110, 165), (131, 196), (110, 165), (131, 196), (110, 165))])
        song = np.stack([sung + band] * 2, 1)
        start, end = chorus.pick(song, np.stack([sung] * 2, 1), 22)
        self.assertTrue(min(abs(start - 20), abs(start - 60)) < 1.5, (start, end))
        self.assertLessEqual(end - start, 22)

    def test_works_without_pauses(self):
        sung = tone([220, 440], 80)
        song = np.stack([sung] * 2, 1)
        start, end = chorus.pick(song, song, 30)
        self.assertAlmostEqual(end - start, 30)
        self.assertLessEqual(end, 80)

    def test_short_songs_are_kept_whole(self):
        song = np.zeros((RATE * 30, 2), np.float32)
        self.assertEqual(chorus.pick(song, song, 45), (0.0, 30.0))


class Pieces(unittest.TestCase):
    def test_cuts_between_lines(self):
        sung = voice([(220, 1.0)] * 8, 5)
        parts = job.segments(sung, 17.5)
        self.assertEqual(len(parts), 3)
        for start, end in parts:
            self.assertLessEqual(end - start, 17.5)
            # 每句 4.5 秒，之后停 0.5 秒
            self.assertTrue(start % 5 > 4.4 or start % 5 < 0.1, start)

    def test_splits_one_long_breath(self):
        sung = tone([220, 440, 660], 40)
        parts = job.segments(sung, 17.5)
        self.assertTrue(all(end - start <= 17.5 for start, end in parts))
        self.assertAlmostEqual(sum(end - start for start, end in parts), 40, delta=0.5)
        # 太短的一段咬字含糊，所以要分匀
        self.assertGreater(min(end - start for start, end in parts), 8)
        # 相邻两段在接缝处的增益相加为 1，听不出断开
        total = np.zeros(len(sung))
        for start, end in parts:
            a, b = max(int((start - job.SEAM / 2) * RATE), 0), min(int((end + job.SEAM / 2) * RATE), len(sung))
            total[a:b] += job.ramp(b - a, job.SEAM, job.SEAM)
        self.assertLess(np.abs(total[RATE : -RATE] - 1).max(), 0.01)

    def test_moves_by_whole_octaves_only_when_out_of_reach(self):
        for singing, speaking, move in ((275, 257, 0), (150, 240, 12), (180, 110, 0), (370, 120, -12), (330, 300, 0), (90, 300, 24)):
            self.assertEqual(job.octaves(singing, speaking), move, (singing, speaking))

    def test_refuses_more_than_one_song_book_entry(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(job, "LONGEST", 8):
            folder = Path(folder)
            for name in ("song", "voice"):
                sf.write(folder / name, tone([200], 12), RATE, format="WAV")
            for options in ({}, {"start": 2}, {"seconds": 9}):
                with self.assertRaisesRegex(audio.Unusable, "只取其中一段"):
                    job.cover(folder, {"weights": folder, "model": "seed-vc", **options}, None)

    def test_reference_needs_enough_speech(self):
        with self.assertRaises(audio.Unusable):
            job.reference(np.pad(tone([200], 2), RATE * 5))
        kept = job.reference(np.pad(tone([200], 6), RATE * 5))
        self.assertAlmostEqual(len(kept) / RATE, 6, delta=0.3)


class Steady(unittest.TestCase):
    def test_flattens_flutter_on_long_notes(self):
        at = np.arange(RATE * 4) / RATE
        lead = tone([220 * k for k in range(1, 20)], 4)
        flutter = 10 ** (4 * np.sin(2 * np.pi * 7 * at) / 20)
        high = tone([220 * k for k in range(8, 20)], 4, 0.07)
        sung = (tone([220 * k for k in range(1, 8)], 4, 0.07) + high * flutter).astype(np.float32)

        def wobble(samples):
            spectrum = np.abs(np.lib.stride_tricks.sliding_window_view(samples, 2048)[RATE : 3 * RATE : 441] @ np.exp(-2j * np.pi * 2200 * np.arange(2048) / RATE))
            return 20 * np.log10(spectrum).std()

        self.assertGreater(wobble(sung), 2)
        self.assertLess(wobble(steady(sung, lead)), 0.8)

    def test_is_silent_where_the_lead_is(self):
        lead = np.pad(tone([220, 440], 2), (0, RATE * 2))
        out = steady(tone([220, 440], 4), lead)
        self.assertLess(np.abs(out[RATE * 3 :]).max(), 1e-3)


if __name__ == "__main__":
    unittest.main()
