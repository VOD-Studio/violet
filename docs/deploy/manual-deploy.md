# 手动部署与服务器前置配置

日常发布使用 [发布与回滚手册](release-runbook.md)。Runner 不可用时，SSH 入口仍调用 `scripts/deploy/deploy-release.py`，共用生产锁、迁移门禁、归档与健康检查。

## 连接与运行环境

生产主机 SSH 端口为 `29888`。给本机配置别名后，下面命令统一使用该别名：

```sshconfig
Host mishio
    HostName xunrua.top
    User root
    Port 29888
```

```bash
ssh mishio 'bash -lc "python3 --version && docker compose version && podman --version"'
```

服务器使用 Podman；`docker` 为兼容入口，`docker compose` 调用外部 Docker Compose provider。2026-10-02 只读检查为 Podman 5.8.2、Docker Compose 5.1.4、Python 3.9.25。部署脚本需要 Python 3.9+ 与支持 `--project-directory` 的 Docker Compose provider。服务器默认 shell 为 fish，复杂命令显式使用 `bash -lc`。

部署目录 `/root/docker/violet` 必须已有 `.env`、secrets、两份 Compose 文件、运行中的数据库与服务。外部 nginx-proxy 网络、TLS 反代和共享资源目录需预先就绪。该入口接管已有部署，不负责空机初始化。

## Kite 音乐服务（可选）

音乐模块未配置时不影响博客 API 启动。Kite 仅由后端连接；启用展示歌单后，公开内容页通过本站匿名接口加载播放器，不自动播放。已部署的 Kite 可继续使用，无需为前端播放器单独开放服务令牌或新增公网代理。

同机 Kite 使用既有 `kite_network` 时，在服务器 `/root/docker/violet/.env` 设置：

```dotenv
KITE_BASE_URL=http://kite:3721
KITE_NETWORK_NAME=kite_network
KITE_NETWORK_EXTERNAL=true
```

`KITE_AUTH_TOKEN` 从该服务器的 `/srv/kite/auth-token` 安全写入 `.env`，不要粘贴到 issue、日志或前端环境。另生成并保存独立的 `MUSIC_CREDENTIAL_KEY`（例如 `openssl rand -hex 32`），至少 32 字节；它加密站点网易云 Cookie，不复用其他密钥。更换或丢失后需退出旧连接并重新扫码。生产 `.env` 的既有文件权限与归档安全要求同样适用。

发布前确认 Kite 已启动、`podman network exists kite_network` 成功。设置上述网络变量后，只有 API 加入 Kite 专网；Web、数据库与 Redis 不加入。`NO_PROXY` 包含 `kite`，内部请求不经过外网代理。不设置网络变量时，Compose 使用自建的空 `violet_music` 网络，不要求外部 Kite 网络存在；使用远程 Kite 地址时也不必接入同机专网。

