# syntax=docker/dockerfile:1
# 多阶段构建：前端在容器里构建；服务器上不跑 node 也不跑 go 工具链。

FROM node:22-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.25-alpine AS gobuild
WORKDIR /src/go
COPY go/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/vibe-learning ./cmd/vibe-learning

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata wget \
    && addgroup -g 1000 -S app && adduser -u 1000 -S app -G app
WORKDIR /app
COPY --from=gobuild /out/vibe-learning /app/vibe-learning
COPY --from=web /src/web/dist /app/web/dist
COPY seed /app/seed
RUN mkdir -p /data && chown -R app:app /app /data
USER app
ENV VIBE_LEARNING_HOME=/data \
    VIBE_LEARNING_WEB=/app \
    VIBE_LEARNING_DIST=/app/web/dist \
    VIBE_LEARNING_SEED=/app/seed \
    GO_ADDR=0.0.0.0:8770
EXPOSE 8770
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8770/healthz >/dev/null || exit 1
CMD ["/app/vibe-learning"]
