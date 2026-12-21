#!/usr/bin/env bash
# 服务器端拉取式部署：检查 GitHub Release，有新 tag 就下载、校验、替换二进制/web/seed 并重启。
# 由 systemd 单元 vibe-deploy.service 调用；也 cron 可用。
set -euo pipefail

APP="${VIBE_APP:-/opt/vibe-learning}"
REPO="${VIBE_REPO:-eryieryiya/Vibe-Learning}"
API="https://api.github.com/repos/$REPO/releases/latest"
PORT="${VIBE_PORT:-8081}"

CUR=""
[ -f "$APP/VERSION" ] && CUR="$(cat "$APP/VERSION")"

# 手动/离线路径：VIBE_TARBALL=/path/to.tar.gz VIBE_TAG=vX.Y.Z 直接安装，不访问 GitHub。
TAG="${VIBE_TAG:-}"
URL=""
SHAURL=""
if [ -n "${VIBE_TARBALL:-}" ] && [ -f "$VIBE_TARBALL" ]; then
  if [ -z "$TAG" ]; then
    TAG="$(basename "$VIBE_TARBALL" | sed -n 's/^vibe-learning-\(v[^-]*\)-linux-amd64\.tar\.gz$/\1/p')"
  fi
  [ -n "$TAG" ] || { echo "VIBE_TAG is required with VIBE_TARBALL"; exit 1; }
else
  JSON="$(curl -fsS -m 30 -H 'Accept: application/vnd.github+json' "$API")"
  TAG="$(printf '%s' "$JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name",""))')"
  if [ -z "$TAG" ] || [ "$TAG" = "$CUR" ]; then
    echo "up to date: ${CUR:-none}"
    exit 0
  fi
  read -r URL SHAURL < <(printf '%s' "$JSON" | python3 -c '
import json,sys
assets = json.load(sys.stdin).get("assets", [])
tar = next((a["browser_download_url"] for a in assets if a["name"].endswith("linux-amd64.tar.gz")), "")
sha = next((a["browser_download_url"] for a in assets if a["name"].endswith("linux-amd64.tar.gz.sha256")), "")
print(tar, sha or "-")
')
  if [ -z "${URL:-}" ]; then
    echo "no linux-amd64 asset for $TAG"
    exit 1
  fi
fi
if [ "$TAG" = "$CUR" ]; then
  echo "up to date: ${CUR:-none}"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if [ -n "${VIBE_TARBALL:-}" ] && [ -f "$VIBE_TARBALL" ]; then
  cp "$VIBE_TARBALL" "$TMP/rel.tar.gz"
else
  # 大陆到 GitHub 下载慢：允许断点续传、重试，总超时放宽到 25 分钟
  curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors -C - -m 1500 -o "$TMP/rel.tar.gz" "$URL"
  if [ "$SHAURL" != "-" ]; then
    EXPECT="$(curl -fsSL -m 30 "$SHAURL" | awk '{print $1}')"
    GOT="$(sha256sum "$TMP/rel.tar.gz" | awk '{print $1}')"
    [ "$EXPECT" = "$GOT" ] || { echo "sha256 mismatch"; exit 1; }
  fi
fi
tar xzf "$TMP/rel.tar.gz" -C "$TMP"
[ -f "$TMP/vibe-learning" ] || { echo "bad tarball: no binary"; exit 1; }

systemctl stop vibe-learning || true
[ -f "$APP/vibe-learning" ] && cp -a "$APP/vibe-learning" "$APP/vibe-learning.prev"
install -m 755 "$TMP/vibe-learning" "$APP/vibe-learning"

if [ -d "$TMP/web/dist" ]; then
  rm -rf "$APP/web.new"
  mkdir -p "$APP/web.new"
  cp -r "$TMP/web/dist" "$APP/web.new/dist"
  rm -rf "$APP/web"
  mv "$APP/web.new" "$APP/web"
fi
if [ -d "$TMP/seed" ]; then
  rm -rf "$APP/seed.new"
  cp -r "$TMP/seed" "$APP/seed.new"
  rm -rf "$APP/seed"
  mv "$APP/seed.new" "$APP/seed"
fi
if [ -d "$TMP/tools" ]; then
  mkdir -p "$APP/tools"
  [ -f "$TMP/tools/admin.py" ] && cp -f "$TMP/tools/admin.py" "$APP/tools/admin.py"
  [ -f "$TMP/tools/backup-data.sh" ] && cp -f "$TMP/tools/backup-data.sh" "$APP/tools/backup-data.sh" && chmod 755 "$APP/tools/backup-data.sh"
fi
chown -R vibe:vibe "$APP/web" "$APP/seed" 2>/dev/null || true

systemctl start vibe-learning
sleep 2
if curl -fsS -m 6 "http://127.0.0.1:${PORT}/healthz" >/dev/null; then
  printf '%s\n' "$TAG" > "$APP/VERSION"
  echo "deployed $TAG (from ${CUR:-none})"
else
  echo "health check failed, rolling back binary"
  if [ -f "$APP/vibe-learning.prev" ]; then
    cp -a "$APP/vibe-learning.prev" "$APP/vibe-learning"
    systemctl restart vibe-learning || true
  fi
  exit 1
fi
