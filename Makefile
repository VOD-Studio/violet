# 博客项目 Makefile
# 使用: make help

.PHONY: help dev dev-dind dev-mixed docker-dev docker-dev-app docker-dev-redis-app docker-dev-down docker-dev-logs docker-dev-watch up down restart logs \
        migrate migrate-down migrate-version check-publications reset-db db-shell redis-shell \
        api api-build api-test api-lint \
        web web-build web-preview web-lint web-format web-typecheck \
        web-test web-contract ui-sync ui-check ui-build ui-test ui-pack ui-consumer \
        inkline-check inkline-build inkline-test inkline-pack inkline-consumer inkline-examples \
        react-tweet-check react-tweet-build react-tweet-test react-tweet-pack react-tweet-consumer react-tweet-examples \
        kanban-check kanban-build kanban-test kanban-browser kanban-pack kanban-consumer kanban-examples \
        theme-check theme-build theme-test theme-pack theme-consumer \
        build docker-build docker-up \
        deploy-prod-init deploy-prod deploy-prod-down \
        deploy-remote deploy-remote-skip-build deploy-remote-patch \
        deploy-ci rollback \
        release release-patch release-minor release-major \
        clean install update \
        status log \
        env setup \
        check

# 默认目标
RUNNER_IMAGE ?= vod-github-runner:2.337.0-docker29.7.2-ci1

