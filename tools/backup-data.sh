#!/usr/bin/env bash
# 备份 data/（排除 backups 与 logs），保留最近 N 天；可配到 cron。
# 用法：tools/backup-data.sh [项目目录] [备份目录] [保留天数]
set -euo pipefail
ROOT="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
DEST="${2:-$HOME/vibe-backups}"
KEEP_DAYS="${3:-14}"
mkdir -p "$DEST"
STAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE="$DEST/vibe-data-$STAMP.tar.gz"
tar czf "$ARCHIVE" -C "$ROOT" --exclude='data/backups' --exclude='data/logs' --exclude='data/u/*/backups' data
find "$DEST" -name 'vibe-data-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "backup -> $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"
