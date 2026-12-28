# syntax=docker/dockerfile:1
# 2.0 SSR（TanStack Start + Vite 8）：vite build 产出 dist/server/server.js（裸 { fetch } handler）
# 由 server.mjs 用 srvx 桥接 node:http 监听；prod-deps 独立裁剪生产依赖以稳定分层缓存，runtime 先 COPY node_modules 再 COPY dist

# ─── 阶段 0：pnpm 基础环境 ──────────────────────────────
FROM node:22-alpine AS pnpm-base

RUN corepack enable

WORKDIR /app

# corepack 首次下载 pnpm tarball 用 Node fetch 无重试，registry 偶发 502/超时会直接中断构建；
# 仅复制 package.json 触发 corepack 预热（无 packageManager 字段时隐式取最新版），供后续阶段共享
COPY package.json ./
RUN for i in 1 2 3 4 5; do \
      pnpm --version && exit 0; \
      echo "corepack 下载 pnpm 失败，重试 $i/5（等待 $((i * 10))s）" >&2; \
      sleep $((i * 10)); \
    done; exit 1

# ─── 阶段 1：全量依赖安装（供构建阶段使用） ─────────────
FROM pnpm-base AS deps

COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY vendor/ ./vendor/
COPY packages/agent-status/package.json ./packages/agent-status/package.json
COPY packages/inkline/package.json ./packages/inkline/package.json
COPY packages/kanban/package.json ./packages/kanban/package.json
COPY packages/mascot/package.json ./packages/mascot/package.json
COPY packages/react-tweet/package.json ./packages/react-tweet/package.json
COPY packages/theme/package.json ./packages/theme/package.json
COPY packages/ui/package.json ./packages/ui/package.json

# postinstall 脚本会把 pdf.worker.min.mjs 复制到 public/，deps 阶段没有源码，
# 需预先创建 public/ 否则 ENOENT
RUN mkdir -p public

RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

# ─── 阶段 2：生产依赖裁剪（仅随锁文件变化失效） ─────────
FROM deps AS prod-deps

# 独立于业务源码与构建步骤裁剪 devDependencies，避免每次构建改动 node_modules 导致运行时大层缓存失效；
# 复用 deps 阶段结果，避免并发重复拉取 pnpm 依赖
ENV CI=true
RUN pnpm prune --prod

# ─── 阶段 3：构建 SSR 产物 ───────────────────────────────
FROM deps AS builder

# CI=true：pnpm 在 CI 模式下不会因 node_modules 与 lockfile 状态不一致而交互式确认
ENV CI=true

COPY . .

# 构建期注入 Vite 环境变量（见 web/src/shared/config/env.ts）
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_SSR_API_BASE_URL=http://api:9090/api/v1
ARG VITE_SITE_URL=https://xunrua.top
ARG VITE_GOOGLE_CLIENT_ID
ARG VITE_GITHUB_CLIENT_ID
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_SSR_API_BASE_URL=$VITE_SSR_API_BASE_URL \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_GITHUB_CLIENT_ID=$VITE_GITHUB_CLIENT_ID

RUN pnpm run build

# ─── 阶段 4：运行时 ─────────────────────────────────────
FROM node:22-alpine

WORKDIR /app

# srvx 桥接的 node:http 监听 HOST/PORT；HOST=0.0.0.0 才能被容器外访问
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

# 先复制稳定的生产依赖层，再复制每次构建变化的 dist，使服务器拉取镜像时可复用 node_modules 层
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json server.mjs ./
# 构建产物（dist/server/server.js 是裸 { fetch } handler）放在最顶层
COPY --from=builder /app/dist ./dist

EXPOSE 3000

# server.mjs 用 srvx 桥接 node:http 启动 SSR（dist/server/server.js 只导出 { fetch }，不监听端口）
CMD ["node", "server.mjs"]
