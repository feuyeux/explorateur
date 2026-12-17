#!/usr/bin/env bash
# render.sh — 本系列所有 headless 调用的统一入口（海报/封面/成片）。
#
# 为什么要它：本机沙箱把 $HOME 挂成只读，Chromium 的 headless 默认要在
# $HOME/.config 下建 user-data-dir，于是所有 `feuille poster render` /
# `feuille karaoke build` 都以「Failed to create a unique user data directory
# for headless」失败——失败信息看着像浏览器坏了，其实是 HOME 不可写。
# 修法是把 HOME 指到**项目内**的可写目录（不加 --user-data-dir：AGENTS.md
# 记着 macOS+Edge 带它会挂死进程）。这是环境适配，不是产线逻辑。
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
USINE="$(cd "$HERE/../.." && pwd)"
PROJECT="${FREXPR_PROJECT:-$USINE/examples/frexpr}"
mkdir -p "$PROJECT/.home"
export HOME="$PROJECT/.home"
exec npx --yes tsx "$USINE/packages/cli/src/main.ts" "$@"
