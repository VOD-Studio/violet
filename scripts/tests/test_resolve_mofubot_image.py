from email.message import Message
import importlib.util
import io
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest import mock
from urllib.error import HTTPError

SPEC = importlib.util.spec_from_file_location(
    "resolve_mofubot_image", Path(__file__).parents[1] / "deploy" / "resolve-mofubot-image.py")
RESOLVE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RESOLVE)
DIGEST = "sha256:" + "a" * 64
REPOSITORY = "vod-studio/mofubot"


class Response(io.BytesIO):
    def __init__(self, body=b"", digest=None):
        super().__init__(body)
        self.headers = Message()
        if digest:
            self.headers["Docker-Content-Digest"] = digest


class ResolveMofuBotImage(unittest.TestCase):
    def registry(self, answer):
        requests = []

        def opener(request, timeout):
            requests.append(request)
            if "/token?" in request.full_url:
                return Response(b'{"token":"pull"}')
            if isinstance(answer, int):
                raise HTTPError(request.full_url, answer, "", Message(), None)
            return Response(digest=answer)
        return opener, requests

    def test_reads_the_digest_of_the_source_tree(self):
        opener, requests = self.registry(DIGEST)
        self.assertEqual(RESOLVE.digest(REPOSITORY, "tree-1", "user", "secret", opener), DIGEST)
        self.assertEqual(requests[1].get_method(), "HEAD")
        self.assertTrue(requests[1].full_url.endswith("/v2/vod-studio/mofubot/manifests/tree-1"))
        self.assertEqual(requests[1].get_header("Authorization"), "Bearer pull")

    def test_only_a_missing_tag_counts_as_unpublished(self):
        self.assertIsNone(RESOLVE.digest(REPOSITORY, "tree-1", "user", "secret", self.registry(404)[0]))
        with self.assertRaises(HTTPError):
            RESOLVE.digest(REPOSITORY, "tree-1", "user", "secret", self.registry(403)[0])
        with self.assertRaises(ValueError):
            RESOLVE.digest(REPOSITORY, "tree-1", "user", "secret", self.registry("latest")[0])

    def test_waits_for_publication(self):
        answers, waits = [None, OSError("reset"), DIGEST], []

        def find(_tag):
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        got = RESOLVE.resolve(REPOSITORY, "tree-1", find, 60, waits.append, lambda: sum(waits))
        self.assertEqual(got, "ghcr.io/vod-studio/mofubot@" + DIGEST)
        self.assertEqual(waits, [15, 15])

    def test_gives_up_without_failing_the_deployment(self):
        waits = []
        with mock.patch("sys.stderr", new_callable=io.StringIO) as stderr:
            got = RESOLVE.resolve(REPOSITORY, "tree-1", lambda _tag: None, 30, waits.append, lambda: sum(waits))
        self.assertEqual((got, waits), ("", [15, 15]))
        self.assertIn("::warning::", stderr.getvalue())

    def test_tree_follows_the_package_contents(self):
        with tempfile.TemporaryDirectory() as folder:
            def git(*args):
                subprocess.run(["git", "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.com",
                                "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

            def commit(path, content):
                target = Path(folder, path)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content)
                git("add", ".")
                git("commit", "-m", path)
                return RESOLVE.tree(folder, "mofubot")
            git("init")
            self.assertEqual(commit("api/a", "1"), "")
            first = commit("mofubot/a", "1")
            self.assertRegex(first, r"\A[0-9a-f]{40}\Z")
            self.assertEqual(commit("api/a", "2"), first)
            self.assertNotEqual(commit("mofubot/a", "2"), first)
            # 翻唱服务只看自己的目录，MofuBot 别处的改动不影响它。
            commit("mofubot/cover/a", "1")
            cover = RESOLVE.tree(folder, "mofubot/cover")
            commit("mofubot/a", "3")
            self.assertEqual(RESOLVE.tree(folder, "mofubot/cover"), cover)


if __name__ == "__main__":
    unittest.main()
