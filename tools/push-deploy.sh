#!/usr/bin/env bash
# 本地 push 部署：构建 linux 二进制 + 前端，打成发布包，scp 到服务器并执行 deploy.sh。
# 用法：bash tools/push-deploy.sh <ssh-host> [tag] [--no-build]
#   ssh-host：~/.ssh/config 里的主机别名（如 aliyun-swas）
#   tag：默认取 git describe --tags --always
set -euo pipefail
HOST="${1:?用法：push-deploy.sh <ssh-host> [tag] [--no-build]}"
TAG="${2:-$(git describe --tags --always)}"
NO_BUILD=0
for a in "$@"; do [ "$a" = "--no-build" ] && NO_BUILD=1; done
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ "$NO_BUILD" -eq 0 ]; then
  echo "==> 构建前端"
  (cd web && npm run build)
  echo "==> 构建 linux/amd64 二进制"
  (cd go && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o ../bin/vibe-learning-linux ./cmd/vibe-learning)
fi
[ -x bin/vibe-learning-linux ] || { echo "缺少 bin/vibe-learning-linux，去掉 --no-build 重试" >&2; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp bin/vibe-learning-linux "$STAGE/vibe-learning"
mkdir -p "$STAGE/web"
cp -r web/dist "$STAGE/web/dist"
cp -r seed "$STAGE/seed"
mkdir -p "$STAGE/tools"
cp tools/admin.py tools/backup-data.sh "$STAGE/tools/"
cp docs/DEPLOY.md "$STAGE/DEPLOY.md"
cp Caddyfile .env.example "$STAGE/"
TAR="/tmp/vibe-push-${TAG}.tar.gz"
tar -C "$STAGE" -czf "$TAR" vibe-learning web seed tools DEPLOY.md Caddyfile .env.example
echo "==> 上传 $TAR ($(wc -c < "$TAR") 字节) 到 $HOST"
scp -o BatchMode=yes "$TAR" "$HOST:/tmp/vibe-rel-${TAG}.tar.gz"
echo "==> 远程执行 deploy.sh"
ssh -o BatchMode=yes "$HOST" "VIBE_TARBALL=/tmp/vibe-rel-${TAG}.tar.gz VIBE_TAG=${TAG} bash /opt/vibe-learning/deploy.sh"
echo "==> 验证"
ssh -o BatchMode=yes "$HOST" "cat /opt/vibe-learning/VERSION; curl -fsS -m 5 http://127.0.0.1:8081/healthz; echo"
