# syntax=docker/dockerfile:1
FROM golang:1.26.10-alpine AS build
ARG GOPROXY=https://goproxy.cn,direct
ARG VERSION=dev
ENV GOPROXY=$GOPROXY CGO_ENABLED=0
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN go build -trimpath -ldflags "-s -w -X main.version=${VERSION#v}" -o /out/mofubot ./cmd/mofubot && mkdir -p /out/data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/mofubot /usr/local/bin/mofubot
COPY --from=build --chown=nonroot:nonroot /out/data /data
ENV MOFUBOT_DATA_DIR=/data
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=6s --start-period=10s CMD ["/usr/local/bin/mofubot", "health"]
ENTRYPOINT ["/usr/local/bin/mofubot"]
CMD ["serve"]
