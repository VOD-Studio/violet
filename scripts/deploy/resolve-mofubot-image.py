#!/usr/bin/env python3
"""找出最新发布的 MofuBot 镜像，输出 ghcr.io/vod-studio/mofubot@sha256:…。

MofuBot 在自己的仓库发版，latest 指向最新的正式版本；翻唱服务 mofubot-cover 用 --component cover 查找。
找不到时输出为空并给出警告，由部署沿用正在运行的版本，不阻断站点发布。
"""

import argparse
import base64
import json
import os
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

COMPONENTS = {"mofubot": "vod-studio/mofubot", "cover": "vod-studio/mofubot-cover"}
TAG = "latest"
REGISTRY = "https://ghcr.io"
DIGEST = re.compile(r"sha256:[a-f0-9]{64}\Z")
ACCEPT = ", ".join((
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.docker.distribution.manifest.v2+json",
))


def digest(repository, tag, user, token, opener=urlopen):
    """返回标签当前的摘要，尚未发布时返回 None。"""
    basic = base64.b64encode(f"{user}:{token}".encode()).decode()
    request = Request(f"{REGISTRY}/token?service=ghcr.io&scope=repository:{repository}:pull",
                      headers={"Authorization": "Basic " + basic})
    with opener(request, timeout=15) as response:
        bearer = json.load(response)["token"]
    request = Request(f"{REGISTRY}/v2/{repository}/manifests/{tag}", method="HEAD",
                      headers={"Authorization": "Bearer " + bearer, "Accept": ACCEPT})
    try:
        with opener(request, timeout=15) as response:
            value = response.headers.get("Docker-Content-Digest", "")
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    if not DIGEST.fullmatch(value):
        raise ValueError("镜像仓库没有返回摘要")
    return value


def resolve(repository, find, wait, sleep=time.sleep, clock=time.monotonic):
    """镜像仓库暂时连不上时，在 wait 秒内反复查询。"""
    deadline = clock() + wait
    while True:
        try:
            if value := find(TAG):
                return f"ghcr.io/{repository}@{value}"
            problem, retry = "镜像还没有发布", False
        except (OSError, URLError, ValueError, KeyError) as error:
            problem, retry = str(error), True
        if not retry or clock() >= deadline:
            print(f"::warning::没有找到镜像 {repository}:{TAG}（{problem}），沿用正在运行的版本", file=sys.stderr)
            return ""
        sleep(15)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--component", choices=COMPONENTS, default="mofubot")
    parser.add_argument("--wait", type=int, default=120)
    args = parser.parse_args()
    repository = COMPONENTS[args.component]
    user, token = os.environ["GH_ACTOR"], os.environ["GH_TOKEN"]
    print(resolve(repository, lambda tag: digest(repository, tag, user, token), args.wait))


if __name__ == "__main__":
    main()
