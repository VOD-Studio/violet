.PHONY: help deps web build test cover-test lint ci standalone run example

help: ## 显示帮助
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "}; {printf "%-12s %s\n", $$1, $$2}'

deps: ## 安装前端依赖
	pnpm install --frozen-lockfile

web: ## 构建聊天窗口与后台页面
	pnpm --filter @mofubot/web build

build: web ## 构建服务到 bin/mofubot
	CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.build=$$BUILD" -o bin/mofubot ./cmd/mofubot

test: build ## 运行 Go 与 TypeScript 测试
	go test ./...
	pnpm test

cover-test: ## 测试翻唱服务，需要 Python 3.12+，依赖装在 bin/ 下
	test -d bin/cover-venv || python3 -m venv bin/cover-venv
	bin/cover-venv/bin/pip install -q $$(grep -E '^(numpy|scipy|soundfile|soxr)=' cover/requirements.txt)
	bin/cover-venv/bin/python -m unittest discover -s cover/tests -t .

lint: ## 静态检查
	@test -z "$$(gofmt -l .)" || { gofmt -l .; exit 1; }
	@if command -v golangci-lint >/dev/null; then golangci-lint run; else go vet ./...; fi
	pnpm check

ci: deps lint test ## 完整检查

standalone: ## 验证可脱离当前仓库构建
	./scripts/check-standalone.sh

run: build ## 本地启动服务
	./bin/mofubot serve

example: ## 启动示例网站，需要 MOFUBOT_SITE_KEY
	go run ./examples/plant-shop
