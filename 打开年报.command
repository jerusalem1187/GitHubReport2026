#!/bin/bash
set -eu
cd -P "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 Node.js，请安装 Node.js 18 或更高版本。"
  if [[ -f report.html ]]; then
    echo "未能更新，正在打开本地快照。"
    open ./report.html
  fi
  exit 1
fi

exec node ./generate.mjs --open
