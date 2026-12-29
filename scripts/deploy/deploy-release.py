#!/usr/bin/env python3
"""Deploy immutable images as one recoverable production transaction."""

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from urllib.request import ProxyHandler, Request, build_opener


VERSION = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z")
DIGEST = re.compile(r"ghcr\.io/[a-z0-9/_.-]+@sha256:[a-f0-9]{64}\Z")
REVISION = re.compile(r"[a-f0-9]{40}\Z")
COMPOSE_FILES = ("docker-compose.prod.yml", "docker-compose.ci.yml")
SOURCE_COMPOSE_DIR = Path("deploy/compose")
KIZUNA_IMAGE = re.compile(r"ghcr\.io/vod-studio/kizuna@sha256:[a-f0-9]{64}\Z")
MOFUBOT_IMAGE = re.compile(r"ghcr\.io/vod-studio/mofubot@sha256:[a-f0-9]{64}\Z")
MOFUBOT_SECRETS = ("site-key", "admin-token", "secret-key", "updater-token")
MOFUBOT_NGINX_MARK = "\n# --- mofubot ---\n"
COVER_IMAGE = re.compile(r"ghcr\.io/vod-studio/mofubot-cover@sha256:[a-f0-9]{64}\Z")
DOMAIN_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\Z")


class DeployError(RuntimeError):
    pass


def error_summary(error):
    if isinstance(error, subprocess.TimeoutExpired):
        return f"command timed out after {error.timeout}s"
    if isinstance(error, subprocess.CalledProcessError):
        return f"command failed (exit {error.returncode})"
    return str(error)


def atomic_write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".deploy-")
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def write_json(path, value):
    atomic_write(path, json.dumps(value, indent=2) + "\n")


def image_id(value):
    return value.removeprefix("sha256:")


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()
        self.has_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "title":
            self.has_title = True
        if tag == "script" and attrs.get("src"):
            self.urls.add(attrs["src"])
        if tag == "link" and attrs.get("rel") in ("stylesheet", "modulepreload"):
            if attrs.get("href"):
                self.urls.add(attrs["href"])


def dotenv_has_value(path, key):
    """检查 compose --env-file 中是否已为指定键配置非空值，避免脚本环境变量将其遮蔽。"""
    if not path.exists():
        return False
    value = None
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        name, sep, val = line.partition("=")
        if sep and name.strip() == key:
            val = val.strip()
            if val[:1] in ("'", '"'):
                end = val.find(val[0], 1)
                val = val[1:end].strip() if end != -1 else val[1:].strip()
            elif "#" in val:
                val = re.split(r"\s+#", val, maxsplit=1)[0].strip()
            value = val
    return bool(value)


