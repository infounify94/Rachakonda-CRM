#!/usr/bin/env bash
set -euo pipefail
[[ $(id -un) == rscrm && $HOME == /srv/rscrm ]]
cd "$HOME"
test ! -e node
case "$(uname -m)" in
  aarch64) arch=arm64 ;;
  x86_64) arch=x64 ;;
  *) echo "Unsupported CPU" >&2; exit 1 ;;
esac
base=https://nodejs.org/dist/latest-v22.x
work=$(mktemp -d)
cd "$work"
curl -fsSLO "$base/SHASUMS256.txt"
file=$(awk -v arch="$arch" '$2 ~ ("^node-v22\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.xz$") {print $2}' SHASUMS256.txt)
[[ -n "$file" ]]
curl -fsSLO "$base/$file"
awk -v name="$file" '$2 == name' SHASUMS256.txt | sha256sum -c -
mkdir "$HOME/node"
tar -xJf "$file" -C "$HOME/node" --strip-components=1
cd "$HOME"
export PATH="$HOME/node/bin:$PATH"
node --version
mkdir -p "$HOME/tools"
npm install --prefix "$HOME/tools" --save-exact pm2@6
