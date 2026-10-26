#!/system/bin/sh
# 把补丁装进 DSH-Android 的 user-patch 层（App 官方支持的机制）。
# 用法：手机上用任意终端执行  sh install.sh
#   或：adb shell "sh /sdcard/DeepSeekHarness/dsh-mobile-fix/install.sh"
set -e

ROOT=/sdcard/DeepSeekHarness/user-patch
HERE=$(cd "$(dirname "$0")" && pwd)

FRONTEND=dshroot/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist
PICKER=dshroot/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-host-directory-picker-browse/lib

mkdir -p "$ROOT/$FRONTEND" "$ROOT/$PICKER"

cp "$HERE/patches/mobile.js"                        "$ROOT/$FRONTEND/mobile.js"
cp "$HERE/patches/directory-picker-browse-index.js" "$ROOT/$PICKER/index.js"

echo "已安装："
ls -l "$ROOT/$FRONTEND/mobile.js" "$ROOT/$PICKER/index.js"

echo ""
echo "接下来（必须按顺序）："
echo "  1. 进 App 控制台，点「停止」"
echo "  2. 点「启动引擎」，等就绪"
echo "  3. 点「打开主界面」（关键：让 WebView 重新用新 token 认证）"
echo ""
echo "提权（可选，需要每次手机重启后重做）："
echo "  adb shell \"\$(dirname \$(adb shell pm path moe.shizuku.privileged.api | sed 's/package://' | tr -d '\\\\r'))/lib/arm64/libshizuku.so\""
