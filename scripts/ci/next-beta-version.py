#!/usr/bin/env python3
"""Pick the next X.Y.0-beta.N tag for a release/X.Y branch from the existing tags."""

import argparse
import re
import subprocess
import sys


BRANCH = re.compile(r"release/(0|[1-9]\d*)\.(0|[1-9]\d*)")


def next_beta(branch: str, tags: list[str], head_tags: list[str]) -> tuple[str, str] | None:
    """Return (next tag, previous beta or ""), or None when nothing should be published."""
    match = BRANCH.fullmatch(branch)
    if not match:
        raise ValueError(f"Expected a release/X.Y branch, got {branch!r}")
    target = f"v{match[1]}.{match[2]}.0"
    if target in tags:
        return None
    beta = re.compile(re.escape(target) + r"-beta\.([1-9]\d*)")
    # 重跑同一提交时沿用已有的 beta，不再递增。
    if any(beta.fullmatch(tag) for tag in head_tags):
        return None
    last = max((int(found[1]) for tag in tags if (found := beta.fullmatch(tag))), default=0)
    return f"{target}-beta.{last + 1}", f"{target}-beta.{last}" if last else ""


def git(*args: str) -> list[str]:
    return subprocess.run(
        ["git", *args], check=True, text=True, capture_output=True
    ).stdout.split()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--branch", required=True)
    args = parser.parse_args()
    try:
        result = next_beta(args.branch, git("tag", "--list"), git("tag", "--points-at", "HEAD"))
    except (ValueError, subprocess.CalledProcessError) as error:
        print(f"::error::{error}", file=sys.stderr)
        return 1
    tag, previous = result or ("", "")
    print(f"tag={tag}\nprevious={previous}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
