"""Exercise transaction failures without a daemon or production network."""

import hashlib
import importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest
from unittest import mock
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

SPEC = importlib.util.spec_from_file_location("deploy_release", Path(__file__).parents[1] / "deploy" / "deploy-release.py")
DEPLOY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEPLOY)
OLD_REVISION = "a" * 40
NEW_REVISION = "b" * 40


def digest(component, char):
    return f"ghcr.io/vod-studio/violet-{component}@sha256:{char * 64}"


class FakeDeployment(DEPLOY.Deployment):
    def __init__(self, args):
        super().__init__(args)
        self.live = {"api": "sha256:" + "1" * 64, "web": "sha256:" + "2" * 64}
        self.commands = []
        self.up_count = 0
        self.migrate_count = 0
        self.fail_migration = False
        self.fail_switch = False
        self.fail_verify = False
        self.wrong_image = False
        self.fail_reload = False
        self.superseded = False
        self.schema_version = 10
        self.outputs = []
        self.broken_mofubot = False
        self.mofubot_images = []
        self.mofubot_container = None
        self.fail_mofubot = None
        self.stopped = set()
        self.source_revision = None
        self.dirty_source = False
        self.logs = []

    def log(self, message):
        self.logs.append(message)

    def actual_image(self, component, require_running=True):
        if require_running and component in self.stopped:
            raise DEPLOY.DeployError(f"Existing {component} container is not running")
        return self.live[component]

    def inspect_image(self, name):
        return "sha256:" + name.rsplit("sha256:", 1)[-1]

    def schema(self):
        return self.schema_version

    def output(self, status):
        self.outputs.append(status)

    def run(self, command, **kwargs):
        self.commands.append(command)
        if command[:3] == ["git", "rev-parse", "--verify"]:
            revision = (self.source_revision or json.loads(self.args.manifest.read_text())["revision"]) if command[-1] == "HEAD" else OLD_REVISION
            return subprocess.CompletedProcess(command, 0, revision + "\n", "")
        if command[:3] == ["git", "diff", "--quiet"]:
            return subprocess.CompletedProcess(command, int(self.dirty_source), "", "")
        if command[:3] == ["git", "merge-base", "--is-ancestor"]:
            code = 0 if self.superseded or command[3] == OLD_REVISION else 1
            return subprocess.CompletedProcess(command, code, "", "")
        if command == ["docker", "inspect", "violet-mofubot"]:
            found = self.mofubot_container
            return subprocess.CompletedProcess(command, int(not found), json.dumps([found] if found else []), "")
        if command[:3] == ["docker", "inspect", "--format"] and len(command) == 5:
            container = command[4]
            running = (
                (container == "violet-mofubot" and bool(self.mofubot_container) and self.mofubot_container["State"].get("Running", True))
                or (container == "violet-mofubot-updater" and bool(getattr(self, "updater_running", False)))
            )
            return subprocess.CompletedProcess(command, 0 if running else 1, "true\n" if running else "false\n", "")
        if command[:2] == ["docker", "cp"]:
            if ":/app/migrations/" in command[2]:
                (Path(command[-1]) / "11_new.up.sql").write_text("SELECT 1;")
            else:
                target = Path(command[-1]) / "assets"
                target.mkdir()
                (target / "new-hash.js").write_text("javascript")
        return subprocess.CompletedProcess(command, 0, "", "")

    def compose(self, manifest, *arguments, **kwargs):
        self.commands.append(["compose", *arguments])
        if arguments[0] == "run" and "/migrate" in arguments:
            self.migrate_count += 1
            if self.fail_migration:
                raise DEPLOY.DeployError("migration failure")
            self.schema_version = max(self.schema_version, 11)
        if arguments[0] == "up" and arguments[-1] == "kizuna" and manifest.get("kizuna_image"):
            self.live["kizuna"] = self.inspect_image(manifest["kizuna_image"])
        if arguments[0] == "up" and arguments[-1] == "mofubot":
            self.mofubot_images.append(manifest["mofubot_image"])
            failure, self.fail_mofubot = self.fail_mofubot, None
            started = "0001-01-01T00:00:00Z" if failure == "created" else "2026-12-25T00:34:19Z"
            if failure != "missing":
                self.mofubot_container = {"Image": self.inspect_image(manifest["mofubot_image"]),
                                          "State": {"StartedAt": started, "Running": failure != "created"}}
            if failure:
                raise DEPLOY.DeployError("mofubot switch failure")
        if arguments[0] == "up" and arguments[-1] == "mofubot-updater":
            self.updater_images = getattr(self, "updater_images", [])
            self.updater_images.append(manifest["mofubot_updater_image"])
            self.updater_running = True
        if arguments[0] == "up" and "api" in arguments:
            self.stopped.clear()
            self.up_count += 1
            self.live["api"] = self.inspect_image(manifest["api_image"])
            if self.fail_switch and self.up_count == 1:
                raise DEPLOY.DeployError("web switch failure after API succeeded")
            if not self.wrong_image or self.up_count > 1:
                self.live["web"] = self.inspect_image(manifest["web_image"])

    def reload_nginx(self):
        if self.fail_reload and self.up_count == 1:
            raise DEPLOY.DeployError("nginx reload failed")

    def fetch(self, url):
        if url == "https://federation.example/.well-known/kizuna":
            return b'{"server":"federation.example","capabilities":["core.text"]}', "application/json"
        if self.fail_verify and self.up_count == 1:
            raise OSError("public ingress failure")
        if url.endswith("api/health"):
            return b'{"status":"ok"}', "application/json"
        if url.endswith("api/v1/posts/"):
            return b'{"data":[],"meta":{"pagination":{"limit":20}}}', "application/json"
        if url.endswith("mofubot/widget.js"):
            return b"widget", "text/html" if self.broken_mofubot and self.up_count == 1 else "text/javascript"
        if url.endswith(".js"):
            return b"javascript", "application/javascript"
        return b'<html><title>violet</title><script src="/assets/new-hash.js"></script></html>', "text/html"


class SiteFetchRouting(unittest.TestCase):
    def serve(self, status, body, requests):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append(self.path)
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, _format, *_args):
                pass

        # The server name is unused; avoid host reverse-DNS latency in this loopback fixture.
        with mock.patch("http.server.socket.getfqdn", return_value="localhost"):
            server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        worker.start()
        def close():
            server.shutdown()
            worker.join(timeout=2)
            server.server_close()
        self.addCleanup(close)
        return f"http://127.0.0.1:{server.server_port}"

    def test_site_fetch_ignores_registry_proxy_without_changing_pull_environment(self):
        origin_requests = []
        proxy_requests = []
        origin = self.serve(200, b'{"status":"ok"}', origin_requests)
        proxy = self.serve(502, b'{"error":"registry proxy unavailable"}', proxy_requests)
        proxy_environment = {
            "HTTP_PROXY": proxy, "HTTPS_PROXY": proxy,
            "http_proxy": proxy, "https_proxy": proxy,
            "NO_PROXY": "", "no_proxy": "",
        }
        with tempfile.TemporaryDirectory() as directory:
            deployment = DEPLOY.Deployment(DEPLOY.arguments([
                "--manifest", str(Path(directory) / "candidate.json"),
                "--deploy-dir", directory,
            ]))
            with mock.patch.dict(os.environ, proxy_environment, clear=True), mock.patch("urllib.request._opener", None):
                # A control request proves that this environment routes ordinary urllib requests through the broken proxy.
                with self.assertRaises(HTTPError) as control:
                    urlopen(origin + "/control", timeout=2)
                self.assertEqual(control.exception.code, 502)
                control.exception.close()
                environment_before = dict(os.environ)
                result = None
                fetch_error = None
                try:
                    result = deployment.fetch(origin + "/api/health")
                except (OSError, URLError) as error:
                    fetch_error = error
                    if hasattr(error, "close"):
                        error.close()

                pull_environment = {}
                def record_pull(command, **kwargs):
                    pull_environment.update(os.environ if kwargs.get("env") is None else kwargs["env"])
                    return subprocess.CompletedProcess(command, 0, "", "")
                with mock.patch.object(DEPLOY.subprocess, "run", side_effect=record_pull) as run:
                    deployment.pull_image(digest("api", "3"))
                    self.assertEqual(run.call_args.args[0], ["docker", "pull", digest("api", "3")])
                self.assertEqual(dict(os.environ), environment_before)
                self.assertEqual(pull_environment, proxy_environment)
                self.assertIsNone(fetch_error, f"Site verification depended on the registry proxy: {fetch_error}")
                self.assertEqual(result, (b'{"status":"ok"}', "application/json"))
                self.assertEqual(origin_requests, ["/api/health"])
                self.assertEqual(proxy_requests, [origin + "/control"])


