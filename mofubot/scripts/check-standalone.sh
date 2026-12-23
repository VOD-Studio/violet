#!/bin/sh
# 验证 mofubot/ 可以随时拆成独立仓库：
# 1. 不出现宿主仓库或任何具体网站的专用引用；
# 2. 复制到仓库外仍能构建并通过测试。
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)

# 名称拆开写，避免本脚本命中自己。
banned="vio""let|xun""rua"
if git -C "$root" grep -nIiE --untracked "$banned" -- .; then
	echo "mofubot/ 不能引用具体网站，请改用接入协议描述" >&2
	exit 1
fi
if git -C "$root" grep -nE --untracked '^replace ' -- '*.mod'; then
	echo "mofubot/ 不能依赖目录之外的代码" >&2
	exit 1
fi
if [ "${1:-}" = "--names-only" ]; then
	exit 0
fi

# 副本留在系统临时目录供排查，由系统或 CI 自行回收。
copy=$(mktemp -d)
echo "独立副本：$copy"
git -C "$root" ls-files -z --cached --others --exclude-standard |
	(cd "$root" && xargs -0 tar cf -) | tar xf - -C "$copy"
make -C "$copy" ci
