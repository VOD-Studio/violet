# syntax=docker/dockerfile:1
FROM node:22-alpine AS web
WORKDIR /src
RUN npm install -g pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY sdk/typescript/package.json sdk/typescript/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter @mofubot/web
COPY logo logo
COPY web web
RUN pnpm --filter @mofubot/web build

FROM golang:1.26.10-alpine AS build
ARG GOPROXY=https://goproxy.cn,direct
ARG VERSION=dev
ENV GOPROXY=$GOPROXY CGO_ENABLED=0
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/dist web/dist
RUN go build -trimpath -ldflags "-s -w -X main.version=${VERSION#v}" -o /out/mofubot ./cmd/mofubot && mkdir -p /out/data
RUN for dir in examples/plugin-toolbox plugins/*; do id=$(basename "$dir" | sed s/^plugin-//) && mkdir -p "/out/plugins/$id" && go build -trimpath -ldflags "-s -w" -o "/out/plugins/$id/plugin" "./$dir" && cp "$dir/plugin.json" "/out/plugins/$id/" || exit 1; done

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/mofubot /usr/local/bin/mofubot
COPY --from=build /out/plugins /usr/local/share/mofubot/plugins
COPY --from=build --chown=nonroot:nonroot /out/data /data
ENV MOFUBOT_DATA_DIR=/data MOFUBOT_PLUGIN_BUNDLE=/usr/local/share/mofubot/plugins
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=6s --start-period=10s CMD ["/usr/local/bin/mofubot", "health"]
ENTRYPOINT ["/usr/local/bin/mofubot"]
CMD ["serve"]
