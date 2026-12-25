"""对外的 HTTP 接口。

GET  /v1/models  列出可以用的引擎。
POST /v1/covers  以表单提交 model、song、voice，以及可选的 start 与 seconds（秒）。
                 逐行返回 JSON：先是 {"stage", "progress"}，最后一行带 audio（Base64 的 MP3）或 error。

一次只做一首，其余排队。连接断开就停止制作，因此调用方不需要另外取消，这里也不保存任何状态。
"""

import base64
import hmac
import json
import logging
import os
import re
import select
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import weights
from .engines import ENGINES

log = logging.getLogger("cover")
MAX_BODY = 64 << 20
# 没有新进度时也隔这么久写一行，让对方知道还在做，也能及时发现连接已经断开
BEAT = 5


class Gone(Exception):
    """对方断开了连接。"""


class Refused(Exception):
    """请求有问题，说明会返回给调用方。"""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


class Service:
    """key 为空时不检查密钥。code 是各引擎源码的目录。"""

    def __init__(self, folder, code, key=""):
        self.folder, self.code, self.key = Path(folder), code, key
        self.turn = threading.Lock()
        self.fetching = threading.Lock()
        self.fetched = 0.0

    def fetch(self, model, report=lambda stage, progress: None):
        """准备好模型文件。别处正在下载时等它完成。"""
        while not self.fetching.acquire(timeout=BEAT):
            report("download", self.fetched)
        try:

            def show(done, total):
                self.fetched = done / total
                if done < total:
                    report("download", self.fetched)

            weights.ensure(self.folder, {**weights.SEPARATION, **ENGINES[model].WEIGHTS}, show)
        finally:
            self.fetching.release()

    def prefetch(self):
        for model in ENGINES:
            try:
                self.fetch(model)
                log.info("%s 的模型文件已就绪", model)
            except Exception as error:
                log.warning("%s，有人用到时会再试", error)

    def command(self, folder, options):
        return [sys.executable, "-m", "cover.job", folder, json.dumps(options)]

    def make(self, form, connection, report):
        """做一首翻唱，返回成品的说明。connection 断开时抛出 Gone。"""
        while not self.turn.acquire(timeout=BEAT):
            report("queue", 0.0)
        try:
            self.fetch(form["model"], report)
            with tempfile.TemporaryDirectory(prefix="cover-") as folder:
                for name in ("song", "voice"):
                    Path(folder, name).write_bytes(form.pop(name))
                options = {**form, "weights": str(self.folder), "code": self.code}
                result = self._run(self.command(folder, options), connection, report)
                result["audio"] = base64.b64encode(Path(folder, "out.mp3").read_bytes()).decode()
                return result
        finally:
            self.turn.release()

    def _run(self, command, connection, report):
        env = {**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parent.parent)}
        job = subprocess.Popen(command, stdout=subprocess.PIPE, env=env)
        try:
            buffer, latest = b"", {"stage": "separate", "progress": 0.0}
            while True:
                ready, _, _ = select.select([job.stdout, connection], [], [], BEAT)
                if connection in ready and not connection.recv(1, socket.MSG_PEEK):
                    raise Gone
                if job.stdout in ready:
                    data = os.read(job.stdout.fileno(), 1 << 16)
                    if not data:
                        raise Refused(f"制作中途退出（{job.wait()}），多半是内存不足")
                    *lines, buffer = (buffer + data).split(b"\n")
                    for line in lines:
                        latest = json.loads(line)
                        if "error" in latest:
                            raise Refused(latest["error"])
                        if "done" in latest:
                            return latest["done"]
                        report(**latest)
                elif not ready:
                    report(**latest)
        finally:
            job.kill()
            job.wait()
            job.stdout.close()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60
    service: Service

    def do_GET(self):
        if self.path == "/health":
            return self._reply(200, {"status": "ok"})
        if not self._allowed():
            return self._reply(401, {"error": {"message": "密钥不正确"}})
        if self.path == "/v1/models":
            return self._reply(200, {"data": [{"id": id, "name": engine.NAME} for id, engine in ENGINES.items()]})
        self._reply(404, {"error": {"message": "没有这个接口"}})

    def do_POST(self):
        # 正文不一定读得完，回复后不再复用这条连接
        self.close_connection = True
        if not self._allowed():
            return self._reply(401, {"error": {"message": "密钥不正确"}})
        if self.path != "/v1/covers":
            return self._reply(404, {"error": {"message": "没有这个接口"}})
        try:
            form = self._form()
        except Refused as error:
            return self._reply(error.status, {"error": {"message": str(error)}})
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Connection", "close")
        self.end_headers()
        began = time.time()
        try:
            result = self.service.make(form, self.connection, lambda stage, progress: self._line({"stage": stage, "progress": round(progress, 2)}))
            log.info("做好一首，%.0f 秒，用时 %.0f 秒", result["seconds"], time.time() - began)
            self._line(result)
        except (Gone, ConnectionError, TimeoutError):
            log.info("对方已断开，停止制作")
        except Exception as error:
            if not isinstance(error, (Refused, weights.Broken)):
                log.exception("制作失败")
            self._line({"error": {"message": str(error) or type(error).__name__}})

    def _line(self, value):
        self.wfile.write(json.dumps(value, ensure_ascii=False).encode() + b"\n")
        self.wfile.flush()

    def _allowed(self):
        given = self.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        return not self.service.key or hmac.compare_digest(given.encode(), self.service.key.encode())

    def _form(self):
        size = self.headers.get("Content-Length", "")
        if not size.isdigit():
            raise Refused("请求要带 Content-Length", 411)
        if int(size) > MAX_BODY:
            raise Refused(f"歌曲不能超过 {MAX_BODY >> 20} MB", 413)
        form = {name: value for name, value in fields(self.headers.get("Content-Type", ""), self.rfile.read(int(size)))}
        if not form.get("song") or not form.get("voice"):
            raise Refused("缺少歌曲或参考的声音")
        out = {"model": form.get("model", b"").decode(errors="replace") or next(iter(ENGINES)), "song": form["song"], "voice": form["voice"]}
        if out["model"] not in ENGINES:
            raise Refused(f"没有 {out['model']} 这个引擎", 404)
        for name in ("start", "seconds"):
            if form.get(name):
                try:
                    out[name] = float(form[name])
                except ValueError:
                    raise Refused(f"{name} 必须是数字") from None
                if not 0 <= out[name] < 3600:
                    raise Refused(f"{name} 超出范围")
        return out

    def _reply(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        if not isinstance(sys.exception(), (ConnectionError, TimeoutError)):
            log.exception("请求出错")


def fields(kind, body):
    """逐个给出 multipart/form-data 的字段名与内容。"""
    boundary = re.search(r'multipart/form-data;.*boundary="?([^";]+)', kind, re.IGNORECASE)
    if not boundary:
        raise Refused("请求必须是 multipart/form-data 表单", 415)
    for part in (b"\r\n" + body).split(b"\r\n--" + boundary[1].encode())[1:]:
        head, found, content = part.partition(b"\r\n\r\n")
        name = re.search(rb'content-disposition:.*?\bname="([^"]*)"', head, re.IGNORECASE)
        if found and name:
            yield name[1].decode(errors="replace"), content


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    Handler.service = Service(
        os.environ.get("COVER_WEIGHTS", "/weights"),
        {"seed-vc": os.environ.get("COVER_SEED_VC", "/opt/seed-vc")},
        os.environ.get("COVER_API_KEY", ""),
    )
    server = Server(("", int(os.environ.get("COVER_PORT", "8790"))), Handler)
    # 容器里的 1 号进程默认忽略终止信号
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    threading.Thread(target=Handler.service.prefetch, daemon=True).start()
    log.info("翻唱服务已启动，端口 %d", server.server_port)
    server.serve_forever()