class Arguments(unittest.TestCase):
    def test_invalid_resume_and_rollback_arguments_are_rejected(self):
        invalid = (
            ["--resume"],
            ["--rollback", "v1.0.0", "--resume"],
            ["--manifest", "candidate.json", "--rollback", "v1.0.0", "--resume"],
            ["--rollback", "v1.0.0", "--component", "api"],
            ["--rollback", "v1.0.0", "--component", "web"],
            ["--rollback", "../v1.0.0"],
            ["--rollback", ""],
            ["--manifest", "candidate.json", "--pull-attempts", "0"],
            ["--manifest", "candidate.json", "--pull-timeout", "0"],
        )
        for argv in invalid:
            with self.subTest(argv=argv), mock.patch("sys.stderr"):
                with self.assertRaises(SystemExit) as failure:
                    DEPLOY.arguments(argv)
                self.assertEqual(failure.exception.code, 2)


class Transactions(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.production = self.root / "production"
        self.source = self.root / "source"
        self.production.mkdir()
        (self.source / "deploy/nginx").mkdir(parents=True)
        (self.source / DEPLOY.SOURCE_COMPOSE_DIR).mkdir(parents=True)
        (self.source / "deploy/nginx/xunrua.top").write_text("new nginx")
        for filename in DEPLOY.COMPOSE_FILES:
            (self.production / filename).write_text("old " + filename)
            (self.source / DEPLOY.SOURCE_COMPOSE_DIR / filename).write_text("new " + filename)
        (self.production / ".env").write_text("secret=keep")
        (self.production / ".current-version-api").write_text("v1.0.0")
        (self.production / ".current-version-web").write_text("v1.0.0")
        self.nginx = self.root / "nginx.conf"
        self.nginx.write_text("old nginx")
        self.assets = self.root / "assets"
        self.assets.mkdir()
        (self.assets / "old-hash.js").write_text("old javascript")
        self.candidate = {"version": "v1.1.0", "revision": NEW_REVISION,
                          "api_image": digest("api", "3"), "web_image": digest("web", "4")}
        self.manifest = self.root / "candidate.json"
        DEPLOY.write_json(self.manifest, self.candidate)
        self.args = DEPLOY.arguments([
            "--manifest", str(self.manifest), "--source-root", str(self.source),
            "--deploy-dir", str(self.production), "--nginx-config", str(self.nginx),
            "--assets-dir", str(self.assets), "--health-attempts", "1", "--health-interval", "0",
        ])
        self.deployment = FakeDeployment(self.args)

    def current(self):
        return json.loads(self.deployment.current_path.read_text())

    def test_kizuna_initializes_with_the_api_release(self):
        snippet = self.source / "deploy/nginx/kizuna.conf"
        snippet.write_text("kizuna nginx")
        with mock.patch.dict(os.environ, {"KIZUNA_DOMAIN": "federation.example"}):
            self.deployment.execute()

        current = self.current()
        self.assertEqual(current["kizuna_domain"], "federation.example")
        self.assertIn("kizuna nginx", self.nginx.read_text())
        state = self.deployment.state / "kizuna"
        secret = (state / "adapter-secret").read_text()
        self.assertGreaterEqual(len(secret.strip()), 32)
        self.assertNotIn(secret.strip(), self.deployment.images_file.read_text())
        self.deployment.prepare_kizuna_config("federation.example")
        self.assertEqual((state / "adapter-secret").read_text(), secret)
        config_data = json.loads((state / "config.json").read_text())
        self.assertIn("video/mp4", config_data["media"]["allowed_mime"])
        self.assertIn("video/webm", config_data["media"]["allowed_mime"])
        self.assertIn("video/quicktime", config_data["media"]["allowed_mime"])
        self.assertIn("application/octet-stream", config_data["media"]["allowed_mime"])
        self.assertEqual(config_data["media"]["max_file_bytes"], 52428800)
        self.assertEqual(config_data["media"]["cache_dir"], "/var/lib/kizuna/media-cache")
        self.assertEqual(config_data["tuning"]["profile_refresh_ttl"], "6h")
        # 模拟旧版无 media/tuning 段配置，再次执行应幂等补齐视频媒体与资料刷新配置
        config_data.pop("media", None)
        config_data.pop("tuning", None)
        (state / "config.json").write_text(json.dumps(config_data))
        self.deployment.prepare_kizuna_config("federation.example")
        upgraded = json.loads((state / "config.json").read_text())
        self.assertIn("video/mp4", upgraded["media"]["allowed_mime"])
        self.assertIn("video/quicktime", upgraded["media"]["allowed_mime"])
        self.assertIn("audio/mpeg", upgraded["media"]["allowed_mime"])
        self.assertIn("application/octet-stream", upgraded["media"]["allowed_mime"])
        self.assertEqual(upgraded["media"]["max_file_bytes"], 52428800)
        self.assertEqual(upgraded["media"]["cache_dir"], "/var/lib/kizuna/media-cache")
        self.assertEqual(upgraded["tuning"]["profile_refresh_ttl"], "6h")
        with self.assertRaises(DEPLOY.DeployError):
            self.deployment.prepare_kizuna_config("another.example")

        commands = self.deployment.commands
        started = ["compose", "up", "-d", "--no-build", "--no-deps", "kizuna"]
        volume = ["compose", "run", "--rm", "--no-deps", "kizuna-volume-init"]
        self.assertLess(commands.index(volume), commands.index(started))
        self.assertIn(["compose", "pull", "kizuna"], commands)

    def test_kizuna_image_is_pinned_with_the_api_and_preserved_on_web_release(self):
        (self.source / "deploy/nginx/kizuna.conf").write_text("kizuna nginx")
        image = "ghcr.io/vod-studio/kizuna@sha256:" + "f" * 64
        with mock.patch.dict(os.environ, {"KIZUNA_DOMAIN": "federation.example", "KIZUNA_IMAGE": image}):
            self.deployment.execute()
        self.assertEqual(self.current()["kizuna_image"], image)
        override = json.loads(self.deployment.images_file.read_text())["services"]["kizuna"]
        self.assertEqual(override["image"], image)
        self.assertIn("violet.kizuna.config-sha256", override["labels"])

        self.args.component = "web"
        DEPLOY.write_json(self.manifest, {**self.candidate, "version": "v1.2.0"})
        with mock.patch.dict(os.environ, {"KIZUNA_IMAGE": image.replace("f" * 64, "a" * 64)}):
            self.deployment.execute()
        self.assertEqual(self.current()["kizuna_image"], image)
        self.deployment.live["kizuna"] = "sha256:" + "0" * 64
        with self.assertRaisesRegex(DEPLOY.DeployError, "Wrong kizuna image"):
            self.deployment.verify(self.current())

    def test_kizuna_rejects_tags_and_other_registries_before_migration(self):
        for image in ("ghcr.io/vod-studio/kizuna:latest", "registry.example/kizuna@sha256:" + "f" * 64):
            with self.subTest(image=image), mock.patch.dict(os.environ, {
                "KIZUNA_DOMAIN": "federation.example", "KIZUNA_IMAGE": image,
            }), self.assertRaisesRegex(DEPLOY.DeployError, "KIZUNA_IMAGE"):
                self.deployment.execute()
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_kizuna_config_change_recreates_the_sidecar(self):
        (self.source / "deploy/nginx/kizuna.conf").write_text("kizuna nginx")
        config = self.deployment.state / "kizuna/config.json"

        def installed_digest():
            services = json.loads(self.deployment.images_file.read_text())["services"]
            return services["kizuna"]["labels"]["violet.kizuna.config-sha256"]

        with mock.patch.dict(os.environ, {"KIZUNA_DOMAIN": "federation.example"}):
            self.deployment.execute()
            first = installed_digest()
            self.assertEqual(first, hashlib.sha256(config.read_bytes()).hexdigest())

            # 配置不变时摘要稳定，不无故重建；存量配置被补齐后摘要跟随最终内容变化。
            self.deployment.image_override(self.production, self.current())
            self.assertEqual(installed_digest(), first)
            stale = json.loads(config.read_text())
            stale["media"]["allowed_mime"] = ["image/png"]
            config.write_text(json.dumps(stale))
            before = hashlib.sha256(config.read_bytes()).hexdigest()
            DEPLOY.write_json(self.manifest, {**self.candidate, "version": "v1.2.0"})
            self.deployment.execute()
        self.assertIn("audio/ogg", json.loads(config.read_text())["media"]["allowed_mime"])
        self.assertEqual(installed_digest(), hashlib.sha256(config.read_bytes()).hexdigest())
        self.assertNotEqual(installed_digest(), before)

    def test_kizuna_pull_is_retried(self):
        (self.source / "deploy/nginx/kizuna.conf").write_text("kizuna nginx")
        compose, failures = self.deployment.compose, [DEPLOY.DeployError("network"), subprocess.TimeoutExpired("docker", 1)]

        def flaky(manifest, *arguments, **kwargs):
            compose(manifest, *arguments, **kwargs)
            if arguments == ("pull", "kizuna") and failures:
                raise failures.pop()

        with mock.patch.dict(os.environ, {"KIZUNA_DOMAIN": "federation.example"}), \
                mock.patch.object(self.deployment, "compose", flaky), mock.patch.object(DEPLOY.time, "sleep"):
            self.deployment.execute()
        self.assertEqual(self.deployment.commands.count(["compose", "pull", "kizuna"]), 3)
        self.assertEqual(self.current()["version"], "v1.1.0")

    MOFUBOT = "ghcr.io/vod-studio/mofubot@sha256:"
    MOFUBOT_UP = ["compose", "up", "-d", "--no-build", "--no-deps", "mofubot"]

    def deploy_mofubot(self, digit="a"):
        (self.source / "deploy/nginx/mofubot.conf").write_text("mofubot nginx")
        compose = self.source / DEPLOY.SOURCE_COMPOSE_DIR / DEPLOY.COMPOSE_FILES[0]
        compose.write_text("new container_name: violet-mofubot")
        with mock.patch.dict(os.environ, {"MOFUBOT_IMAGE": self.MOFUBOT + digit * 64}):
            self.deployment.execute()

    def test_mofubot_starts_with_generated_secrets(self):
        self.deploy_mofubot()
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "a" * 64)
        self.assertIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertEqual(self.nginx.read_text().count("mofubot nginx"), 1)
        services = json.loads(self.deployment.images_file.read_text())["services"]
        self.assertEqual(services["api"]["environment"]["MOFUBOT_URL"], "http://mofubot:8787")
        self.assertIn("VIOLET_MOFUBOT_ADMIN_TOKEN", services["api"]["environment"]["MOFUBOT_ADMIN_TOKEN"])
        for name in DEPLOY.MOFUBOT_SECRETS:
            path = self.deployment.state / "mofubot" / name
            self.assertEqual(path.stat().st_mode & 0o077, 0)
            self.assertEqual(len(path.read_text().strip()), 64)
            self.assertNotIn(path.read_text().strip(), self.deployment.images_file.read_text())

    def test_mofubot_updates_without_a_new_site_version(self):
        self.deploy_mofubot()
        key = (self.deployment.state / "mofubot/site-key").read_text()
        self.restart_deployment()
        self.deploy_mofubot("b")
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "b" * 64)
        self.assertEqual((self.deployment.state / "mofubot/site-key").read_text(), key)
        self.assertEqual(self.nginx.read_text().count("mofubot nginx"), 1)

    def test_mofubot_keeps_running_until_it_is_turned_off(self):
        self.deploy_mofubot()
        for image, expected in (("", self.MOFUBOT + "a" * 64), ("off", None)):
            self.restart_deployment()
            with mock.patch.dict(os.environ, {"MOFUBOT_IMAGE": image}):
                self.deployment.execute()
            self.assertEqual(self.current()["mofubot_image"], expected)
            self.assertEqual("mofubot nginx" in self.nginx.read_text(), expected is not None)

    def test_mofubot_requires_an_immutable_image(self):
        with mock.patch.dict(os.environ, {"MOFUBOT_IMAGE": "ghcr.io/vod-studio/mofubot:latest"}):
            with self.assertRaises(DEPLOY.DeployError):
                self.deployment.execute()
        self.assertEqual(self.nginx.read_text(), "old nginx")

    def test_unreachable_mofubot_restores_the_previous_release(self):
        self.deployment.broken_mofubot = True
        with self.assertRaises(DEPLOY.DeployError):
            self.deploy_mofubot()
        self.assertEqual(self.nginx.read_text(), "old nginx")
        self.assertIsNone(self.current().get("mofubot_image"))

    def test_restoration_keeps_the_mofubot_that_upgraded_its_database(self):
        self.deploy_mofubot()
        self.restart_deployment()
        self.deployment.fail_reload = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "nginx reload"):
            self.deploy_mofubot("b")
        self.assertEqual(self.deployment.mofubot_images, [self.MOFUBOT + "b" * 64] * 2)
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "b" * 64)
        self.assertFalse(self.deployment.pending_path.exists())

    def test_restoration_keeps_the_old_mofubot_when_the_new_one_never_started(self):
        self.deploy_mofubot()
        self.restart_deployment()
        self.deployment.fail_switch = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "web switch"):
            self.deploy_mofubot("b")
        self.assertEqual(self.deployment.mofubot_images, [self.MOFUBOT + "a" * 64])
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "a" * 64)

    def test_restoration_follows_the_actual_state_of_a_failed_mofubot_start(self):
        for failure, expected in (("missing", "a"), ("created", "a"), ("started", "b")):
            with self.subTest(failure=failure):
                self.setUp()
                self.deploy_mofubot()
                self.restart_deployment()
                self.deployment.fail_mofubot = failure
                with self.assertRaisesRegex(DEPLOY.DeployError, "mofubot switch"):
                    self.deploy_mofubot("b")
                self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + expected * 64)
                self.assertEqual(self.deployment.mofubot_images[-1], self.MOFUBOT + expected * 64)

    def test_broken_mofubot_does_not_block_site_restoration(self):
        self.deploy_mofubot()
        self.restart_deployment()
        fetch = self.deployment.fetch
        self.deployment.fetch = lambda url: (b"", "text/html") if url.endswith("widget.js") else fetch(url)
        with mock.patch("sys.stdout", new_callable=io.StringIO) as output:
            with self.assertRaisesRegex(DEPLOY.DeployError, "MofuBot chat widget"):
                self.deploy_mofubot("b")
        self.assertIn("站点已恢复，但 MofuBot 不可用", output.getvalue())
        self.assertFalse(self.deployment.pending_path.exists())

    def test_site_failure_while_waiting_for_mofubot_is_not_a_restoration(self):
        self.deploy_mofubot()
        self.restart_deployment()
        self.deployment.fail_reload = True
        fetch, checks = self.deployment.fetch, []

        def failing_after_first_check(url):
            if url.endswith("api/health"):
                checks.append(url)
                if len(checks) > 1:
                    raise OSError("site went down")
            return fetch(url)

        self.deployment.fetch = failing_after_first_check
        with self.assertRaisesRegex(DEPLOY.DeployError, "restoration failed: .*site went down"):
            self.deploy_mofubot("b")
        self.assertTrue(self.deployment.pending_path.exists())

    def reload_with(self, *results):
        results = iter(results)
        self.deployment.run = lambda command, **_: subprocess.CompletedProcess(command, *next(results))
        DEPLOY.Deployment.reload_nginx(self.deployment, attempts=2, interval=0)

    def test_nginx_waits_for_a_recreated_container_to_resolve(self):
        missing = (1, "", 'nginx: [warn] noise\nnginx: [emerg] host not found in upstream "violet-mofubot"\n')
        self.reload_with(missing, (0, "", ""), (0, "", ""))
        with self.assertRaisesRegex(DEPLOY.DeployError, 'nginx -t failed .1.: host not found in upstream "violet-mofubot"$'):
            self.reload_with(missing, missing)

    def test_rollback_keeps_mofubot_only_when_the_target_supports_it(self):
        self.deploy_mofubot()
        first = self.current()["version"]
        self.restart_deployment()
        self.deploy_mofubot("b")
        self.args.rollback = first
        self.restart_deployment()
        self.deployment.execute()
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "b" * 64)
        self.assertEqual(self.nginx.read_text().count("mofubot nginx"), 1)

        self.args.rollback = next((self.deployment.state / "versions").glob("bootstrap-*")).name
        self.restart_deployment()
        self.deployment.execute()
        self.assertIsNone(self.current()["mofubot_image"])
        self.assertNotIn("mofubot", self.nginx.read_text())

    COVER = "ghcr.io/vod-studio/mofubot-cover@sha256:"
    COVER_UP = ["compose", "up", "-d", "--no-build", "--no-deps", "mofubot-cover"]

    def deploy_cover(self, image):
        (self.source / "deploy/nginx/mofubot.conf").write_text("mofubot nginx")
        compose = self.source / DEPLOY.SOURCE_COMPOSE_DIR / DEPLOY.COMPOSE_FILES[0]
        compose.write_text("new container_name: violet-mofubot container_name: violet-mofubot-cover")
        with mock.patch.dict(os.environ, {"MOFUBOT_IMAGE": self.MOFUBOT + "a" * 64, "MOFUBOT_COVER_IMAGE": image}):
            self.deployment.execute()

    def test_cover_service_runs_only_while_it_is_turned_on(self):
        first = self.COVER + "c" * 64
        for image, expected in (("off", None), (first, first), ("", first), ("off", None)):
            self.deploy_cover(image)
            self.assertEqual(self.current()["cover_image"], expected)
            self.assertEqual(self.COVER_UP in self.deployment.commands, expected is not None)
            self.restart_deployment()

    def test_cover_service_never_blocks_the_site(self):
        run = self.deployment.run

        def broken(command, **kwargs):
            if command[:2] == ["docker", "pull"] and "mofubot-cover" in command[2]:
                raise DEPLOY.DeployError("registry unreachable")
            return run(command, **kwargs)

        with mock.patch.object(self.deployment, "run", broken), mock.patch.object(DEPLOY.time, "sleep"):
            self.deploy_cover(self.COVER + "c" * 64)
        self.assertEqual(self.current()["mofubot_image"], self.MOFUBOT + "a" * 64)
        self.assertIsNone(self.current()["cover_image"])
        self.assertNotIn(self.COVER_UP, self.deployment.commands)

    def test_cover_service_requires_support_and_an_immutable_image(self):
        with self.assertRaises(DEPLOY.DeployError):
            self.deploy_cover("ghcr.io/vod-studio/mofubot-cover:latest")
        self.restart_deployment()
        with mock.patch.dict(os.environ, {"MOFUBOT_COVER_IMAGE": self.COVER + "c" * 64}):
            self.deploy_mofubot()
        self.assertIsNone(self.current()["cover_image"])

    UPDATER_UP = ["compose", "up", "-d", "--no-build", "--no-deps", "mofubot-updater"]

    def deploy_mofubot_with_updater(self, *, explicit="", bootstrap=""):
        (self.source / "deploy/nginx/mofubot.conf").write_text("mofubot nginx")
        compose = self.source / DEPLOY.SOURCE_COMPOSE_DIR / DEPLOY.COMPOSE_FILES[0]
        compose.write_text("new container_name: violet-mofubot container_name: violet-mofubot-updater")
        env = {"MOFUBOT_IMAGE": explicit, "MOFUBOT_BOOTSTRAP_IMAGE": bootstrap}
        with mock.patch.dict(os.environ, env):
            self.deployment.execute()

    def test_mofubot_updater_bootstraps_once_then_preserves_self_managed_mofubot(self):
        first = self.MOFUBOT + "a" * 64
        second = self.MOFUBOT + "b" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)
        self.assertEqual(self.current()["mofubot_image"], first)
        self.assertEqual(self.current()["mofubot_updater_image"], first)
        self.assertIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertIn(self.UPDATER_UP, self.deployment.commands)
        self.assertEqual(self.deployment.commands.count(["docker", "pull", first]), 1)

        # 模拟 mofubot-updater 在后台将 violet-mofubot 自行更新到了新镜像 c*64。
        self.deployment.mofubot_container = {
            "Image": "sha256:" + "c" * 64,
            "State": {"StartedAt": "2026-12-28T00:00:00Z", "Running": True},
        }
        self.restart_deployment()
        self.deploy_mofubot_with_updater(bootstrap=second)
        # 后续站点发布不得覆盖或重启 violet-mofubot，仅刷新 mofubot-updater。
        self.assertNotIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertNotIn(["docker", "pull", first], self.deployment.commands)
        self.assertIn(["docker", "pull", second], self.deployment.commands)
        self.assertIn(self.UPDATER_UP, self.deployment.commands)
        self.assertEqual(self.deployment.mofubot_container["Image"], "sha256:" + "c" * 64)
        self.assertEqual(self.current()["mofubot_updater_image"], second)

    def test_mofubot_explicit_override_and_off_control_both_containers(self):
        first = self.MOFUBOT + "a" * 64
        pinned = self.MOFUBOT + "d" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)

        self.restart_deployment()
        self.deploy_mofubot_with_updater(explicit=pinned)
        self.assertIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertIn(self.UPDATER_UP, self.deployment.commands)
        self.assertEqual(self.current()["mofubot_image"], pinned)
        self.assertEqual(self.current()["mofubot_updater_image"], pinned)

        self.restart_deployment()
        self.deploy_mofubot_with_updater(explicit="off")
        self.assertIsNone(self.current()["mofubot_image"])
        self.assertIsNone(self.current()["mofubot_updater_image"])
        self.assertIn(["docker", "stop", "violet-mofubot"], self.deployment.commands)
        self.assertIn(["docker", "stop", "violet-mofubot-updater"], self.deployment.commands)
        self.assertNotIn("mofubot nginx", self.nginx.read_text())

    def test_mofubot_recovers_when_self_managed_container_is_stopped(self):
        first = self.MOFUBOT + "a" * 64
        second = self.MOFUBOT + "b" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)
        self.deployment.mofubot_container["State"]["Running"] = False

        self.restart_deployment()
        self.deploy_mofubot_with_updater(bootstrap=second)
        self.assertIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertEqual(self.current()["mofubot_image"], second)
        self.assertEqual(self.current()["mofubot_updater_image"], second)

    def test_failed_site_deploy_does_not_touch_self_managed_mofubot(self):
        first = self.MOFUBOT + "a" * 64
        second = self.MOFUBOT + "b" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)
        self.deployment.mofubot_container = {
            "Image": "sha256:" + "c" * 64,
            "State": {"StartedAt": "2026-12-28T00:00:00Z", "Running": True},
        }
        self.restart_deployment()
        self.deployment.fail_reload = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "nginx reload"):
            self.deploy_mofubot_with_updater(bootstrap=second)
        self.assertNotIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertEqual(self.deployment.mofubot_container["Image"], "sha256:" + "c" * 64)

    def test_compose_injects_mofubot_updater_env(self):
        first = self.MOFUBOT + "a" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)
        captured = {}
        real = DEPLOY.Deployment(self.args)
        real.run = lambda cmd, *, env=None, **kw: captured.update(env=env) or subprocess.CompletedProcess(cmd, 0, "", "")
        real.compose(self.current(), "config")
        self.assertEqual(captured["env"]["MOFUBOT_UPDATER_URL"], "http://mofubot-updater:8791")
        self.assertEqual(captured["env"]["MOFUBOT_UPDATER_IMAGE"], first)
        self.assertEqual(
            captured["env"]["VIOLET_MOFUBOT_PUBLIC_URL"],
            self.args.site_url.rstrip("/") + "/mofubot",
        )
        self.assertEqual(
            captured["env"]["VIOLET_MOFUBOT_UPDATER_TOKEN"],
            (self.deployment.state / "mofubot/updater-token").read_text().strip(),
        )

    def test_compose_respects_mofubot_public_url_from_dotenv(self):
        first = self.MOFUBOT + "a" * 64
        self.deploy_mofubot_with_updater(bootstrap=first)
        (self.production / ".env").write_text(
            "secret=keep\nVIOLET_MOFUBOT_PUBLIC_URL=https://custom.example/bot\n"
        )
        captured = {}
        real = DEPLOY.Deployment(self.args)
        real.run = lambda cmd, *, env=None, **kw: captured.update(env=env) or subprocess.CompletedProcess(cmd, 0, "", "")
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("VIOLET_MOFUBOT_PUBLIC_URL", None)
            real.compose(self.current(), "config")
        self.assertNotIn("VIOLET_MOFUBOT_PUBLIC_URL", captured["env"])

        # 空值或注释配置不视为已配置，仍自动按 site_url 推导。
        (self.production / ".env").write_text(
            "secret=keep\n# VIOLET_MOFUBOT_PUBLIC_URL=https://ignored.example/bot\nVIOLET_MOFUBOT_PUBLIC_URL=\n"
        )
        captured.clear()
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("VIOLET_MOFUBOT_PUBLIC_URL", None)
            real.compose(self.current(), "config")
        self.assertEqual(
            captured["env"]["VIOLET_MOFUBOT_PUBLIC_URL"],
            self.args.site_url.rstrip("/") + "/mofubot",
        )

    def test_bootstrap_image_requires_digest(self):
        with self.assertRaisesRegex(DEPLOY.DeployError, "GHCR digest"):
            self.deploy_mofubot_with_updater(bootstrap="ghcr.io/vod-studio/mofubot:latest")

    def test_rollback_to_pre_updater_release_preserves_running_mofubot(self):
        # 1. 先发布一个不含 mofubot-updater 的旧站点版本。
        self.deploy_mofubot("a")
        pre_updater = self.current()["version"]

        # 2. 升级到启用 mofubot-updater 的新版本，并模拟主容器已通过后台更新到 c*64。
        self.candidate = dict(self.candidate, version="v1.2.0", revision=NEW_REVISION)
        DEPLOY.write_json(self.manifest, self.candidate)
        self.restart_deployment()
        self.deploy_mofubot_with_updater(bootstrap=self.MOFUBOT + "b" * 64)
        self.deployment.mofubot_container = {
            "Image": "sha256:" + "c" * 64,
            "State": {"StartedAt": "2026-12-28T00:00:00Z", "Running": True},
        }

        # 3. 回滚到不含 mofubot-updater 的旧版本：仅停止更新器，不得用过期摘要重建运行中的 MofuBot。
        self.args.rollback = pre_updater
        self.restart_deployment()
        self.deployment.execute()
        self.assertNotIn(self.MOFUBOT_UP, self.deployment.commands)
        self.assertIn(["docker", "stop", "violet-mofubot-updater"], self.deployment.commands)
        self.assertIsNone(self.current()["mofubot_updater_image"])
        self.assertEqual(self.deployment.mofubot_container["Image"], "sha256:" + "c" * 64)
        self.assertEqual(self.nginx.read_text().count("mofubot nginx"), 1)

    def restart_deployment(self):
        previous = self.deployment
        self.deployment = FakeDeployment(self.args)
        self.deployment.live = dict(previous.live)
        self.deployment.schema_version = previous.schema_version
        self.deployment.mofubot_container = previous.mofubot_container
        self.deployment.updater_running = getattr(previous, "updater_running", False)

    def rollback_to_bootstrap(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.deployment.execute()
        self.args.rollback = None
        return bootstrap.name

    def assert_restored(self):
        self.assertEqual(self.deployment.live, {"api": "sha256:" + "1" * 64, "web": "sha256:" + "2" * 64})
        self.assertEqual(self.nginx.read_text(), "old nginx")
        for filename in DEPLOY.COMPOSE_FILES:
            self.assertEqual((self.production / filename).read_text(), "old " + filename)
        self.assertTrue(self.current()["version"].startswith("bootstrap-"))
        self.assertFalse(self.deployment.pending_path.exists())
        self.assertEqual(self.deployment.outputs, ["rolled_back"])

    def test_success_records_verified_images_schema_and_snapshot(self):
        self.deployment.execute()
        current = self.current()
        self.assertEqual(current["version"], "v1.1.0")
        self.assertEqual(current["schema_version"], 11)
        self.assertEqual(current["web_image"], self.candidate["web_image"])
        timestamp = current["api_deployed_at"]
        self.assertRegex(timestamp, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$")
        services = json.loads(self.deployment.images_file.read_text())["services"]
        self.assertEqual(services["api"]["environment"]["API_DEPLOYED_AT"], timestamp)
        self.assertEqual(self.deployment.outputs, ["deployed"])
        self.assertTrue((self.deployment.state / "versions/v1.1.0/manifest.json").exists())
        self.assertFalse(self.deployment.pending_path.exists())

    def test_partial_switch_failure_restores_both_images_and_configuration(self):
        self.deployment.fail_switch = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "web switch"):
            self.deployment.execute()
        self.assert_restored()
        self.assertEqual(self.current()["schema_version"], 11)
        self.assertEqual(self.deployment.migrate_count, 1)
        self.assertFalse(self.deployment.paused_path.exists())

    def test_public_ingress_failure_rolls_back(self):
        self.deployment.fail_verify = True
        with self.assertRaises(DEPLOY.DeployError):
            self.deployment.execute()
        self.assert_restored()

    def test_wrong_container_identity_rolls_back(self):
        self.deployment.wrong_image = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "Wrong web image"):
            self.deployment.execute()
        self.assert_restored()

    def test_nginx_reload_failure_rolls_back(self):
        self.deployment.fail_reload = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "nginx reload"):
            self.deployment.execute()
        self.assert_restored()

    def test_migration_failure_never_restarts_previous_services(self):
        self.deployment.fail_migration = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "migration failure"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.nginx.read_text(), "old nginx")
        self.assertEqual(json.loads(self.deployment.pending_path.read_text())["phase"], "migration")
        self.assertTrue(self.current()["version"].startswith("bootstrap-"))
        with self.assertRaisesRegex(DEPLOY.DeployError, "Unfinished deployment"):
            self.deployment.execute()

    def test_old_candidate_is_superseded_before_production_mutation(self):
        self.deployment.superseded = True
        self.deployment.execute()
        self.assertEqual(self.deployment.outputs, ["superseded"])
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_bootstrap_uses_running_image_ids_and_old_anchors(self):
        self.deployment.state.mkdir()
        baseline = self.deployment.current()
        self.assertEqual(baseline["api_image"], "sha256:" + "1" * 64)
        self.assertEqual(baseline["revision"], OLD_REVISION)
        self.assertEqual(baseline["component_versions"], {"api": "v1.0.0", "web": "v1.0.0"})
        saved = json.loads((self.deployment.state / "versions" / baseline["version"] / ".release-images.json").read_text())
        self.assertEqual(saved["services"]["api"]["image"], baseline["api_image"])

    def test_retries_keep_exact_digest(self):
        self.deployment.execute()
        deployed_at = self.current()["api_deployed_at"]
        with mock.patch.object(DEPLOY.time, "gmtime", return_value=DEPLOY.time.gmtime(3600)):
            self.deployment.execute()
        self.assertEqual(self.current()["api_deployed_at"], deployed_at)
        self.assertEqual(self.current()["api_image"], self.candidate["api_image"])
        self.assertEqual(self.deployment.outputs, ["deployed", "deployed"])
        self.assertFalse(any(":latest" in " ".join(cmd) for cmd in self.deployment.commands))

    def test_assets_are_staged_before_switch_and_old_chunks_survive(self):
        self.deployment.execute()
        self.assertEqual((self.assets / "old-hash.js").read_text(), "old javascript")
        self.assertTrue((self.assets / "assets/new-hash.js").exists())
        copy = next(i for i, cmd in enumerate(self.deployment.commands) if cmd[:2] == ["docker", "cp"])
        switch = next(i for i, cmd in enumerate(self.deployment.commands) if cmd[:2] == ["compose", "up"])
        self.assertLess(copy, switch)

    def test_same_version_cannot_be_replaced_with_different_digest(self):
        self.deployment.execute()
        self.candidate["api_image"] = digest("api", "5")
        DEPLOY.write_json(self.manifest, self.candidate)
        with self.assertRaisesRegex(DEPLOY.DeployError, "Version already"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 1)

    def test_component_deploy_keeps_other_image(self):
        self.args.component = "web"
        self.deployment.execute()
        self.assertEqual(self.current()["api_image"], "sha256:" + "1" * 64)
        self.assertEqual(self.current()["component_versions"]["api"], "v1.0.0")
        self.assertEqual(self.deployment.migrate_count, 0)
        self.assertIsNone(self.current()["api_deployed_at"])
        self.assertNotIn("environment", json.loads(self.deployment.images_file.read_text())["services"]["api"])
        self.assertEqual(self.current()["component_revisions"], {"api": OLD_REVISION, "web": NEW_REVISION})

    def test_manual_rollback_restores_archive_without_migration(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        with mock.patch.object(DEPLOY.time, "gmtime", return_value=DEPLOY.time.gmtime(3600)):
            self.deployment.execute()
        self.assertEqual(self.current()["api_deployed_at"], "1970-01-01T01:00:00Z")
        api = json.loads(self.deployment.images_file.read_text())["services"]["api"]
        self.assertEqual(api["environment"]["API_DEPLOYED_AT"], self.current()["api_deployed_at"])
        self.assertEqual(self.current()["version"], bootstrap.name)
        self.assertEqual(self.current()["schema_version"], 11)
        self.assertEqual(self.deployment.migrate_count, 1)
        self.assertEqual(self.nginx.read_text(), "old nginx")
        paused = json.loads(self.deployment.paused_path.read_text())
        self.assertEqual(paused["reason"], "manual_rollback")
        self.assertEqual(paused["rollback"], bootstrap.name)
        self.assertEqual(paused["transaction"], self.current()["transaction"])

    def test_manual_rollback_persists_pause_and_blocks_the_next_process_before_changes(self):
        self.rollback_to_bootstrap()
        self.restart_deployment()
        before = {path: path.read_bytes() for path in self.production.rglob("*") if path.is_file()}
        nginx = self.nginx.read_bytes()
        assets = {path: path.read_bytes() for path in self.assets.rglob("*") if path.is_file()}
        live = dict(self.deployment.live)
        with self.assertRaisesRegex(DEPLOY.DeployError, "paused.*--resume"):
            self.deployment.execute()
        self.assertEqual(self.deployment.commands, [])
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.deployment.migrate_count, 0)
        self.assertEqual(self.deployment.live, live)
        self.assertEqual({path: path.read_bytes() for path in self.production.rglob("*") if path.is_file()}, before)
        self.assertEqual(self.nginx.read_bytes(), nginx)
        self.assertEqual({path: path.read_bytes() for path in self.assets.rglob("*") if path.is_file()}, assets)

    def test_pause_blocks_bootstrap_even_when_its_contents_are_unreadable(self):
        self.deployment.state.mkdir()
        self.deployment.paused_path.write_text("incomplete pause metadata")
        with self.assertRaisesRegex(DEPLOY.DeployError, "paused.*--resume"):
            self.deployment.execute()
        self.assertEqual(self.deployment.commands, [])
        self.assertFalse(self.deployment.current_path.exists())
        self.assertFalse(self.deployment.pending_path.exists())

    def test_successful_resume_keeps_pause_through_health_checks_then_clears_it(self):
        bootstrap = self.rollback_to_bootstrap()
        self.restart_deployment()
        self.args.resume = True
        healthy = self.deployment.wait_healthy
        def verify_while_paused(manifest):
            self.assertTrue(self.deployment.paused_path.exists())
            self.assertEqual(self.current()["version"], bootstrap)
            return healthy(manifest)
        with mock.patch.object(self.deployment, "wait_healthy", side_effect=verify_while_paused):
            self.deployment.execute()
        self.assertEqual(self.current()["version"], self.candidate["version"])
        self.assertEqual(self.current()["api_image"], self.candidate["api_image"])
        self.assertEqual(self.current()["web_image"], self.candidate["web_image"])
        self.assertEqual(self.deployment.outputs, ["deployed"])
        self.assertFalse(self.deployment.paused_path.exists())
        self.assertFalse(self.deployment.pending_path.exists())

    def test_failed_resume_health_restores_previous_release_and_keeps_pause(self):
        self.rollback_to_bootstrap()
        self.restart_deployment()
        paused = self.deployment.paused_path.read_bytes()
        self.args.resume = True
        self.deployment.fail_verify = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "public ingress failure"):
            self.deployment.execute()
        self.assert_restored()
        self.assertEqual(self.deployment.paused_path.read_bytes(), paused)
        self.assertEqual(self.current()["schema_version"], 11)

    def test_failed_resume_current_write_restores_previous_release_and_keeps_pause(self):
        self.rollback_to_bootstrap()
        self.restart_deployment()
        paused = self.deployment.paused_path.read_bytes()
        self.args.resume = True
        write_json = DEPLOY.write_json
        def fail_current(path, value):
            if path == self.deployment.current_path and value["version"] == self.candidate["version"]:
                raise OSError("current record write failed")
            return write_json(path, value)
        with mock.patch.object(DEPLOY, "write_json", side_effect=fail_current):
            with self.assertRaisesRegex(OSError, "current record write failed"):
                self.deployment.execute()
        self.assert_restored()
        self.assertEqual(self.deployment.paused_path.read_bytes(), paused)

    def test_failed_resume_migration_retains_pause_and_pending_reconciliation(self):
        self.rollback_to_bootstrap()
        self.restart_deployment()
        paused = self.deployment.paused_path.read_bytes()
        self.args.resume = True
        self.deployment.fail_migration = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "migration failure"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(json.loads(self.deployment.pending_path.read_text())["phase"], "migration")
        with self.assertRaisesRegex(DEPLOY.DeployError, "Unfinished deployment"):
            self.deployment.execute()
        self.assertEqual(self.deployment.migrate_count, 1)
        self.assertEqual(self.deployment.paused_path.read_bytes(), paused)

    def test_resume_reconciles_committed_pending_before_redeploying(self):
        self.rollback_to_bootstrap()
        self.restart_deployment()
        self.args.resume = True
        DEPLOY.write_json(self.deployment.pending_path, {"transaction": self.current()["transaction"]})
        self.deployment.execute()
        self.assertEqual(self.current()["version"], self.candidate["version"])
        self.assertFalse(self.deployment.pending_path.exists())
        self.assertFalse(self.deployment.paused_path.exists())

    def test_superseded_resume_does_not_clear_pause(self):
        bootstrap = self.rollback_to_bootstrap()
        self.restart_deployment()
        paused = self.deployment.paused_path.read_bytes()
        self.args.resume = True
        self.deployment.superseded = True
        self.deployment.execute()
        self.assertEqual(self.deployment.outputs, ["superseded"])
        self.assertEqual(self.current()["version"], bootstrap)
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.deployment.migrate_count, 0)
        self.assertEqual(self.deployment.paused_path.read_bytes(), paused)

    def test_failed_manual_rollback_keeps_pause_when_previous_release_is_restored(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.restart_deployment()
        self.deployment.fail_verify = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "public ingress failure"):
            self.deployment.execute()
        paused = json.loads(self.deployment.paused_path.read_text())
        self.assertEqual(paused["rollback"], bootstrap.name)
        self.assertEqual(self.current()["version"], self.candidate["version"])
        self.assertFalse(self.deployment.pending_path.exists())
        self.assertEqual(self.deployment.outputs, ["rolled_back"])
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_failed_manual_rollback_restoration_retains_pause_and_pending(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.restart_deployment()
        self.deployment.fetch = lambda _url: (_ for _ in ()).throw(OSError("ingress down"))
        with self.assertRaisesRegex(DEPLOY.DeployError, "restoration failed"):
            self.deployment.execute()
        paused = json.loads(self.deployment.paused_path.read_text())
        pending = json.loads(self.deployment.pending_path.read_text())
        self.assertEqual(paused["rollback"], bootstrap.name)
        self.assertEqual(paused["transaction"], pending["transaction"])
        self.assertEqual(self.current()["version"], self.candidate["version"])
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_missing_rollback_archive_does_not_pause_deployment(self):
        self.args.rollback = "v0.0.0"
        with self.assertRaises(FileNotFoundError):
            self.deployment.execute()
        self.assertFalse(self.deployment.paused_path.exists())
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_uncached_rollback_image_does_not_pause_deployment(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.restart_deployment()
        inspect_image = self.deployment.inspect_image
        def missing_image(name):
            if name == "sha256:" + "1" * 64:
                raise DEPLOY.DeployError("Rollback image is not cached")
            return inspect_image(name)
        with mock.patch.object(self.deployment, "inspect_image", side_effect=missing_image):
            with self.assertRaisesRegex(DEPLOY.DeployError, "not cached"):
                self.deployment.execute()
        self.assertFalse(self.deployment.paused_path.exists())
        self.assertEqual(self.deployment.up_count, 0)
        self.assertEqual(self.deployment.migrate_count, 0)

    def test_unrecorded_live_image_fails_closed(self):
        self.deployment.execute()
        self.deployment.live["api"] = "sha256:" + "5" * 64
        with self.assertRaisesRegex(DEPLOY.DeployError, "differs from recorded"):
            self.deployment.execute()

    def test_failed_first_release_restores_legacy_api_with_current_migration_bundle(self):
        self.deployment.fail_switch = True
        with self.assertRaises(DEPLOY.DeployError):
            self.deployment.execute()
        override = json.loads(self.deployment.images_file.read_text())
        mount = override["services"]["api"]["volumes"][0]
        self.assertEqual(mount["target"], "/app/migrations")
        self.assertTrue(mount["read_only"])
        self.assertTrue((Path(mount["source"]) / "11_new.up.sql").exists())
        self.assertEqual(self.current()["schema_version"], 11)
        self.assert_restored()

    def test_manual_rollback_uses_latest_schema_bundle(self):
        self.deployment.execute()
        bundle = self.current()["migration_bundle"]
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.deployment.execute()
        self.assertEqual(self.current()["migration_bundle"], bundle)
        override = json.loads(self.deployment.images_file.read_text())
        self.assertEqual(override["services"]["api"]["volumes"][0]["source"], bundle)
        self.assertEqual(self.deployment.migrate_count, 1)

    def test_migration_bundle_ahead_of_database_blocks_legacy_restart(self):
        self.deployment.execute()
        bundle = Path(self.current()["migration_bundle"])
        (bundle / "12_future.up.sql").write_text("SELECT 1;")
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        with self.assertRaisesRegex(DEPLOY.DeployError, "exactly match"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 1)
        self.assertEqual(self.current()["version"], "v1.1.0")
        self.assertFalse(self.deployment.paused_path.exists())

    def test_interruption_after_switch_restores_previous_release(self):
        original_reload = self.deployment.reload_nginx
        def interrupted_reload():
            if self.deployment.up_count == 1:
                raise InterruptedError("SIGTERM")
            return original_reload()
        self.deployment.reload_nginx = interrupted_reload
        with self.assertRaises(InterruptedError):
            self.deployment.execute()
        self.assert_restored()

    def test_failed_restoration_retains_pending_record(self):
        self.deployment.fetch = lambda _url: (_ for _ in ()).throw(OSError("ingress down"))
        with self.assertRaisesRegex(DEPLOY.DeployError, "restoration failed"):
            self.deployment.execute()
        self.assertTrue(self.deployment.pending_path.exists())
        self.assertTrue(self.current()["version"].startswith("bootstrap-"))
        self.assertFalse((self.deployment.state / "versions/v1.1.0").exists())
        self.assertFalse(self.deployment.paused_path.exists())

    def test_failed_restoration_reports_original_and_recovery_failures(self):
        def failing_fetch(_url):
            if self.deployment.up_count == 1:
                raise OSError("candidate TLS handshake failed")
            raise OSError("previous release connection refused")
        self.deployment.fetch = failing_fetch
        with self.assertRaises(DEPLOY.DeployError) as failure:
            self.deployment.execute()
        self.assertIn("candidate TLS handshake failed", str(failure.exception))
        self.assertIn("previous release connection refused", str(failure.exception))
        self.assertTrue(self.deployment.pending_path.exists())
        self.assertTrue(self.current()["version"].startswith("bootstrap-"))

    def test_failed_restoration_omits_subprocess_arguments_and_output(self):
        compose = self.deployment.compose
        def fail_switch(manifest, *arguments, **kwargs):
            if arguments[0] == "up":
                if manifest["version"] == "v1.1.0":
                    raise subprocess.TimeoutExpired(
                        ["docker", "compose", "private-command-argument"], 2,
                        output="private-stdout", stderr="private-stderr",
                    )
                raise subprocess.CalledProcessError(
                    7, ["docker", "compose", "private-recovery-argument"],
                    output="private-recovery-stdout", stderr="private-recovery-stderr",
                )
            return compose(manifest, *arguments, **kwargs)
        self.deployment.compose = fail_switch
        with self.assertRaises(DEPLOY.DeployError) as failure:
            self.deployment.execute()
        self.assertIn("Deploy failed: command timed out after 2s", str(failure.exception))
        self.assertIn("restoration failed: command failed (exit 7)", str(failure.exception))
        self.assertNotIn("private-", str(failure.exception))
        self.assertTrue(self.deployment.pending_path.exists())

    def test_missing_static_asset_causes_rollback(self):
        original_fetch = self.deployment.fetch
        def missing_asset(url):
            if url.endswith(".js") and self.deployment.up_count == 1:
                return b"<title>404</title>", "text/html"
            return original_fetch(url)
        self.deployment.fetch = missing_asset
        with self.assertRaisesRegex(DEPLOY.DeployError, "asset returned"):
            self.deployment.execute()
        self.assert_restored()

    def test_manual_rollback_only_uses_cached_images(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.args.rollback = bootstrap.name
        self.deployment.commands.clear()
        self.deployment.execute()
        self.assertFalse(any(cmd[:2] == ["docker", "pull"] for cmd in self.deployment.commands))

    def test_partial_rollback_rejected_before_changes(self):
        self.deployment.execute()
        self.args.rollback = "v1.1.0"
        self.args.component = "web"
        with self.assertRaisesRegex(DEPLOY.DeployError, "complete release"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 1)
        self.assertFalse(self.deployment.paused_path.exists())

    def test_partial_production_does_not_claim_all_older_candidates_are_included(self):
        self.args.component = "web"
        self.deployment.execute()
        self.args.component = "both"
        self.candidate["revision"] = "c" * 40
        self.candidate["version"] = "v1.0.1"
        DEPLOY.write_json(self.manifest, self.candidate)
        original_run = self.deployment.run
        def ancestry(command, **kwargs):
            if command[:3] == ["git", "merge-base", "--is-ancestor"]:
                return subprocess.CompletedProcess(command, 0 if command[4] == NEW_REVISION else 1, "", "")
            return original_run(command, **kwargs)
        self.deployment.run = ancestry
        with self.assertRaisesRegex(DEPLOY.DeployError, "selected component is older"):
            self.deployment.execute()
        self.assertNotIn("superseded", self.deployment.outputs)
        self.assertEqual(self.deployment.up_count, 1)

    def test_stopped_container_can_be_recovered_by_manual_rollback(self):
        self.deployment.execute()
        bootstrap = next((self.deployment.state / "versions").glob("bootstrap-*"))
        self.deployment.stopped.add("api")
        self.args.rollback = bootstrap.name
        self.deployment.execute()
        self.assertEqual(self.current()["version"], bootstrap.name)
        self.assertFalse(self.deployment.stopped)
        self.assertEqual(self.deployment.migrate_count, 1)

    def test_forward_deploy_still_rejects_stopped_current_container(self):
        self.deployment.execute()
        self.deployment.stopped.add("api")
        with self.assertRaisesRegex(DEPLOY.DeployError, "not running"):
            self.deployment.execute()
        self.assertEqual(self.deployment.up_count, 1)

    def test_asset_failure_after_migration_installs_legacy_bridge(self):
        original_stage = self.deployment.stage_assets
        def fail_candidate(manifest):
            if manifest["version"] == "v1.1.0":
                raise DEPLOY.DeployError("asset staging failed")
            original_stage(manifest)
        self.deployment.stage_assets = fail_candidate
        with self.assertRaisesRegex(DEPLOY.DeployError, "asset staging failed"):
            self.deployment.execute()
        self.assert_restored()
        self.assertEqual(self.deployment.up_count, 1)
        self.assertEqual(self.current()["schema_version"], 11)
        override = json.loads(self.deployment.images_file.read_text())
        self.assertEqual(override["services"]["api"]["volumes"][0]["target"], "/app/migrations")
        self.assertTrue(self.current()["migration_bundle"])

    def assert_posts_failure_restores(self, payload):
        original_fetch = self.deployment.fetch
        def bad_posts(url):
            if url.endswith("api/v1/posts/") and self.deployment.up_count == 1:
                return json.dumps(payload).encode(), "application/json"
            return original_fetch(url)
        self.deployment.fetch = bad_posts
        with self.assertRaisesRegex(DEPLOY.DeployError, "successful paginated envelope"):
            self.deployment.execute()
        self.assert_restored()

    def test_http_200_posts_error_causes_rollback(self):
        self.assert_posts_failure_restores({"error": "DATABASE_UNAVAILABLE", "message": "temporary failure"})

    def test_http_200_posts_error_rejected_even_with_collection(self):
        self.assert_posts_failure_restores({"error": "UPSTREAM_FAILURE", "data": [], "meta": {"pagination": {"limit": 20}}})

    def test_posts_null_data_causes_rollback(self):
        self.assert_posts_failure_restores({"data": None, "meta": {"pagination": {"limit": 20}}})

    def test_posts_missing_pagination_causes_rollback(self):
        self.assert_posts_failure_restores({"data": []})

    def test_source_revision_mismatch_rejected_before_migration_or_switch(self):
        self.deployment.source_revision = OLD_REVISION
        with self.assertRaisesRegex(DEPLOY.DeployError, "HEAD does not match"):
            self.deployment.execute()
        self.assertEqual(self.deployment.migrate_count, 0)
        self.assertEqual(self.deployment.up_count, 0)
        self.assertFalse(self.deployment.pending_path.exists())

    def test_source_config_changes_rejected_before_migration_or_switch(self):
        self.deployment.dirty_source = True
        with self.assertRaisesRegex(DEPLOY.DeployError, "differs from its committed revision"):
            self.deployment.execute()
        self.assertEqual(self.deployment.migrate_count, 0)
        self.assertEqual(self.deployment.up_count, 0)
        self.assertFalse(self.deployment.pending_path.exists())

    def test_untrusted_repository_digest_rejected(self):
        self.candidate["api_image"] = "ghcr.io/other/api@sha256:" + "3" * 64
        DEPLOY.write_json(self.manifest, self.candidate)
        with self.assertRaisesRegex(DEPLOY.DeployError, "GHCR digest"):
            self.deployment.execute()

    def test_pull_image_uses_configured_timeout_attempts_and_logs_progress(self):
        self.args.pull_attempts = 2
        self.args.pull_timeout = 123
        timeouts = []
        def flaky_pull(command, **kwargs):
            timeouts.append(kwargs.get("timeout"))
            if len(timeouts) == 1:
                raise subprocess.TimeoutExpired(command, kwargs["timeout"], output="secret-out", stderr="secret-err")
            return subprocess.CompletedProcess(command, 0, "", "")
        self.deployment.run = flaky_pull
        with mock.patch.object(DEPLOY.time, "sleep") as sleep:
            self.deployment.pull_image(digest("web", "9"))
        self.assertEqual(timeouts, [123, 123])
        sleep.assert_called_once_with(20)
        joined = "\n".join(self.deployment.logs)
        self.assertIn("attempt 1/2, timeout 123s", joined)
        self.assertIn("command timed out after 123s", joined)
        self.assertIn("attempt 2/2, timeout 123s", joined)
        self.assertIn("Pulled ", joined)
        self.assertNotIn("secret-", joined)

    def test_pull_image_raises_after_exhausting_attempts(self):
        self.args.pull_attempts = 2
        self.args.pull_timeout = 45
        def always_timeout(command, **kwargs):
            raise subprocess.TimeoutExpired(command, kwargs["timeout"])
        self.deployment.run = always_timeout
        with mock.patch.object(DEPLOY.time, "sleep") as sleep, self.assertRaises(subprocess.TimeoutExpired):
            self.deployment.pull_image(digest("web", "8"))
        sleep.assert_called_once_with(20)


if __name__ == "__main__":
    unittest.main()
