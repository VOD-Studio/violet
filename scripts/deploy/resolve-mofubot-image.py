#!/usr/bin/env python3
"""找出与发布源码对应的 MofuBot 镜像，输出 ghcr.io/vod-studio/mofubot@sha256:…。

MofuBot 工作流按 mofubot/ 的 git tree 给镜像打标签，因此源码相同就能找到同一个镜像。
翻唱服务的镜像 mofubot-cover 对应 mofubot/cover/，用 --component cover 查找。
找不到时输出为空并给出警告，由部署沿用正在运行的版本，不阻断站点发布。
"""

import argparse
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

# 组成部分: (镜像, 源码目录)
COMPONENTS = {"mofubot": ("vod-studio/mofubot", "mofubot"), "cover": ("vod-studio/mofubot-cover", "mofubot/cover")}
REGISTRY = "https://ghcr.io"
DIGEST = re.compile(r"sha256:[a-f0-9]{64}\Z")
ACCEPT = ", ".join((
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.docker.distribution.manifest.v2+json",
))


def tree(source, folder):
    """发布源码不含这个目录时返回空。"""
    result = subprocess.run(["git", "-C", str(source), "rev-parse", "--verify", "--quiet", "HEAD:" + folder],
                            capture_output=True, text=True, check=False)
    return result.stdout.strip()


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


def resolve(repository, tag, find, wait, sleep=time.sleep, clock=time.monotonic):
    """镜像可能还在构建，在 wait 秒内反复查询。"""
    deadline = clock() + wait
    while True:
        try:
            if value := find(tag):
                return f"ghcr.io/{repository}@{value}"
            problem = "镜像还没有发布"
        except (OSError, URLError, ValueError, KeyError) as error:
            problem = str(error)
        if clock() >= deadline:
            print(f"::warning::没有找到镜像 {repository}:{tag}（{problem}），沿用正在运行的版本", file=sys.stderr)
            return ""
        sleep(15)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-root", type=Path, required=True)
    parser.add_argument("--component", choices=COMPONENTS, default="mofubot")
    parser.add_argument("--wait", type=int, default=300)
    args = parser.parse_args()
    repository, folder = COMPONENTS[args.component]
    if revision := tree(args.source_root, folder):
        user, token = os.environ["GH_ACTOR"], os.environ["GH_TOKEN"]
        print(resolve(repository, "tree-" + revision, lambda tag: digest(repository, tag, user, token), args.wait))


if __name__ == "__main__":
    main()