class Deployment:
    def __init__(self, args):
        self.args = args
        self.root = args.deploy_dir.resolve()
        self.state = self.root / ".releases"
        self.current_path = self.state / "current.json"
        self.pending_path = self.state / "pending.json"
        self.paused_path = self.state / "paused.json"
        self.images_file = self.root / ".release-images.json"
        self.schema_path = self.state / "schema.json"

    def log(self, message):
        print(f"[deploy] {message}", flush=True)

    def run(self, command, *, env=None, check=True, cwd=None, timeout=600):
        result = subprocess.run(command, cwd=cwd or self.root, env=env,
                                text=True, capture_output=True, timeout=timeout)
        if check and result.returncode:
            # Compose output can contain resolved credentials; report only the command category.
            raise DeployError(f"Command failed ({result.returncode}): {' '.join(command[:3])}")
        return result

    def compose(self, manifest, *arguments, config_root=None, timeout=600):
        folder = config_root or self.root
        env = dict(os.environ, API_IMAGE=manifest["api_image"], WEB_IMAGE=manifest["web_image"])
        if manifest.get("kizuna_domain"):
            env["VIOLET_KIZUNA_RUNTIME_SECRET"] = (self.state / "kizuna" / "adapter-secret").read_text().strip()
        if manifest.get("mofubot_image"):
            env["MOFUBOT_IMAGE"] = manifest["mofubot_image"]
            if (not env.get("VIOLET_MOFUBOT_PUBLIC_URL")
                    and not dotenv_has_value(self.root / ".env", "VIOLET_MOFUBOT_PUBLIC_URL")
                    and getattr(self.args, "site_url", "")):
                env["VIOLET_MOFUBOT_PUBLIC_URL"] = self.args.site_url.rstrip("/") + "/mofubot"
            for name in MOFUBOT_SECRETS:
                path = self.state / "mofubot" / name
                if path.exists():
                    env["VIOLET_MOFUBOT_" + name.replace("-", "_").upper()] = path.read_text().strip()
            if manifest.get("mofubot_updater_image"):
                env["MOFUBOT_UPDATER_IMAGE"] = manifest["mofubot_updater_image"]
                env["MOFUBOT_UPDATER_URL"] = "http://mofubot-updater:8791"
        if manifest.get("cover_image"):
            env["MOFUBOT_COVER_IMAGE"] = manifest["cover_image"]
            env["MOFUBOT_COVER_URL"] = "http://mofubot-cover:8790/v1"
        command = ["docker", "compose", "--project-directory", str(self.root), "--env-file", str(self.root / ".env")]
        for filename in (*COMPOSE_FILES, ".release-images.json"):
            command.extend(["-f", str(folder / filename)])
        return self.run(command + list(arguments), env=env, timeout=timeout)

    def inspect_image(self, name):
        return json.loads(self.run(["docker", "image", "inspect", name]).stdout)[0]["Id"]

    def pull_image(self, name):
        self.retry_pull(name, lambda timeout: self.run(["docker", "pull", name], timeout=timeout))

    def retry_pull(self, name, pull, attempts=None, timeout=None):
        attempts = attempts or self.args.pull_attempts
        timeout = timeout or self.args.pull_timeout
        for attempt in range(attempts):
            started = time.monotonic()
            self.log(f"Pulling {name} (attempt {attempt + 1}/{attempts}, timeout {timeout}s)")
            try:
                pull(timeout)
                elapsed = time.monotonic() - started
                self.log(f"Pulled {name} in {elapsed:.1f}s")
                return
            except (DeployError, subprocess.TimeoutExpired) as error:
                elapsed = time.monotonic() - started
                self.log(
                    f"Pull failed for {name} (attempt {attempt + 1}/{attempts}, {elapsed:.1f}s): "
                    f"{error_summary(error)}"
                )
                if attempt + 1 == attempts:
                    raise
                time.sleep(20 * (attempt + 1))  # 出口节点断线通常持续数十秒

    def actual_image(self, component, require_running=True):
        details = json.loads(self.run(["docker", "inspect", "violet-" + component]).stdout)[0]
        if require_running and not details["State"].get("Running"):
            raise DeployError(f"Existing {component} container is not running")
        return details["Image"]

    def schema(self):
        result = self.run(["docker", "exec", "violet-postgres", "sh", "-c",
                           'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT version, dirty FROM schema_migrations"'])
        row = result.stdout.strip().split("|")
        if len(row) != 2 or not row[0].isdigit() or row[1] != "f":
            raise DeployError("Database migration state is missing or dirty; manual repair required")
        return int(row[0])

    def snapshot(self, folder):
        folder.mkdir(parents=True)
        for filename in COMPOSE_FILES:
            shutil.copyfile(self.root / filename, folder / filename)
        if self.images_file.exists():
            shutil.copyfile(self.images_file, folder / self.images_file.name)
        nginx = self.args.nginx_config
        write_json(folder / "nginx.json", {"content": nginx.read_text() if nginx.exists() else None})

    def image_override(self, folder, manifest):
        services = {name: {"image": manifest[name + "_image"]} for name in ("api", "web")}
        if manifest.get("api_deployed_at"):
            services["api"]["environment"] = {"API_DEPLOYED_AT": manifest["api_deployed_at"]}
        if manifest.get("migration_bundle"):
            services["api"]["volumes"] = [{"type": "bind", "source": manifest["migration_bundle"],
                                           "target": "/app/migrations", "read_only": True}]
        if domain := manifest.get("kizuna_domain"):
            services["api"].setdefault("environment", {}).update({
                "KIZUNA_DOMAIN": domain,
                "KIZUNA_ADAPTER_LISTEN": "violet-kizuna-adapter:9091",
                "KIZUNA_LOCAL_URL": "http://kizuna-local:8449",
                "KIZUNA_ADAPTER_SECRET": "${VIOLET_KIZUNA_RUNTIME_SECRET:?Kizuna adapter secret is required}",
            })
            config = self.state / "kizuna" / "config.json"
            if config.exists():
                # 边车只在启动时读配置；镜像不变时，靠摘要标签变化让 compose 重建容器。
                services["kizuna"] = {"labels": {
                    "violet.kizuna.config-sha256": hashlib.sha256(config.read_bytes()).hexdigest()}}
            if image := manifest.get("kizuna_image"):
                services.setdefault("kizuna", {})["image"] = image
        if manifest.get("mofubot_image"):
            services["api"].setdefault("environment", {}).update({
                "MOFUBOT_URL": "http://mofubot:8787",
                "MOFUBOT_SITE_KEY": "${VIOLET_MOFUBOT_SITE_KEY:?MofuBot site key is required}",
                "MOFUBOT_ADMIN_TOKEN": "${VIOLET_MOFUBOT_ADMIN_TOKEN:?MofuBot admin token is required}",
            })
        write_json(folder / ".release-images.json", {"services": services})

    KIZUNA_MEDIA_ALLOWED_MIME = [
        "image/jpeg",
        "image/png",
        "image/gif",
        "image/webp",
        "image/avif",
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "audio/mpeg",
        "audio/mp4",
        "audio/ogg",
        "audio/webm",
        "audio/wav",
        # 聊天文件统一按二进制传，名称和类型由站点自己核对
        "application/octet-stream",
    ]
    KIZUNA_MEDIA_MAX_FILE_BYTES = 52428800
    KIZUNA_MEDIA_MAX_CACHE_BYTES = 268435456
    KIZUNA_MEDIA_CACHE_DIR = "/var/lib/kizuna/media-cache"
    KIZUNA_MEDIA_FETCH_TIMEOUT = "5m"
    KIZUNA_PROFILE_REFRESH_TTL = "6h"

    def mofubot_running(self):
        result = self.run(["docker", "inspect", "violet-mofubot"], check=False)
        if result.returncode:
            return False
        details = json.loads(result.stdout or "[]")
        if not details:
            return False
        state = details[0].get("State") or {}
        if "Running" in state:
            return bool(state["Running"])
        return not str(state.get("StartedAt", "0001-")).startswith("0001-")

    def mofubot_plan(self, previous, source, compose_path, rollback):
        """返回 (mofubot_image, updater_image, touch_mofubot)。

        未显式设置 MOFUBOT_IMAGE 且已完成首次接管时，主容器由 mofubot-updater 在本机自行升级，
        后续站点发布不再覆盖或重启 violet-mofubot，仅同步刷新 mofubot-updater 边车。
        """
        compose_text = compose_path.read_text()
        has_mofubot = "violet-mofubot" in compose_text
        has_updater = "violet-mofubot-updater" in compose_text
        if rollback:
            if not has_mofubot:
                return None, None, True
            image = previous.get("mofubot_image")
            updater = previous.get("mofubot_updater_image") if image and has_updater else None
            # 回滚不降级已在运行的 MofuBot（包括回滚到不含 mofubot-updater 的旧版，此时仅停用更新器）。
            touch = not (image and self.mofubot_running())
            return image, updater, touch

        if self.args.component == "web":
            image = previous.get("mofubot_image")
            updater = previous.get("mofubot_updater_image") if image and has_updater else None
            return image, updater, False

        explicit = os.environ.get("MOFUBOT_IMAGE", "").strip()
        bootstrap = os.environ.get("MOFUBOT_BOOTSTRAP_IMAGE", "").strip()
        if explicit == "off":
            return None, None, True
        if explicit:
            return explicit, (explicit if has_updater else None), True

        if not (source / "deploy/nginx/mofubot.conf").exists() or not has_mofubot:
            return None, None, True

        prev_image = previous.get("mofubot_image")
        prev_updater = previous.get("mofubot_updater_image")
        if has_updater:
            if prev_image and prev_updater and self.mofubot_running():
                return prev_image, (bootstrap or prev_updater), False
            target = bootstrap or prev_image
            if target:
                return target, target, True
            return None, None, False

        target = prev_image or bootstrap or None
        return target, None, bool(target)

    def prepare_mofubot(self, image, updater_image=None):
        if not MOFUBOT_IMAGE.fullmatch(image):
            raise DeployError("MOFUBOT_IMAGE must be a GHCR digest")
        if updater_image and not MOFUBOT_IMAGE.fullmatch(updater_image):
            raise DeployError("MOFUBOT_BOOTSTRAP_IMAGE must be a GHCR digest")
        for name in MOFUBOT_SECRETS:
            path = self.state / "mofubot" / name
            if not path.exists():
                atomic_write(path, secrets.token_hex(32) + "\n")

    def cover_image(self, candidate, previous, compose, rollback):
        """翻唱服务是可选的：off 停用，留空沿用正在运行的版本。没有 MofuBot 或配置里没有它时停用。"""
        if not candidate["mofubot_image"] or "violet-mofubot-cover" not in compose.read_text():
            return None
        image = os.environ.get("MOFUBOT_COVER_IMAGE", "").strip()
        if rollback or self.args.component == "web" or not image:
            return previous.get("cover_image")
        if image != "off" and not COVER_IMAGE.fullmatch(image):
            raise DeployError("MOFUBOT_COVER_IMAGE must be a GHCR digest")
        return None if image == "off" else image

    def pull_cover(self, image, running):
        """镜像有几百兆，又不是站点必需的，拉取失败时沿用正在运行的版本。"""
        try:
            self.retry_pull(image, lambda timeout: self.run(["docker", "pull", image], timeout=timeout),
                            attempts=2, timeout=self.args.pull_timeout * 3)
            return image
        except (DeployError, subprocess.TimeoutExpired) as error:
            print(f"::warning::翻唱服务的镜像没有拉取成功（{error_summary(error)}），这次不更新它", flush=True)
            return running

    def prepare_kizuna_config(self, domain):
        if len(domain) > 253 or not all(DOMAIN_LABEL.fullmatch(label) for label in domain.split(".")):
            raise DeployError("KIZUNA_DOMAIN must be a lowercase DNS name")
        state = self.state / "kizuna"
        config = state / "config.json"
        existing = json.loads(config.read_text()) if config.exists() else None
        if existing is not None and existing["server"]["domain"] != domain:
            raise DeployError("KIZUNA_DOMAIN differs from the initialized federation identity")
        secret = state / "adapter-secret"
        if not secret.exists():
            atomic_write(secret, secrets.token_hex(32) + "\n")
        if existing is None:
            write_json(config, {
                "server": {"domain": domain, "public_url": f"https://{domain}",
                           "listen": "0.0.0.0:8448", "local_listen": "kizuna-local:8449"},
                "site": {"adapter_url": "http://violet-kizuna-adapter:9091/adapter/v1"},
                "storage": {"path": "/var/lib/kizuna/kizuna.db",
                            "snapshot": {"dir": "/var/lib/kizuna/snapshots", "interval": "6h", "keep": 8}},
                "keys": {"file": "/var/lib/kizuna/keys.json"},
                "tuning": {"profile_refresh_ttl": self.KIZUNA_PROFILE_REFRESH_TTL},
                "media": {
                    "allowed_mime": list(self.KIZUNA_MEDIA_ALLOWED_MIME),
                    "max_file_bytes": self.KIZUNA_MEDIA_MAX_FILE_BYTES,
                    "max_cache_bytes": self.KIZUNA_MEDIA_MAX_CACHE_BYTES,
                    "cache_dir": self.KIZUNA_MEDIA_CACHE_DIR,
                    "fetch_timeout": self.KIZUNA_MEDIA_FETCH_TIMEOUT,
                },
            })
        else:
            media = dict(existing.get("media") or {})
            allowed = list(media.get("allowed_mime") or [])
            changed = False
            for mime_type in self.KIZUNA_MEDIA_ALLOWED_MIME:
                if mime_type not in allowed:
                    allowed.append(mime_type)
                    changed = True
            if media.get("allowed_mime") != allowed:
                media["allowed_mime"] = allowed
                changed = True
            if int(media.get("max_file_bytes") or 0) < self.KIZUNA_MEDIA_MAX_FILE_BYTES:
                media["max_file_bytes"] = self.KIZUNA_MEDIA_MAX_FILE_BYTES
                changed = True
            if int(media.get("max_cache_bytes") or 0) < self.KIZUNA_MEDIA_MAX_CACHE_BYTES:
                media["max_cache_bytes"] = self.KIZUNA_MEDIA_MAX_CACHE_BYTES
                changed = True
            if not media.get("cache_dir"):
                media["cache_dir"] = self.KIZUNA_MEDIA_CACHE_DIR
                changed = True
            if not media.get("fetch_timeout"):
                media["fetch_timeout"] = self.KIZUNA_MEDIA_FETCH_TIMEOUT
                changed = True
            tuning = dict(existing.get("tuning") or {})
            if not tuning.get("profile_refresh_ttl"):
                tuning["profile_refresh_ttl"] = self.KIZUNA_PROFILE_REFRESH_TTL
                changed = True
            if changed:
                existing["media"] = media
                existing["tuning"] = tuning
                write_json(config, existing)
        config.chmod(0o644)

    def initialize_kizuna(self, manifest, folder, pull):
        if not manifest.get("kizuna_domain"):
            return
        if pull:
            self.retry_pull("kizuna", lambda timeout: self.compose(
                manifest, "pull", "kizuna", config_root=folder, timeout=timeout))
        self.compose(manifest, "run", "--rm", "--no-deps", "kizuna-volume-init", config_root=folder)
        keys = ("run", "--rm", "--no-deps", "kizuna", "keys")
        try:
            self.compose(manifest, *keys, "list", "--file", "/var/lib/kizuna/keys.json", config_root=folder)
        except DeployError:
            if not pull:
                raise
            self.compose(manifest, *keys, "init", "--file", "/var/lib/kizuna/keys.json", config_root=folder)

    def switch_containers(self, manifest, displaced, *, update_mofubot=True):
        self.compose(manifest, "up", "-d", "--no-build", "--no-deps", "api", "web")
        services = [
            ("kizuna", "kizuna_domain"),
            ("mofubot-updater", "mofubot_updater_image"),
            ("mofubot-cover", "cover_image"),
        ]
        if update_mofubot or not manifest.get("mofubot_image"):
            services.insert(1, ("mofubot", "mofubot_image"))
        for service, key in services:
            if manifest.get(key):
                self.compose(manifest, "up", "-d", "--no-build", "--no-deps", service)
            elif displaced.get(key):
                container = "violet-" + service
                status = self.run(["docker", "inspect", "--format", "{{.State.Running}}", container], check=False)
                if status.returncode == 0 and status.stdout.strip() == "true":
                    self.run(["docker", "stop", container])

    def current(self):
        if self.current_path.exists():
            current = json.loads(self.current_path.read_text())
            for component in ("api", "web"):
                if image_id(self.actual_image(component, require_running=not bool(self.args.rollback))) != image_id(self.inspect_image(current[component + "_image"])):
                    raise DeployError(f"Live {component} image differs from recorded release; reconcile before deploying")
            return current
        anchors = {}
        for component in ("api", "web"):
            anchor = self.root / (".current-version-" + component)
            anchors[component] = anchor.read_text().strip() if anchor.exists() else None
        baseline = {"version": "bootstrap-" + uuid.uuid4().hex[:12], "revision": None,
                    "api_image": self.actual_image("api", require_running=not bool(self.args.rollback)),
                    "web_image": self.actual_image("web", require_running=not bool(self.args.rollback)),
                    "component_versions": anchors, "schema_version": self.schema()}
        if anchors["api"] and anchors["api"] == anchors["web"]:
            resolved = self.run(["git", "rev-parse", "--verify", "refs/tags/" + anchors["api"] + "^{commit}"],
                                check=False, cwd=self.args.source_root)
            if resolved.returncode == 0 and REVISION.fullmatch(resolved.stdout.strip()):
                baseline["revision"] = resolved.stdout.strip()
        baseline["component_revisions"] = {name: baseline["revision"] for name in ("api", "web")}
        folder = self.state / "versions" / baseline["version"]
        self.snapshot(folder)
        self.image_override(folder, baseline)
        write_json(folder / "manifest.json", baseline)
        write_json(self.current_path, baseline)
        return baseline

    def fetch(self, url):
        request = Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "violet-deploy-check"})
        with build_opener(ProxyHandler({})).open(request, timeout=15) as response:
            return response.read(), response.headers.get("Content-Type", "")

    def verify(self, manifest):
        components = ("api", "web", "kizuna") if manifest.get("kizuna_image") else ("api", "web")
        for component in components:
            expected = self.inspect_image(manifest[component + "_image"])
            if image_id(self.actual_image(component)) != image_id(expected):
                raise DeployError(f"Wrong {component} image is running")
        base = self.args.site_url.rstrip("/") + "/"
        health, _ = self.fetch(urljoin(base, "api/health"))
        if json.loads(health).get("status") != "ok":
            raise DeployError("Public API health check failed")
        posts, _ = self.fetch(urljoin(base, "api/v1/posts/"))
        posts = json.loads(posts)
        if (not isinstance(posts, dict) or "error" in posts or not isinstance(posts.get("data"), list)
                or not isinstance(posts.get("meta"), dict)
                or not isinstance(posts["meta"].get("pagination"), dict)):
            raise DeployError("Public posts endpoint did not return a successful paginated envelope")
        body, content_type = self.fetch(base)
        parser = Assets()
        parser.feed(body.decode("utf-8"))
        if "text/html" not in content_type or not parser.has_title or not parser.urls:
            raise DeployError("Public SSR page is missing HTML or its asset references")
        own_assets = [urljoin(base, asset) for asset in parser.urls
                      if urlsplit(urljoin(base, asset)).netloc == urlsplit(base).netloc]
        if not own_assets:
            raise DeployError("Public SSR page has no same-origin assets to validate")
        for asset in own_assets:
            content, content_type = self.fetch(asset)
            if not content or "text/html" in content_type:
                raise DeployError("SSR asset returned empty content or HTML")
        if domain := manifest.get("kizuna_domain"):
            self.run(["docker", "exec", "violet-api", "wget", "-q", "-O", "/dev/null", "http://kizuna-local:8449/readyz"])
            well_known, _ = self.fetch(f"https://{domain}/.well-known/kizuna")
            record = json.loads(well_known)
            if record.get("server") != domain or "core.text" not in record.get("capabilities", []):
                raise DeployError("Kizuna discovery returned an unexpected federation domain")
        if manifest.get("mofubot_image"):
            script, content_type = self.fetch(urljoin(base, "mofubot/widget.js"))
            if not script or "javascript" not in content_type:
                raise DeployError("MofuBot chat widget is not reachable through the public site")

    def wait_healthy(self, manifest):
        for attempt in range(self.args.health_attempts):
            try:
                self.verify(manifest)
                return
            except (DeployError, OSError, ValueError) as error:
                if attempt + 1 == self.args.health_attempts:
                    raise DeployError(f"Release verification failed: {error}") from error
                time.sleep(self.args.health_interval)

    def reload_nginx(self, attempts=10, interval=3):
        """nginx 载入配置时就要解析容器名，刚重建的容器可能还查不到，因此等一会儿再试。"""
        for action in (["-t"], ["-s", "reload"]):
            for attempt in range(attempts):
                result = self.run(["docker", "exec", "nginx-proxy", "nginx", *action], check=False)
                if not result.returncode:
                    break
                reason = "; ".join(line.split("[emerg]", 1)[1].strip()
                                   for line in result.stderr.splitlines() if "[emerg]" in line)
                message = f"nginx {' '.join(action)} failed ({result.returncode}): {reason or 'no [emerg] output'}"
                self.log(f"{message} (attempt {attempt + 1}/{attempts})")
                if attempt + 1 == attempts:
                    raise DeployError(message)
                time.sleep(interval)

    def restored_mofubot(self, previous, candidate):
        """新版 MofuBot 启动时会升级自己的数据库，旧版随后拒绝启动，因此新版启动过就继续用它。"""
        old, new = previous.get("mofubot_image"), candidate.get("mofubot_image")
        if not old or not new:
            return old
        result = self.run(["docker", "inspect", "violet-mofubot"], check=False)
        if result.returncode:
            return old
        container = json.loads(result.stdout)[0]
        # 只创建、从未启动的容器，启动时间是零值。
        started = not container["State"]["StartedAt"].startswith("0001-")
        return new if started and image_id(container["Image"]) == image_id(self.inspect_image(new)) else old

    def wait_restored(self, previous):
        """MofuBot 不是站点必需的，恢复时它不可用只给出警告，不把站点留在未完成状态。"""
        site = {**previous, "mofubot_image": None}
        self.wait_healthy(site)
        if not previous.get("mofubot_image"):
            return
        try:
            self.wait_healthy(previous)
        except DeployError as error:
            # 等待期间站点自身也可能出问题，不能当成 MofuBot 的故障放过。
            self.wait_healthy(site)
            print(f"::warning::站点已恢复，但 MofuBot 不可用：{error_summary(error)}", flush=True)

    def export_migrations(self, manifest):
        identifier = image_id(self.inspect_image(manifest["api_image"]))
        folder = self.state / "migrations" / identifier
        if not folder.exists():
            folder.parent.mkdir(parents=True, exist_ok=True)
            container = "violet-migrations-" + uuid.uuid4().hex[:12]
            self.run(["docker", "create", "--name", container, manifest["api_image"]])
            try:
                with tempfile.TemporaryDirectory(dir=folder.parent) as temporary:
                    staging = Path(temporary) / "bundle"
                    staging.mkdir(mode=0o755)
                    self.run(["docker", "cp", container + ":/app/migrations/.", str(staging)])
                    migrations = list(staging.glob("*.up.sql"))
                    if not migrations or any(path.is_symlink() for path in staging.rglob("*")):
                        raise DeployError("API migration bundle is empty or contains symlinks")
                    for path in staging.rglob("*"):
                        os.chmod(path, 0o755 if path.is_dir() else 0o644)
                    os.rename(staging, folder)
            finally:
                self.run(["docker", "rm", "-f", container])
        return str(folder)

    def validate_migration_bundle(self, manifest):
        bundle = manifest.get("migration_bundle")
        if not bundle:
            return
        folder = Path(bundle)
        if not folder.is_relative_to(self.state / "migrations") or not folder.is_dir():
            raise DeployError("Migration compatibility bundle is missing or outside release storage")
        versions = []
        for path in folder.iterdir():
            match = re.fullmatch(r"(\d+)_.+\.up\.sql", path.name)
            if match:
                if path.is_symlink() or not path.is_file():
                    raise DeployError("Invalid migration compatibility bundle")
                versions.append(int(match.group(1)))
        if not versions or max(versions) != self.schema():
            raise DeployError("Migration bundle must exactly match the clean database version before restarting API")

    def stage_assets(self, manifest):
        container = "violet-assets-" + uuid.uuid4().hex[:12]
        self.run(["docker", "create", "--name", container, manifest["web_image"]])
        try:
            with tempfile.TemporaryDirectory(dir=self.state) as directory:
                self.run(["docker", "cp", container + ":/app/dist/client/.", directory])
                for source in Path(directory).rglob("*"):
                    if source.is_symlink():
                        raise DeployError("Static asset bundle contains a symlink")
                    if source.is_file():
                        destination = self.args.assets_dir / source.relative_to(directory)
                        destination.parent.mkdir(parents=True, exist_ok=True)
                        # Rename each file atomically; old hashed chunks remain available to open tabs.
                        fd, temporary = tempfile.mkstemp(dir=destination.parent, prefix=".asset-")
                        os.close(fd)
                        try:
                            shutil.copyfile(source, temporary)
                            os.chmod(temporary, 0o644)
                            os.replace(temporary, destination)
                        finally:
                            if os.path.exists(temporary):
                                os.unlink(temporary)
        finally:
            self.run(["docker", "rm", "-f", container])

    def install_config(self, folder):
        for filename in (*COMPOSE_FILES, ".release-images.json"):
            atomic_write(self.root / filename, (folder / filename).read_text())
        nginx = json.loads((folder / "nginx.json").read_text())["content"]
        if nginx is None:
            self.args.nginx_config.unlink(missing_ok=True)
        else:
            atomic_write(self.args.nginx_config, nginx)
            os.chmod(self.args.nginx_config, 0o644)

    def output(self, status):
        print(f"Deployment status: {status}", flush=True)
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
                stream.write(f"status={status}\n")
        if os.environ.get("GITHUB_STEP_SUMMARY") and self.current_path.exists():
            current = json.loads(self.current_path.read_text())
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
                stream.write(f"\nDeployment: **{status}**\n\n")
                for key in ("version", "revision", "api_image", "web_image", "schema_version"):
                    stream.write(f"- {key}: `{current.get(key, 'unknown')}`\n")

    def execute(self):
        self.state.mkdir(parents=True, exist_ok=True)
        with open(self.state / "deploy.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.paused_path.exists() and not self.args.rollback and not self.args.resume:
                raise DeployError("Deployment is paused after a manual rollback; use --resume with --manifest to continue")
            if self.pending_path.exists():
                pending = json.loads(self.pending_path.read_text())
                current = json.loads(self.current_path.read_text()) if self.current_path.exists() else {}
                if current.get("transaction") == pending.get("transaction"):
                    self.pending_path.unlink()
                else:
                    raise DeployError("Unfinished deployment recorded in .releases/pending.json; reconcile production before retrying")
            return self.transaction()

    def transaction(self):
        previous = self.current()
        rollback = self.args.rollback
        if rollback:
            if self.args.component != "both":
                raise DeployError("Rollback restores a complete release; --component must be both")
            if not VERSION.fullmatch(rollback):
                raise DeployError("Invalid rollback version")
            source = self.state / "versions" / rollback
            candidate = json.loads((source / "manifest.json").read_text())
            if self.schema_path.exists():
                schema = json.loads(self.schema_path.read_text())
                candidate["migration_bundle"] = schema["bundle"]
        else:
            candidate = json.loads(self.args.manifest.read_text())
            if not VERSION.fullmatch(candidate.get("version", "")) or not REVISION.fullmatch(candidate.get("revision", "")):
                raise DeployError("Manifest needs a safe version and full commit SHA")
            for component in ("api", "web"):
                if not re.fullmatch(r"ghcr\.io/vod-studio/violet-" + component + r"@sha256:[a-f0-9]{64}", candidate.get(component + "_image", "")):
                    raise DeployError(f"Manifest {component} image must be a GHCR digest")
            source_revision = self.run(["git", "rev-parse", "--verify", "HEAD"], cwd=self.args.source_root).stdout.strip()
            if source_revision != candidate["revision"]:
                raise DeployError("Source checkout HEAD does not match the candidate revision")
            config_paths = [str(SOURCE_COMPOSE_DIR / name) for name in COMPOSE_FILES] + ["deploy/nginx/xunrua.top"]
            self.run(["git", "ls-files", "--error-unmatch", "--", *config_paths], cwd=self.args.source_root)
            clean = self.run(["git", "diff", "--quiet", "HEAD", "--", *config_paths],
                             cwd=self.args.source_root, check=False)
            if clean.returncode != 0:
                raise DeployError("Source deployment configuration differs from its committed revision")
            current_revision = previous.get("revision")
            if current_revision and current_revision != candidate["revision"]:
                older = self.run(["git", "merge-base", "--is-ancestor", candidate["revision"], current_revision],
                                 cwd=self.args.source_root, check=False)
                if older.returncode == 0:
                    for component in ("api", "web"):
                        if self.args.component not in ("both", component):
                            continue
                        deployed_revision = previous.get("component_revisions", {}).get(component, current_revision)
                        included = self.run(["git", "merge-base", "--is-ancestor", candidate["revision"], deployed_revision],
                                            cwd=self.args.source_root, check=False) if deployed_revision else None
                        if included is None or included.returncode != 0:
                            raise DeployError("Newer configuration is deployed but a selected component is older; deploy a fresh complete release")
                    self.output("superseded")
                    return
                if older.returncode != 1:
                    raise DeployError("Cannot determine release ancestry")
                forward = self.run(["git", "merge-base", "--is-ancestor", current_revision, candidate["revision"]],
                                   cwd=self.args.source_root, check=False)
                if forward.returncode != 0:
                    raise DeployError("Candidate is not a descendant of production; use an explicit rollback")
            candidate["component_versions"] = dict(previous.get("component_versions", {}))
            candidate["component_revisions"] = dict(previous.get("component_revisions", {
                name: previous.get("revision") for name in ("api", "web")
            }))
            for component in ("api", "web"):
                if self.args.component in ("both", component):
                    candidate["component_versions"][component] = candidate["version"]
                    candidate["component_revisions"][component] = candidate["revision"]
                else:
                    candidate[component + "_image"] = previous[component + "_image"]
            source = self.args.source_root
            candidate["kizuna_domain"] = (
                previous.get("kizuna_domain") if self.args.component == "web" else os.environ.get("KIZUNA_DOMAIN", "").strip()
            ) or None
            image = previous.get("kizuna_image") if self.args.component == "web" else os.environ.get("KIZUNA_IMAGE", "").strip()
            candidate["kizuna_image"] = (image or None) if candidate["kizuna_domain"] else None
        if candidate.get("kizuna_image") and not KIZUNA_IMAGE.fullmatch(candidate["kizuna_image"]):
            raise DeployError("KIZUNA_IMAGE must be a GHCR digest")
        transaction = uuid.uuid4().hex
        self.log(
            f"Starting {'rollback' if rollback else 'deploy'} transaction {transaction[:12]} "
            f"for {candidate['version']} (component={self.args.component})"
        )
        candidate["transaction"] = transaction
        candidate["api_deployed_at"] = previous.get("api_deployed_at")
        workspace = self.state / "transactions" / transaction
        old_config = workspace / "previous"
        new_config = workspace / "candidate"
        self.snapshot(old_config)
        self.image_override(old_config, previous)
        write_json(old_config / "manifest.json", previous)
        new_config.mkdir(parents=True)
        for filename in COMPOSE_FILES:
            compose_source = source / filename if rollback else source / SOURCE_COMPOSE_DIR / filename
            shutil.copyfile(compose_source, new_config / filename)
        mofubot_image, updater_image, touch_mofubot = self.mofubot_plan(
            previous, source, new_config / COMPOSE_FILES[0], rollback
        )
        candidate["mofubot_image"] = mofubot_image
        candidate["mofubot_updater_image"] = updater_image
        nginx_source = source / "nginx.json" if rollback else source / "deploy/nginx/xunrua.top"
        nginx = json.loads(nginx_source.read_text()) if rollback else {"content": nginx_source.read_text()}
        if domain := candidate.get("kizuna_domain"):
            if not rollback:
                self.prepare_kizuna_config(domain)
                nginx["content"] += "\n" + (source / "deploy/nginx/kizuna.conf").read_text()
        nginx["content"] = nginx["content"].split(MOFUBOT_NGINX_MARK)[0]
        snippet = ""
        if rollback:
            # MofuBot 有自己的版本与数据库，不随站点回滚；目标版本还不支持它时停用。
            live = (json.loads((old_config / "nginx.json").read_text())["content"] or "").split(MOFUBOT_NGINX_MARK)
            snippet = live[1] if len(live) > 1 else ""
        elif candidate.get("mofubot_image"):
            self.prepare_mofubot(candidate["mofubot_image"], candidate.get("mofubot_updater_image"))
            snippet = (source / "deploy/nginx/mofubot.conf").read_text()
        self.image_override(new_config, candidate)
        if candidate.get("mofubot_image"):
            nginx["content"] += MOFUBOT_NGINX_MARK + snippet
        write_json(new_config / "nginx.json", nginx)
        candidate["cover_image"] = self.cover_image(candidate, previous, new_config / COMPOSE_FILES[0], rollback)
        self.log("Validating compose configuration")
        self.compose(candidate, "config", "--quiet", config_root=new_config)
        for component in ("api", "web"):
            image = candidate[component + "_image"]
            if not rollback and DIGEST.fullmatch(image):
                self.pull_image(image)
            else:
                self.inspect_image(image)
        if not rollback and touch_mofubot and candidate.get("mofubot_image"):
            self.pull_image(candidate["mofubot_image"])
        if (not rollback and self.args.component != "web" and candidate.get("mofubot_updater_image")
                and (not touch_mofubot or candidate["mofubot_updater_image"] != candidate.get("mofubot_image"))):
            self.pull_image(candidate["mofubot_updater_image"])
        if not rollback and candidate["cover_image"] != previous.get("cover_image") and candidate["cover_image"]:
            candidate["cover_image"] = self.pull_cover(candidate["cover_image"], previous.get("cover_image"))
        archive = self.state / "versions" / candidate["version"]
        if archive.exists():
            recorded = json.loads((archive / "manifest.json").read_text())
            if any(recorded.get(key) != candidate.get(key)
                   for key in ("revision", "api_image", "web_image", "kizuna_domain", "kizuna_image")):
                raise DeployError("Version already identifies a different release")
        self.initialize_kizuna(candidate, new_config, pull=not rollback)
        if not rollback and self.args.component in ("both", "api"):
            candidate["migration_bundle"] = self.export_migrations(candidate)
        elif self.schema_path.exists():
            candidate["migration_bundle"] = json.loads(self.schema_path.read_text())["bundle"]
        self.image_override(new_config, candidate)
        if rollback:
            candidate["schema_version"] = self.schema()
            self.validate_migration_bundle(candidate)
            write_json(self.paused_path, {"reason": "manual_rollback", "rollback": rollback,
                                          "transaction": transaction})
        pending = {"transaction": transaction, "previous": str(old_config), "candidate": candidate,
                   "phase": "migration" if not rollback else "preparing"}
        write_json(self.pending_path, pending)
        switched = False
        migration_completed = False
        try:
            if not rollback and self.args.component in ("both", "api"):
                self.log("Running database migrations")
                self.compose(candidate, "run", "--rm", "--no-deps", "--entrypoint", "/migrate", "api", "up", config_root=new_config)
            candidate["schema_version"] = self.schema()
            self.validate_migration_bundle(candidate)
            migration_completed = not rollback and candidate["schema_version"] > previous["schema_version"]
            if migration_completed:
                previous["migration_bundle"] = candidate["migration_bundle"]
            if not rollback and self.args.component in ("both", "api"):
                write_json(self.schema_path, {"version": candidate["schema_version"], "bundle": candidate["migration_bundle"]})
            if self.schema_path.exists():
                previous["migration_bundle"] = json.loads(self.schema_path.read_text())["bundle"]
                self.image_override(old_config, previous)
                write_json(old_config / "manifest.json", previous)
            pending["phase"] = "preparing"
            write_json(self.pending_path, pending)
            self.log("Staging static assets")
            self.stage_assets(candidate)
            if candidate["api_image"] != previous["api_image"]:
                candidate["api_deployed_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                self.image_override(new_config, candidate)
            pending["phase"] = "switching"
            write_json(self.pending_path, pending)
            switched = True
            self.log("Switching containers and reloading nginx")
            self.install_config(new_config)
            self.switch_containers(candidate, previous, update_mofubot=touch_mofubot)
            self.reload_nginx()
            self.log("Verifying public release health")
            self.wait_healthy(candidate)
            write_json(new_config / "manifest.json", candidate)
            if not archive.exists():
                archive.parent.mkdir(parents=True, exist_ok=True)
                os.rename(new_config, archive)
            write_json(self.current_path, candidate)
            self.pending_path.unlink()
        except BaseException as error:
            if switched or migration_completed:
                self.log(f"Deployment failed ({error_summary(error)}); restoring previous release {previous['version']}")
                # A second cancellation must not interrupt restoration of the previous release.
                with ignore_termination():
                    try:
                        self.validate_migration_bundle(previous)
                        self.image_override(old_config, previous)
                        self.install_config(old_config)
                        self.stage_assets(previous)
                        if touch_mofubot:
                            previous["mofubot_image"] = self.restored_mofubot(previous, candidate)
                        self.switch_containers(previous, candidate, update_mofubot=touch_mofubot)
                        self.reload_nginx()
                        self.wait_restored(previous)
                        previous["schema_version"] = self.schema()
                        if previous.get("migration_bundle"):
                            write_json(self.schema_path, {"version": previous["schema_version"], "bundle": previous["migration_bundle"]})
                        write_json(self.current_path, previous)
                        self.pending_path.unlink()
                        self.output("rolled_back")
                    except BaseException as recovery_error:
                        raise DeployError(
                            f"Deploy failed: {error_summary(error)}; restoration failed: "
                            f"{error_summary(recovery_error)}; pending record retained"
                        ) from error
            elif pending["phase"] != "migration":
                self.pending_path.unlink()
            # A failed or interrupted migration requires inspection; never restart old services.
            raise
        if self.args.resume:
            self.paused_path.unlink(missing_ok=True)
        self.output("rolled_back" if rollback else "deployed")


@contextlib.contextmanager
def ignore_termination():
    original = {sig: signal.signal(sig, signal.SIG_IGN) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        yield
    finally:
        for sig, handler in original.items():
            signal.signal(sig, handler)


def arguments(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--manifest", type=Path)
    mode.add_argument("--rollback")
    parser.add_argument("--resume", action="store_true", help="Resume forward deployment after a manual rollback")
    parser.add_argument("--source-root", type=Path, default=Path.cwd())
    parser.add_argument("--component", choices=("both", "api", "web"), default="both")
    parser.add_argument("--deploy-dir", type=Path, default=Path("/root/docker/violet"))
    parser.add_argument("--nginx-config", type=Path, default=Path("/root/docker/nginx-proxy/vhost.d/xunrua.top"))
    parser.add_argument("--assets-dir", type=Path, default=Path("/root/docker/nginx-proxy/violet-client"))
    parser.add_argument("--site-url", default="https://xunrua.top")
    parser.add_argument("--health-attempts", type=int, default=15)
    parser.add_argument("--health-interval", type=float, default=6)
    parser.add_argument("--pull-attempts", type=int, default=5)
    parser.add_argument("--pull-timeout", type=int, default=300)
    result = parser.parse_args(argv)
    if result.resume and result.rollback is not None:
        parser.error("--resume requires --manifest and cannot be combined with --rollback")
    if result.rollback is not None:
        if not VERSION.fullmatch(result.rollback):
            parser.error("Invalid rollback version")
        if result.component != "both":
            parser.error("Rollback restores a complete release; --component must be both")
    if result.health_attempts < 1 or result.health_interval < 0:
        parser.error("Health attempts must be positive and interval nonnegative")
    if result.pull_attempts < 1 or result.pull_timeout < 1:
        parser.error("Pull attempts and pull timeout must be positive")
    result.source_root = result.source_root.resolve()
    return result


def main():
    def interrupted(signum, _frame):
        raise InterruptedError(f"Deployment interrupted by signal {signum}")
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, interrupted)
    try:
        Deployment(arguments()).execute()
    except (DeployError, OSError, ValueError, subprocess.SubprocessError) as error:
        print(f"::error::{error_summary(error)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
