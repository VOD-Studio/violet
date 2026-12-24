import base64
import http.client
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from cover import server, weights

BOUNDARY = "xyz"


def form(**parts):
    body = b""
    for name, value in parts.items():
        value = value if isinstance(value, bytes) else str(value).encode()
        body += f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="{name}"; filename="a"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + value + b"\r\n"
    return body + f"--{BOUNDARY}--\r\n".encode()


class Http(unittest.TestCase):
    """制作流程换成一段小脚本，只检查接口。"""

    script = ""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        service = server.Service(self.folder.name, {}, "secret")
        service.fetch = lambda model, report: report("download", 0.5)
        service.command = lambda folder, options: [sys.executable, "-c", self.script, folder, json.dumps(options)]
        self.service = service
        handler = type("Handler", (server.Handler,), {"service": service})
        self.http = server.Server(("127.0.0.1", 0), handler)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(self.http.shutdown)

    def ask(self, method, path, body=None, key="secret"):
        client = http.client.HTTPConnection("127.0.0.1", self.http.server_port, timeout=20)
        self.addCleanup(client.close)
        client.request(method, path, body, {"Authorization": f"Bearer {key}", "Content-Type": f"multipart/form-data; boundary={BOUNDARY}"})
        return client, client.getresponse()

    def test_lists_engines(self):
        _, response = self.ask("GET", "/v1/models")
        self.assertEqual(json.load(response)["data"][0], {"id": "seed-vc", "name": "Seed-VC"})
        self.assertEqual(self.ask("GET", "/v1/models", key="wrong")[1].status, 401)
        self.assertEqual(self.ask("GET", "/health", key="")[1].status, 200)

    def test_streams_progress_and_the_result(self):
        self.script = """
import json, pathlib, sys
folder = pathlib.Path(sys.argv[1]); options = json.loads(sys.argv[2])
assert folder.joinpath("song").read_bytes() == b"so\\r\\n--ng\\r\\n" and folder.joinpath("voice").read_bytes() == b"voice"
assert options["start"] == 12.5 and options["seconds"] == 40 and options["model"] == "seed-vc"
print(json.dumps({"stage": "convert", "progress": 0.25}), flush=True)
folder.joinpath("out.mp3").write_bytes(b"cover")
print(json.dumps({"done": {"start": 12.5, "seconds": 39.2, "shift": -12}}))
"""
        _, response = self.ask("POST", "/v1/covers", form(model="seed-vc", song=b"so\r\n--ng\r\n", voice=b"voice", start=12.5, seconds=40))
        lines = [json.loads(line) for line in response.read().splitlines()]
        self.assertEqual(lines[0], {"stage": "download", "progress": 0.5})
        self.assertEqual(lines[1], {"stage": "convert", "progress": 0.25})
        self.assertEqual(base64.b64decode(lines[-1].pop("audio")), b"cover")
        self.assertEqual(lines[-1], {"start": 12.5, "seconds": 39.2, "shift": -12})

    def test_reports_why_it_failed(self):
        self.script = "print('{\"error\": \"没有人声\"}')"
        body = form(song=b"a", voice=b"b")
        self.assertIn("没有人声", self.ask("POST", "/v1/covers", body)[1].read().decode())
        self.script = "raise SystemExit(9)"
        self.assertIn("制作中途退出（9）", self.ask("POST", "/v1/covers", body)[1].read().decode())
        for bad, status in ((form(song=b"a"), 400), (form(song=b"a", voice=b"b", model="other"), 404), (form(song=b"a", voice=b"b", seconds="x"), 400)):
            self.assertEqual(self.ask("POST", "/v1/covers", bad)[1].status, status)

    def test_stops_when_the_caller_leaves(self):
        mark = Path(self.folder.name, "running")
        self.script = f"""
import pathlib, time
for i in range(200):
    pathlib.Path({str(mark)!r}).write_text(str(i)); time.sleep(0.05)
"""
        client, response = self.ask("POST", "/v1/covers", form(song=b"a", voice=b"b"))
        while not mark.exists():
            time.sleep(0.02)
        response.close()
        client.close()
        deadline = time.time() + 10
        while self.service.turn.locked() and time.time() < deadline:
            time.sleep(0.02)
        self.assertFalse(self.service.turn.locked())
        stopped = mark.read_text()
        time.sleep(0.3)
        self.assertEqual(mark.read_text(), stopped)


class Weights(unittest.TestCase):
    def test_resumes_and_verifies(self):
        import hashlib

        content = bytes(range(256)) * 5000
        asked = []

        class Files(server.BaseHTTPRequestHandler):
            def do_GET(self):
                begin = int(self.headers.get("Range", "bytes=0-")[6:-1])
                asked.append(begin)
                self.send_response(206 if begin else 200)
                self.end_headers()
                # 第一次只给一半就断开
                self.wfile.write(content[begin : begin + len(content) // 2] if len(asked) == 1 else content[begin:])

            def log_message(self, *args):
                pass

        http_server = server.Server(("127.0.0.1", 0), Files)
        threading.Thread(target=http_server.serve_forever, daemon=True).start()
        self.addCleanup(http_server.server_close)
        self.addCleanup(http_server.shutdown)
        good = {"a/b.bin": ("x/resolve/1/b.bin", len(content), hashlib.sha256(content).hexdigest())}
        seen = []
        with tempfile.TemporaryDirectory() as folder, mock.patch.dict("os.environ", {"HF_ENDPOINT": f"http://127.0.0.1:{http_server.server_port}", "NO_PROXY": "127.0.0.1"}):
            weights.ensure(folder, good, lambda done, total: seen.append(done / total))
            self.assertEqual(Path(folder, "a/b.bin").read_bytes(), content)
            self.assertEqual(asked, [0, len(content) // 2])
            self.assertEqual(seen[-1], 1)
            weights.ensure(folder, good)
            self.assertEqual(len(asked), 2)
            with mock.patch.object(weights, "RETRIES", 1), self.assertRaisesRegex(weights.Broken, "校验值"):
                weights.ensure(folder, {"c.bin": ("c", len(content), "0" * 64)})


if __name__ == "__main__":
    unittest.main()