help: ## 显示帮助信息
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-18s\033[0m %s\n", $$1, $$2}'

.PHONY: runner-image runner-check
.PHONY: omp-usage-sql-pack omp-usage-sql-consumer omp-usage-extension-test omp-usage-extension-pack

OMP_USAGE_PACK_DEST ?= /tmp

omp-usage-sql-pack: ## 打包跨语言用量 SQL 契约（OMP_USAGE_PACK_DEST 指定目录）
	python3 scripts/package-omp-usage.py "$(OMP_USAGE_PACK_DEST)/omp-usage-contract.tar.gz"

omp-usage-sql-consumer: ## 在仓库外运行 Rust/真实 PostgreSQL 用量消费验收
	python3 scripts/package-omp-usage.py "$(OMP_USAGE_PACK_DEST)/omp-usage-contract.tar.gz" --consumer

omp-usage-extension-test: ## 验证 OMP 扩展的隐私、并发队列与断网恢复
	node --test tools/omp-violet-usage/test/*.test.mjs

omp-usage-extension-pack: ## 打包独立 OMP 扩展（OMP_USAGE_PACK_DEST 指定目录）
	pnpm --dir tools/omp-violet-usage pack --pack-destination "$(OMP_USAGE_PACK_DEST)"

runner-image: ## 构建自托管 CI runner 镜像
	docker build --tag "$(RUNNER_IMAGE)" deploy/github-runner

runner-check: ## 以非 root 用户验收 runner 镜像基础依赖
	docker run --rm --security-opt no-new-privileges --cap-drop ALL \
		--entrypoint /usr/local/bin/runner-check-environment "$(RUNNER_IMAGE)"

# ==================== 开发环境 ====================

dev: ## 一键启动完整开发环境
	@./scripts/dev/dev.sh

dev-dind: ## 容器内开发（Docker-in-Docker）：DB 经 host.docker.internal 连宿主容器
	@./scripts/dev/dev-dind.sh

dev-mixed: ## 混合开发：后端套件容器化 (PostgreSQL+Redis+API) + 本地前端 Vite
	@./scripts/dev/dev-mixed.sh

docker-dev: ## 一键启动完整 Docker 开发环境 (PostgreSQL + Redis + API + Web 均运行于容器内)
	@if [ ! -f .env ]; then echo "⚠️  缺少 .env 文件，运行 make env 创建"; exit 1; fi
	docker compose -f docker-compose.dev.yml up -d --build
	@echo ""
	@echo "Docker 开发环境已启动:"
	@echo "  前端: http://localhost:5173"
	@echo "  API:  http://localhost:9090"
	@echo ""
	@echo "监控文件变化中 (按 Ctrl+C 退出)..."
	docker compose -f docker-compose.dev.yml watch --no-up

docker-dev-app: ## 仅启动 Docker 前后端 (不启动数据库容器，连接宿主机/外部 DB)
	@if [ ! -f .env ]; then echo "⚠️  缺少 .env 文件，运行 make env 创建"; exit 1; fi
	DEV_DATABASE_HOST=$${DEV_DATABASE_HOST:-host.docker.internal} DEV_REDIS_HOST=$${DEV_REDIS_HOST:-host.docker.internal} docker compose -f docker-compose.dev.yml up -d --no-deps --build api web
	@echo ""
	@echo "Docker 应用服务已启动 (已跳过 DB 容器，连接宿主机/外部数据库):"
	@echo "  前端: http://localhost:5173"
	@echo "  API:  http://localhost:9090"
	@echo ""
	@echo "监控文件变化中 (按 Ctrl+C 退出)..."
	DEV_DATABASE_HOST=$${DEV_DATABASE_HOST:-host.docker.internal} DEV_REDIS_HOST=$${DEV_REDIS_HOST:-host.docker.internal} docker compose -f docker-compose.dev.yml watch --no-up

docker-dev-redis-app: ## 仅启动 Redis + 前后端容器 (不启动 PostgreSQL，PostgreSQL 连接宿主机/外部)
	@if [ ! -f .env ]; then echo "⚠️  缺少 .env 文件，运行 make env 创建"; exit 1; fi
	DEV_DATABASE_HOST=$${DEV_DATABASE_HOST:-host.docker.internal} docker compose -f docker-compose.dev.yml up -d --no-deps --build redis api web
	@echo ""
	@echo "Docker 服务已启动 (包含 Redis 容器，跳过 PostgreSQL 容器):"
	@echo "  前端: http://localhost:5173"
	@echo "  API:  http://localhost:9090"
	@echo "  PostgreSQL: 连接宿主机/外部数据库 (host.docker.internal)"
	@echo ""
	@echo "监控文件变化中 (按 Ctrl+C 退出)..."
	DEV_DATABASE_HOST=$${DEV_DATABASE_HOST:-host.docker.internal} docker compose -f docker-compose.dev.yml watch --no-up

docker-dev-down: ## 停止 Docker 开发环境
	docker compose -f docker-compose.dev.yml down

docker-dev-watch: ## 仅启动 watch 模式（容器需已由 make docker-dev 启动）
	docker compose -f docker-compose.dev.yml watch --no-up

docker-dev-logs: ## 查看 Docker 开发环境日志
	docker compose -f docker-compose.dev.yml logs -f

up: ## 启动 Docker 服务 (PostgreSQL + Redis)
	@if [ ! -f .env ]; then echo "⚠️  缺少 .env 文件，运行 make env 创建"; exit 1; fi
	docker compose up -d postgres redis
	@echo "等待数据库就绪..."
	@until docker compose exec -T postgres pg_isready -U "$$(grep '^DATABASE_USER=' .env | cut -d= -f2)" -d "$$(grep '^DATABASE_NAME=' .env | cut -d= -f2)" >/dev/null 2>&1; do \
		echo "  等待中..."; sleep 1; \
	done
	@echo "✓ PostgreSQL: localhost:5432"
	@echo "✓ Redis: localhost:6379"

down: ## 停止 Docker 服务
	docker compose down

restart: ## 重启 Docker 服务
	docker compose restart

logs: ## 查看 Docker 日志
	docker compose logs -f

# ==================== 数据库 ====================

migrate: ## 执行数据库迁移 (golang-migrate)
	cd api && go run ./cmd/migrate up

migrate-down: ## 回滚最近一次迁移 (make migrate-down n=3 回滚多次)
	cd api && go run ./cmd/migrate down -n $(or $(n),1)

migrate-version: ## 查看当前迁移版本
	cd api && go run ./cmd/migrate version

check-publications: ## 校验公开来源与发布物投影一致性
	cd api && go run ./cmd/check-publications

reset-db: ## 重置数据库 (回滚全部后重新迁移，⚠️ 清空数据)
	@echo "⚠️  即将清空所有数据，3 秒后开始 (Ctrl+C 取消)..."
	@sleep 3
	cd api && go run ./cmd/migrate goto 0
	cd api && go run ./cmd/migrate up
	@echo "✓ 数据库已重置"

db-shell: ## 进入 PostgreSQL 命令行
	@docker compose exec postgres psql -U "$$(grep '^DATABASE_USER=' .env | cut -d= -f2)" -d "$$(grep '^DATABASE_NAME=' .env | cut -d= -f2)"

redis-shell: ## 进入 Redis 命令行
	@docker compose exec redis sh -c 'if [ -n "$$REDIS_PASSWORD ]; then redis-cli -a "$$REDIS_PASSWORD"; else redis-cli; fi'

# ==================== 后端 ====================

api: ## 启动 Go API 服务
	@if [ ! -f .env ]; then \
		echo "⚠️  未找到 .env 文件，正在创建..."; \
		cp .env.example .env; \
	fi
	cd api && go run ./cmd/server

api-build: ## 编译 Go API
	cd api && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o bin/server ./cmd/server
	@echo "编译完成: api/bin/server"

api-test: ## 运行后端测试
	cd api && go test ./... -v

api-lint: ## 后端代码检查 (golangci-lint 优先，不可用则回退 go vet)
	@cd api && if command -v golangci-lint >/dev/null 2>&1; then \
		echo "运行 golangci-lint..."; \
		golangci-lint run ./...; \
	else \
		echo "⚠️  golangci-lint 未安装，回退到 go vet (建议: go install github.com/golangci/golangci-lint/cmd/golangci-lint@latest)"; \
		go vet ./...; \
	fi

# ==================== 前端 ====================

web: ## 启动前端开发服务器
	cd web && pnpm dev

web-build: ## 构建前端生产版本
	cd web && pnpm build

web-preview: ## 预览前端构建结果
	cd web && pnpm preview

web-lint: ## 前端代码检查 (Biome 与颜色守门)
	cd web && pnpm check && pnpm check:colors && pnpm check:persona-colors && pnpm check:theme-colors

web-format: ## 前端格式化与 lint 自动修复（biome check --write，与 web-lint 配对）
	cd web && pnpm exec biome check --write .

web-typecheck: ## TypeScript 类型检查
	cd web && pnpm typecheck

web-test: ## 运行前端单元测试 (Vitest)
	cd web && pnpm test

web-contract: ## 运行主题浏览器契约（Playwright，需先 web-build）
	cd web && pnpm test:contract

ui-sync: ## 同步组件清单生成的公开入口与样式入口
	cd web && pnpm --filter @violet/ui sync

ui-check: ## 检查组件库架构与类型
	cd web && pnpm --filter @violet/ui check && pnpm --filter @violet/ui typecheck

ui-build: ## 构建组件库 ESM、声明与 CSS 分发产物
	cd web && pnpm --filter @violet/ui build

ui-test: ## 运行组件库自含测试
	cd web && pnpm --filter @violet/ui test

UI_PACK_DEST ?= /tmp
ui-pack: ## 打包独立组件库 tarball（UI_PACK_DEST 指定输出目录）
	cd web && pnpm --filter @violet/ui pack --pack-destination "$(UI_PACK_DEST)"

ui-consumer: ## 在独立项目安装 tarball 并验证类型、SSR 与按需构建
	cd web && pnpm --filter @violet/ui consumer

NPM_PACK_DEST ?= /tmp

inkline-check: ## 检查独立绘图库类型
	cd web && pnpm --filter @violetjs/inkline typecheck

inkline-build: ## 构建独立绘图库 ESM 与声明
	cd web && pnpm --filter @violetjs/inkline build

inkline-test: ## 运行独立绘图库行为测试
	cd web && pnpm --filter @violetjs/inkline test

inkline-pack: ## 打包绘图库（NPM_PACK_DEST 指定输出目录）
	cd web && pnpm --dir packages/inkline pack --pack-destination "$(NPM_PACK_DEST)"

inkline-consumer: ## 安装绘图库 tarball 验证外部类型、运行与打包
	cd web && pnpm --filter @violetjs/inkline consumer

inkline-examples: ## 生成绘图库示例图并同步双语 README
	cd web && pnpm --filter @violetjs/inkline examples

react-tweet-check: ## 检查独立推文组件类型
	cd web && pnpm --filter @violetjs/react-tweet typecheck

react-tweet-build: ## 构建独立推文组件 ESM、声明与样式
	cd web && pnpm --filter @violetjs/react-tweet build

react-tweet-test: ## 运行独立推文组件行为测试
	cd web && pnpm --filter @violetjs/react-tweet test

react-tweet-pack: ## 打包推文组件（NPM_PACK_DEST 指定输出目录）
	cd web && pnpm --dir packages/react-tweet pack --pack-destination "$(NPM_PACK_DEST)"

react-tweet-consumer: ## 安装推文 tarball 验证外部类型、SSR 与样式
	cd web && pnpm --filter @violetjs/react-tweet consumer

react-tweet-examples: ## 生成推文示例图并同步双语 README
	cd web && pnpm --filter @violetjs/react-tweet examples

kanban-check: ## 检查独立看板组件类型
	cd web && pnpm --filter @violetjs/kanban examples:check
	cd web && pnpm --filter @violetjs/kanban typecheck

kanban-build: ## 构建独立看板组件 ESM、声明与样式
	cd web && pnpm --filter @violetjs/kanban build

kanban-test: ## 运行独立看板组件行为测试
	cd web && pnpm --filter @violetjs/kanban test

kanban-browser: ## 在真实 Chromium 中运行看板拖拽测试（需已安装 Playwright Chromium）
	cd web && pnpm --filter @violetjs/kanban browser

kanban-pack: ## 打包看板组件（NPM_PACK_DEST 指定输出目录）
	cd web && pnpm --dir packages/kanban pack --pack-destination "$(NPM_PACK_DEST)"

kanban-consumer: ## 安装看板 tarball 验证外部类型、SSR 与样式
	cd web && pnpm --filter @violetjs/kanban consumer

kanban-examples: ## 同步看板示例源码到双语 README
	cd web && pnpm --filter @violetjs/kanban examples

theme-check: ## 检查主题色彩算法包类型
	cd web && pnpm --filter @violetjs/theme typecheck

theme-build: ## 构建主题色彩算法包 ESM 与声明
	cd web && pnpm --filter @violetjs/theme build

theme-test: ## 遍历全部色相验证对比度门槛与色阶性质
	cd web && pnpm --filter @violetjs/theme test

theme-pack: ## 打包主题色彩算法包（NPM_PACK_DEST 指定输出目录）
	cd web && pnpm --dir packages/theme pack --pack-destination "$(NPM_PACK_DEST)"

theme-consumer: ## 安装主题包 tarball 验证外部类型、Node 与 Chromium 导入（需已安装 Playwright Chromium）
	cd web && pnpm --filter @violetjs/theme consumer

# ==================== 代码运行器（可运行代码块沙箱执行） ====================
# runner 镜像字面复用 yggdrasil 项目（yggdrasil-runner-{python,node,go,rust,bun}），
# violet 本身不构建这些镜像。启用 code runner 前需先在 yggdrasil 项目构建并 load。
# 完整步骤见 docs/deploy/manual-deploy.md「代码运行器」段。

runner-images-help: ## 显示 runner 镜像准备说明
	@echo "代码运行器镜像字面复用 yggdrasil 项目："
	@echo "  1. cd ~/Developer/xfy/yggdrasil && docker/build-runners.sh"
	@echo "  2. docker save yggdrasil-runner-{python,node,go,rust,bun} | gzip > /tmp/runners.tar.gz"
	@echo "  3. scp + podman load 到生产服务器"
	@echo "  4. .env 设 CODE_RUNNER_ENABLED=true + DOCKER_SOCKET_PATH"
	@echo "详见 docs/deploy/manual-deploy.md"

# ==================== 构建 ====================

build: api-build web-build ## 构建前后端生产版本
	@echo "构建完成"

docker-build: ## 构建 Docker 镜像
	docker compose build

docker-up: ## Docker 生产模式启动
	docker compose -f docker-compose.yml up -d --build

deploy-prod-init: ## 生产环境首次初始化（从模板生成 .env）
	@./scripts/init-production.sh

deploy-prod: deploy-prod-init ## 构建、迁移并启动生产环境容器
	@docker compose -f docker-compose.prod.yml build api web
	@docker compose -f docker-compose.prod.yml run --rm --entrypoint /migrate api up
	@docker compose -f docker-compose.prod.yml up -d --no-build

deploy-prod-build: ## 只构建生产环境镜像，不运行容器
	@docker compose -f docker-compose.prod.yml build

deploy-prod-down: ## 停止生产环境容器
	@docker compose -f docker-compose.prod.yml down

deploy-prod-ps: ## 查看生产环境容器状态
	@docker compose -f docker-compose.prod.yml ps

deploy-prod-logs: ## 查看生产环境容器日志
	@docker compose -f docker-compose.prod.yml logs -f

# ==================== 远程部署 (rua) ====================

deploy-remote: ## SSH 部署不可变镜像，用法: make deploy-remote manifest=发布清单.json source=/服务器/检出目录
	@./scripts/deploy-prod.sh --manifest "$(manifest)" --source-root "$(source)" --host "$(or $(host),rua)"

deploy-remote-skip-build: ## SSH 恢复完整归档，用法: make deploy-remote-skip-build v=v2.0.0
	@./scripts/deploy-prod.sh --rollback "$(v)" --host "$(or $(host),rua)"

deploy-remote-patch: ## nginx 配置随完整发布清单部署，不支持单独覆盖
	@echo "请通过 make deploy-remote 部署含 nginx 配置的发布清单"; exit 1

# ==================== CI/CD 触发 (gh CLI) ====================

deploy-ci: ## 手动触发 deploy 工作流部署最新代码，需 gh CLI 已登录
	@command -v gh >/dev/null 2>&1 || { echo "✗ 需安装并登录 gh CLI"; exit 1; }
	gh workflow run deploy.yml
	@echo "✅ 已触发 deploy 工作流，查看: gh run list --workflow=deploy.yml"

rollback: ## 回滚到历史版本，用法: make rollback v=v2.0.0
	@if [ -z "$(v)" ]; then echo "用法: make rollback v=v2.0.0"; exit 1; fi
	@command -v gh >/dev/null 2>&1 || { echo "✗ 需安装并登录 gh CLI"; exit 1; }
	gh workflow run deploy.yml -f version=$(v) -f skip_build=true
	@echo "✅ 已触发回滚到 $(v)，查看: gh run list --workflow=deploy.yml"

# ==================== 发版(release-please 自动化) ====================
# 发版流程:push 发版型 commit(feat/fix 等)到 release/2.0 → release-please 自动开 release PR →
# 在 GitHub 合并 release PR 即自动打 tag + 触发 deploy.yml 部署。
# 无需本地 make 发版。release-please 故障需应急时:git tag vX.Y.Z && git push origin vX.Y.Z

# ==================== 工具 ====================

clean: ## 清理构建产物
	rm -rf api/bin
	rm -rf web/dist
	rm -rf web/node_modules/.vite
	@echo "清理完成"

install: ## 安装所有依赖 (后端 go mod download + 前端 pnpm install)
	cd api && go mod download
	cd web && pnpm install
	@echo "依赖安装完成"

update: ## 更新所有依赖
	cd api && go get -u ./... && go mod tidy
	cd web && pnpm update
	@echo "依赖更新完成"

# ==================== Git ====================

status: ## 查看 Git 状态
	git status

log: ## 查看最近提交
	git log --oneline -10

# ==================== 环境 ====================

env: ## 复制配置文件模板
	@if [ ! -f .env ]; then \
		cp .env.example .env; \
		echo "✅ 已创建 .env (请修改 DATABASE_PASSWORD 等敏感配置)"; \
	else \
		echo "ℹ️  .env 已存在"; \
	fi
	@if [ ! -f api/config.yaml ]; then \
		cp api/config.example.yaml api/config.yaml 2>/dev/null || echo "ℹ️  api/config.example.yaml 不存在，跳过"; \
	else \
		echo "ℹ️  api/config.yaml 已存在"; \
	fi

setup: env ## 一键初始化项目（首次使用）
	@echo "🚀 初始化项目..."
	@docker compose up -d postgres redis
	@echo "⏳ 等待数据库启动..."
	@until docker compose exec -T postgres pg_isready -U "$$(grep '^DATABASE_USER=' .env | cut -d= -f2)" -d "$$(grep '^DATABASE_NAME=' .env | cut -d= -f2)" >/dev/null 2>&1; do \
		sleep 1; \
	done
	@$(MAKE) migrate
	@echo "✅ 项目初始化完成！"
	@echo ""
	@echo "下一步："
	@echo "  1. 运行 'make dev' 启动开发服务器"
	@echo "  2. 访问 http://localhost:5173"

check: ## 检查环境依赖
	@echo "检查环境依赖..."
	@command -v go >/dev/null 2>&1 && echo "✓ Go $$(go version | cut -d' ' -f3)" || echo "✗ Go 未安装"
	@command -v node >/dev/null 2>&1 && echo "✓ Node $$(node -v)" || echo "✗ Node 未安装"
	@command -v docker >/dev/null 2>&1 && echo "✓ Docker $$(docker -v | cut -d' ' -f3 | tr -d ',')" || echo "✗ Docker 未安装"