随正常发布执行迁移 `140_add_music_admin`。使用具有 `music:manage` 权限的管理员 Session 调用 `POST /api/v1/admin/music/verify` 检查连接与服务令牌，再生成二维码、由用户在网易云确认。账号 Cookie 只落加密数据库，不回传给客户端。完整接口、匿名播放边界及已知 Kite 限制见 [API 说明](../../api/README.md#站点音乐接口kite)。

## Kizuna 聊天联邦（可选）

正常发布使用 [Kizuna 聊天联邦配置](release-runbook.md#kizuna-聊天联邦)。从服务器上手工执行发布脚本时，将 `KIZUNA_DOMAIN` 作为部署进程的环境变量传入。站点外部仍需有该域名的 DNS 和有效 TLS 证书。

## SSH 回滚

```bash
./scripts/deploy/deploy-prod.sh --host mishio --rollback v2.0.1
# 或
make deploy-remote-skip-build host=mishio v=v2.0.1
```

版本必须来自服务器 `.releases/versions/`，并保留其镜像缓存。回滚恢复完整归档，不支持单侧恢复或数据库 down。

手动回滚会写入 `.releases/paused.json`，后续正向发布被阻止，避免排队任务立即覆盖回滚结果。恢复时对选定清单显式传 `--resume`；只有健康检查及状态提交成功才解除暂停，失败或过期候选不会解除。

## SSH 正向发布

准备包含完整 Git 历史的服务器 checkout，使它的 HEAD 等于目标提交；保留其中的 Compose 与 nginx 配置。先完成该提交的 CI，并把双侧镜像发布到 GHCR。镜像必须为 linux/amd64，使用构建返回的 digest。

本地候选清单格式如下（值需替换为真实构建结果）：

```json
{
  "version": "v2.0.2",
  "revision": "<完整40位提交SHA>",
  "api_image": "ghcr.io/vod-studio/violet-api@sha256:<64位digest>",
  "web_image": "ghcr.io/vod-studio/violet-web@sha256:<64位digest>"
}
```

```bash
./scripts/deploy/deploy-prod.sh --host mishio   --manifest /tmp/release-manifest.json   --source-root /root/build/violet
# source-root 是服务器 Git checkout；manifest 是本地文件。
```

SSH wrapper 只传输事务脚本与候选清单，不同步源码、不构建镜像。服务器必须具备 GHCR 拉取权限。它不会自动运行 GitHub CI，操作者负责核对检查结果；事务仍验证候选 SHA 与源码一致、版本顺序、schema 和实际镜像。

运行结束后核对 summary 或 `.releases/current.json`。若存在 `pending.json`，按发布手册核对实际状态后再恢复，不能循环重跑。

回滚后的首次恢复：

```bash
./scripts/deploy/deploy-prod.sh --host mishio --manifest /tmp/release-manifest.json --source-root /root/build/violet --resume
```

`--resume` 不能与 `--rollback` 同用。不要通过删除 `paused.json` 绕过选定版本的验证。

## nginx 与静态文件

nginx-proxy 的 Compose 挂载应包含：

```yaml
volumes:
  - ./vhost.d:/etc/nginx/vhost.d
  - ./violet-client:/var/www/violet-client:ro
```

版本化 vhost 配置在 `deploy/nginx/xunrua.top`，由部署事务快照和安装。API 只暴露 9090，Web 只暴露 3000，80/443 由 nginx-proxy 占用；两侧必须加入 proxy 网络。`/api/health` 使用 GET。

事务从候选 Web 镜像提前提取 `dist/client/`，逐文件原子更新共享目录并保留旧 hash 文件，不再支持绕过事务单独同步静态目录。磁盘清理须按保留的发布集合处理，不能直接 prune 归档需要的镜像。

### 服务器级代理组件（API 与 MofuBot 外呼）

腾讯云国内机直连 `googleapis.com` 或境外 LLM 接口会被阻断。`deploy/compose/docker-compose.prod.yml` 给 `api` 与 `mofubot` 注入 `HTTPS_PROXY=http://host.containers.internal:20172`，指向宿主机 v2rayA 的**分流端口 20172**（海外域名走远端节点，国内域名直连）。

依赖两个服务器级手工组件（不在 compose 内，重装机器或新增 Podman 网络后需补齐）：

```bash
# 1) v2rayA 容器 + v2ray 监听 127.0.0.1:20170-20172（既有部署，略）
# 2) socat 中继：v2ray 占用 127.0.0.1:20172，socat 不能绑定 0.0.0.0:20172，
#    须按 Podman 网桥网关 IP 逐个中继到 127.0.0.1:20172
cat >/etc/systemd/system/socat-v2ray@.service <<'EOF'
[Unit]
Description=socat relay %i:20172 -> 127.0.0.1:20172 (podman 容器访问宿主机 v2ray 分流代理)
After=network-online.target

[Service]
ExecStart=/usr/bin/socat TCP-LISTEN:20172,bind=%i,fork,reuseaddr TCP:127.0.0.1:20172
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
dnf install -y socat   # 未安装时

# 自动发现 violet-api 与 violet-mofubot 所连网桥的全部网关（如 10.89.0.1、10.89.1.1、10.89.8.1）并启用中继
podman inspect violet-api violet-mofubot \
  --format '{{range .NetworkSettings.Networks}}{{if .Gateway}}{{.Gateway}}{{println}}{{end}}{{end}}' \
  | sort -u | xargs -r -I{} systemctl enable --now "socat-v2ray@{}.service"
```

每个新增或重建的 Podman 网络都会分配新的 `10.89.x.0/24` 网段（例如 `violet_mofubot`），容器内 `host.containers.internal` 会解析到该网段网关 `10.89.x.1`。若外呼报错 `proxyconnect tcp: dial tcp 10.89.x.1:20172: connect: connection refused`（MofuBot 后台写成“连不上服务器设置的代理”），说明该网关缺少对应的 `socat-v2ray@10.89.x.1.service`；重跑上面的发现命令或单独执行 `systemctl enable --now socat-v2ray@10.89.x.1.service` 即可恢复。

验证（将网关 IP 替换为 `ss -tlnp | grep 20172` 中列出的网桥网关）：

```bash
ss -tlnp | grep 20172
curl -sS -o /dev/null -w '%{http_code}\n' -x http://10.89.0.1:20172 https://www.googleapis.com/
```

返回 `404` 即通。GitHub、GHCR 与 Actions 日志域名由服务器部署专用 balancer 处理；不能再假定分流端口访问 GitHub 时走直连。维护入口与验证命令见 [Runner 部署出网](runner-setup.md#部署出网)。


## 代码运行器（可运行代码块沙箱执行）

文章中的可运行代码块（python/node/go/rust/bun）在后端 Docker 沙箱容器执行，stdout/stderr 经 SSE 回传。架构决策见 `docs/adr/0006-code-runner-architecture.md`。

### 前置条件

1. **暴露 podman sock（代码运行器与 MofuBot 更新器共用）**：api 与 `mofubot-updater` 容器均以 UID `65532` 调宿主 podman daemon。
   ```bash
   # 启用 podman system service（暴露 sock，持久化需 enable --now）
   ssh mishio "sudo systemctl enable --now podman.socket"
   # 验证 sock 可连
   ssh mishio "sudo curl -sf --unix-socket /run/podman/podman.sock http://localhost/v4.0.0/libpod/info >/dev/null && echo OK"
   ```
   podman 的 docker-compat sock 通常在 `/run/podman/podman.sock`。国内机使用 `mofubot-updater` 经该 socket 拉取 `ghcr.io` 镜像时，需为 `podman.service` 配置本地代理（重启 `podman.service` 不会中断运行中的容器）：
   ```bash
   sudo mkdir -p /etc/systemd/system/podman.service.d
   cat <<'EOF' | sudo tee /etc/systemd/system/podman.service.d/proxy.conf
   [Service]
   Environment="HTTP_PROXY=http://127.0.0.1:20171"
   Environment="HTTPS_PROXY=http://127.0.0.1:20171"
   Environment="NO_PROXY=localhost,127.0.0.1,::1"
   EOF
   sudo systemctl daemon-reload && sudo systemctl restart podman.service
   ```

2. **准备 runner 镜像**：字面复用 ygggrasil 项目的 5 个镜像（python/node/go/rust/bun）。
   - 方式 A（跨项目同步）：在 yggdrasil 项目跑 `docker/build-runners.sh` 构建 → `docker save | gzip` → scp → 服务器 `podman load`。
   - 方式 B（服务器原生构建）：把 yggdrasil 的 `docker/` 目录传到服务器，跑 `podman build` 逐个构建。
   ```bash
   # 方式 A 示例
   cd ~/Developer/xfy/yggdrasil
   docker/build-runners.sh
   docker save yggdrasil-runner-python yggdrasil-runner-node yggdrasil-runner-go yggdrasil-runner-rust yggdrasil-runner-bun | gzip > /tmp/runners.tar.gz
   scp /tmp/runners.tar.gz mishio:/tmp/
   ssh mishio "gunzip -c /tmp/runners.tar.gz | podman load"
   # 验证
   ssh mishio "podman images | grep yggdrasil-runner"
   ```

3. **配置部署默认值**：通过 `CODE_RUNNER_MAX_*`、`CODE_RUNNER_LANGUAGES` 设置启动默认资源与语言；已有后台覆盖不会被部署默认值替换。启停、资源上限与白名单在 `/admin/settings/code-runner` 保存，不再使用 `CODE_RUNNER_ENABLED`。

4. **挂载 sock**：`deploy/compose/docker-compose.prod.yml` 已配 `${DOCKER_SOCKET_PATH:-/var/run/docker.sock}:/var/run/docker.sock`，通过 `DOCKER_SOCKET_PATH` 环境变量控制宿主端路径。

   API 以 UID/GID `65532` 运行，须通过宿主 socket 所属组或限定 ACL 授权该用户访问；不要以改回 root 或全局 `chmod 666` 代替授权。运行器容器仍以 `1000:1000`、只读根目录和受限网络执行；Go 镜像的 `GOCACHE`、`GOTMPDIR`、`GOPATH` 应位于可写 `/tmp`，临时页受任务同一内存 cgroup 约束。

### 启用验证

```bash
# 配置改动通过新的双侧发布生效，随后检查 socket 与 runner 镜像

# api 容器内验证能调 podman daemon
ssh mishio "podman exec violet-api ls /var/run/docker.sock"

# 验证 runner 镜像可见（api 通过 podman sock 调宿主 daemon，镜像在宿主层）
ssh mishio "podman images | grep yggdrasil-runner"
```

### SSE 长连接注意

代码运行的输出通过 SSE（`GET /api/v1/code-runner/stream`）实时回传。nginx-proxy 默认缓冲响应，需确认：
- handler 已设 `X-Accel-Buffering: no`（关闭 nginx 缓冲）。
- 若 nginx-proxy 仍缓冲，检查 `proxy_buffering off` 或 `proxy_cache off` 配置。

### 安全权衡

挂载 docker.sock = 把宿主 root 权限交给 api 容器。靠以下隔离配置兜底（见 ADR-0006）：
- 执行容器 cap_drop ALL / no-new-privileges / readonly rootfs / network=none
- 内存/CPU/pids 限制（pids_limit=128，防 fork 炸弹）
- 非 root 用户（1000:1000）运行用户代码
