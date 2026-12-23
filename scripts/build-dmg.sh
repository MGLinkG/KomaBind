#!/usr/bin/env bash
# 生成 macOS DMG 安装包。
#
# 1) 优先使用 Tauri 内置 DMG 打包：读取 src-tauri/tauri.conf.json 的 bundle.macOS.dmg 配置，
#    生成带中文安装指引背景、拖拽箭头与「应用程序」快捷方式的 DMG（与 CI 产物一致）。
# 2) 若内置 bundle_dmg.sh 因部分沙箱环境的 grep 兼容问题失败（brackets ([ ]) not balanced），
#    自动回退到系统 hdiutil：产物仍包含 KomaBind.app、「应用程序」快捷方式与背景文件，
#    但不会写入 Finder 窗口背景与图标布局。
#
# 更新包签名：仅当设置了 TAURI_SIGNING_PRIVATE_KEY（与 TAURI_SIGNING_PRIVATE_KEY_PASSWORD）时，
# 才通过 tauri.updater.conf.json 生成应用内更新包（KomaBind.app.tar.gz + .sig）；
# 未设置时只生成普通安装包，方便任何人本地构建。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
export PATH="$HOME/.cargo/bin:$PATH"

VERSION="$(node -p "require('./package.json').version")"
case "$(uname -m)" in
  arm64) ARCH="aarch64" ;;
  x86_64) ARCH="x86_64" ;;
  *) ARCH="$(uname -m)" ;;
esac

APP="$ROOT/src-tauri/target/release/bundle/macos/KomaBind.app"
DMG_DIR="$ROOT/src-tauri/target/release/bundle/dmg"
DMG="$DMG_DIR/KomaBind_${VERSION}_${ARCH}.dmg"
BG="$ROOT/src-tauri/dmg/background.png"

# 清理内置 DMG 脚本失败时可能残留的临时挂载卷（/Volumes/dmg.*）与中间镜像
cleanup_tmp() {
  for mount in $(/usr/bin/hdiutil info | /usr/bin/awk '/\/Volumes\/dmg\./ {print $3}'); do
    /usr/bin/hdiutil detach "$mount" >/dev/null 2>&1 || true
  done
  rm -f "$ROOT"/src-tauri/target/release/bundle/macos/rw.*.dmg 2>/dev/null || true
}

mkdir -p "$DMG_DIR"

BUILD_ARGS=(--bundles app,dmg)
if [[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  BUILD_ARGS+=(--config src-tauri/tauri.updater.conf.json)
else
  echo "提示：未设置 TAURI_SIGNING_PRIVATE_KEY，本次不生成应用内更新包与签名。"
fi

# 1) 优先：Tauri 内置 DMG（中文指引背景 + 窗口布局）
if npx tauri build "${BUILD_ARGS[@]}"; then
  if [[ -f "$DMG" ]]; then
    echo "DMG 已生成（内置打包，含中文安装指引背景与「应用程序」快捷方式）：$DMG"
    exit 0
  fi
fi

echo "内置 DMG 打包失败，回退到 hdiutil 打包（含「应用程序」快捷方式，无 Finder 窗口背景布局）…"
cleanup_tmp

if [[ ! -d "$APP" ]]; then
  echo "错误：未找到已构建的 KomaBind.app（$APP），请先成功执行 npx tauri build --bundles app" >&2
  exit 1
fi

# 2) 回退：准备带 Applications 快捷方式与背景图的临时目录，再用系统 hdiutil 打包。
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/komabind-dmg.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
cp -R "$APP" "$STAGE/KomaBind.app"
ln -s /Applications "$STAGE/Applications"
if [[ -f "$BG" ]]; then
  mkdir -p "$STAGE/.background"
  cp "$BG" "$STAGE/.background/background.png"
fi

rm -f "$DMG"
/usr/bin/hdiutil create -srcfolder "$STAGE" -volname "KomaBind" -format UDZO -ov "$DMG"
echo "DMG 已生成（hdiutil 回退）：$DMG"
