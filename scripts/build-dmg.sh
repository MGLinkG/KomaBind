#!/usr/bin/env bash
# 生成 macOS DMG 安装包。
# 说明：Tauri 内置的 bundle_dmg.sh 依赖 grep -E 解析设备名，在部分带 grep shim 的
# 沙箱环境中会报 "brackets ([ ]) not balanced"；这里直接使用系统 /usr/bin/hdiutil
# 生成标准 UDZO 压缩 DMG，行为等价且稳定，可在本地与 CI 复用。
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

# 1) 先构建 .app（只打 app，不触发内置 DMG 脚本）
npx tauri build --bundles app

# 2) 清理失败打包可能残留的临时挂载卷
for mount in $(/usr/bin/hdiutil info | /usr/bin/awk '/\/Volumes\/dmg\./ {print $3}'); do
  /usr/bin/hdiutil detach "$mount" >/dev/null 2>&1 || true
done

# 3) 使用系统 hdiutil 生成标准压缩 DMG
mkdir -p "$DMG_DIR"
/usr/bin/hdiutil create -srcfolder "$APP" -volname KomaBind -format UDZO -ov "$DMG"

echo "DMG 已生成: $DMG"
