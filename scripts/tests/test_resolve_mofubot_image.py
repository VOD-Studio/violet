from email.message import Message
import importlib.util
import io
from pathlib import Path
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

    def test_reads_the_digest_of_a_tag(self):
        opener, requests = self.registry(DIGEST)
        self.assertEqual(RESOLVE.digest(REPOSITORY, "latest", "user", "secret", opener), DIGEST)
        self.assertEqual(requests[1].get_method(), "HEAD")
        self.assertTrue(requests[1].full_url.endswith("/v2/vod-studio/mofubot/manifests/latest"))
        self.assertEqual(requests[1].get_header("Authorization"), "Bearer pull")

    def test_only_a_missing_tag_counts_as_unpublished(self):
        self.assertIsNone(RESOLVE.digest(REPOSITORY, "latest", "user", "secret", self.registry(404)[0]))
        with self.assertRaises(HTTPError):
            RESOLVE.digest(REPOSITORY, "latest", "user", "secret", self.registry(403)[0])
        with self.assertRaises(ValueError):
            RESOLVE.digest(REPOSITORY, "latest", "user", "secret", self.registry("not-a-digest")[0])

    def test_retries_when_the_registry_is_unreachable(self):
        answers, waits = [OSError("reset"), ValueError("no digest"), DIGEST], []

        def find(tag):
            self.assertEqual(tag, "latest")
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        got = RESOLVE.resolve(REPOSITORY, find, 60, waits.append, lambda: sum(waits))
        self.assertEqual(got, "ghcr.io/vod-studio/mofubot@" + DIGEST)
        self.assertEqual(waits, [15, 15])

    def test_gives_up_without_failing_the_deployment(self):
        def unreachable(_tag):
            raise OSError("reset")
        for find, expected in ((unreachable, [15, 15]), (lambda _tag: None, [])):
            waits = []
            with mock.patch("sys.stderr", new_callable=io.StringIO) as stderr:
                got = RESOLVE.resolve(REPOSITORY, find, 30, waits.append, lambda: sum(waits))
            self.assertEqual((got, waits), ("", expected))
            self.assertIn("::warning::", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
