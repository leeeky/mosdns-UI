#!/usr/bin/env bash
set -Eeuo pipefail
export COPYFILE_DISABLE=1

APP_NAME="mosdns-webui"
TARGET_ARCH="${TARGET_ARCH:-linux-x64}"
CACHE_DIR="${CACHE_DIR:-.cache/offline}"
RELEASE_DIR="${RELEASE_DIR:-release}"

log() {
  printf '[offline-package] %s\n' "$*"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    printf '[offline-package] ERROR: missing command: %s\n' "$1" >&2
    exit 1
  }
}

case "$TARGET_ARCH" in
  linux-x64)
    MOSDNS_ASSET="mosdns-linux-amd64.zip"
    ;;
  linux-arm64)
    MOSDNS_ASSET="mosdns-linux-arm64.zip"
    ;;
  *)
    printf '[offline-package] ERROR: unsupported TARGET_ARCH=%s; use linux-x64 or linux-arm64\n' "$TARGET_ARCH" >&2
    exit 1
    ;;
esac

require_cmd curl
require_cmd npm
require_cmd node
require_cmd python3
require_cmd tar
require_cmd unzip

mkdir -p "$CACHE_DIR" "$RELEASE_DIR"

PACKAGE_VERSION="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("package.json","utf8")).version)')"

resolve_node_version() {
  if [ -n "${BUNDLE_NODE_VERSION:-}" ]; then
    printf '%s\n' "$BUNDLE_NODE_VERSION"
    return
  fi

  local index_json="${CACHE_DIR}/node-index.json"
  curl -fsSL https://nodejs.org/dist/index.json -o "$index_json"
  python3 - "$index_json" "$TARGET_ARCH" <<'PY'
import json
import sys

index_path, target_arch = sys.argv[1], sys.argv[2]
with open(index_path, "r", encoding="utf-8") as f:
    releases = json.load(f)

for release in releases:
    version = release.get("version", "")
    files = release.get("files", [])
    if version.startswith("v20.") and target_arch in files:
        print(version)
        raise SystemExit(0)

raise SystemExit("No suitable Node.js v20 release found")
PY
}

resolve_mosdns_release() {
  local release_json="${CACHE_DIR}/mosdns-release.json"
  if [ -n "${MOSDNS_VERSION:-}" ]; then
    curl -fsSL "https://api.github.com/repos/IrineSistiana/mosdns/releases/tags/${MOSDNS_VERSION}" -o "$release_json"
  else
    curl -fsSL https://api.github.com/repos/IrineSistiana/mosdns/releases/latest -o "$release_json"
  fi

  python3 - "$release_json" "$MOSDNS_ASSET" <<'PY'
import json
import sys

release_path, asset_name = sys.argv[1], sys.argv[2]
with open(release_path, "r", encoding="utf-8") as f:
    release = json.load(f)

tag = release.get("tag_name", "")
for asset in release.get("assets", []):
    if asset.get("name") == asset_name:
        print(tag)
        print(asset.get("browser_download_url", ""))
        raise SystemExit(0)

raise SystemExit(f"Asset {asset_name} not found in mosdns release {tag}")
PY
}

NODE_VERSION="$(resolve_node_version)"
NODE_TARBALL="node-${NODE_VERSION}-${TARGET_ARCH}.tar.xz"
NODE_URL="https://nodejs.org/dist/${NODE_VERSION}/${NODE_TARBALL}"
NODE_CACHE="${CACHE_DIR}/${NODE_TARBALL}"

MOSDNS_RELEASE_INFO="$(resolve_mosdns_release)"
MOSDNS_VERSION_RESOLVED="$(printf '%s\n' "$MOSDNS_RELEASE_INFO" | sed -n '1p')"
MOSDNS_URL="$(printf '%s\n' "$MOSDNS_RELEASE_INFO" | sed -n '2p')"
MOSDNS_CACHE="${CACHE_DIR}/${MOSDNS_ASSET}"

log "building frontend and bundled backend"
if [ ! -d node_modules ] && [ ! -d ../node_modules ]; then
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
fi
npm run build

if [ ! -f "$NODE_CACHE" ]; then
  log "downloading Node.js ${NODE_VERSION} (${TARGET_ARCH})"
  curl -fL "$NODE_URL" -o "$NODE_CACHE"
fi

if [ ! -f "$MOSDNS_CACHE" ]; then
  log "downloading mosdns ${MOSDNS_VERSION_RESOLVED} (${MOSDNS_ASSET})"
  curl -fL "$MOSDNS_URL" -o "$MOSDNS_CACHE"
fi

PACKAGE_NAME="${APP_NAME}-${PACKAGE_VERSION}-${TARGET_ARCH}"
STAGE_DIR="${RELEASE_DIR}/${PACKAGE_NAME}"
rm -rf "$STAGE_DIR"
mkdir -p \
  "$STAGE_DIR/runtime/node" \
  "$STAGE_DIR/vendor/mosdns" \
  "$STAGE_DIR/defaults/assets" \
  "$STAGE_DIR/deploy" \
  "$STAGE_DIR/scripts"

download_first_ok() {
  local dest="$1"
  shift

  rm -f "$dest"
  for url in "$@"; do
    if curl -fL --connect-timeout 10 --max-time 30 --retry 2 -o "$dest" "$url" && [ -s "$dest" ]; then
      return 0
    fi
    rm -f "$dest"
  done

  return 1
}

download_default_assets() {
  local assets_dir="$1"
  local tmp_dir="${CACHE_DIR}/default-assets"

  rm -rf "$tmp_dir"
  mkdir -p "$tmp_dir" "$assets_dir"

  log "downloading default rule assets"
  download_first_ok "$assets_dir/geosite_cn.txt" \
    https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/direct-list.txt \
    https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/direct-list.txt
  download_first_ok "$assets_dir/geosite_no_cn.txt" \
    https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/proxy-list.txt \
    https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/proxy-list.txt
  download_first_ok "$assets_dir/gfw.txt" \
    https://cdn.jsdelivr.net/gh/Loyalsoldier/v2ray-rules-dat@release/gfw.txt \
    https://raw.githubusercontent.com/Loyalsoldier/v2ray-rules-dat/release/gfw.txt
  download_first_ok "$assets_dir/geoip_cn.txt" \
    https://cdn.jsdelivr.net/gh/Loyalsoldier/geoip@release/text/cn.txt \
    https://raw.githubusercontent.com/Loyalsoldier/geoip/release/text/cn.txt

  download_first_ok "$tmp_dir/OpenAI.list" \
    https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/OpenAI/OpenAI.list \
    https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/OpenAI/OpenAI.list
  download_first_ok "$tmp_dir/Claude.list" \
    https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Claude/Claude.list \
    https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Claude/Claude.list
  download_first_ok "$tmp_dir/Gemini.list" \
    https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Gemini/Gemini.list \
    https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Gemini/Gemini.list
  download_first_ok "$tmp_dir/Copilot.list" \
    https://cdn.jsdelivr.net/gh/blackmatrix7/ios_rule_script@master/rule/Clash/Copilot/Copilot.list \
    https://raw.githubusercontent.com/blackmatrix7/ios_rule_script/master/rule/Clash/Copilot/Copilot.list

  python3 - "$assets_dir/ai_domains.txt" "$tmp_dir"/*.list <<'PY'
import sys

out_path = sys.argv[1]
domains = set()
for path in sys.argv[2:]:
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#") or line.startswith("//"):
                continue
            parts = line.split(",", 1)
            if len(parts) != 2:
                continue
            typ, value = parts[0].strip().upper(), parts[1].strip().lstrip(".")
            if not value:
                continue
            if typ in {"DOMAIN", "DOMAIN-SUFFIX"}:
                domains.add(value)
            elif typ == "DOMAIN-KEYWORD":
                domains.add(f"keyword:{value}")

if not domains:
    raise SystemExit("AI rule assets are empty")

with open(out_path, "w", encoding="utf-8") as f:
    for domain in sorted(domains):
        f.write(domain + "\n")
PY
}

log "assembling ${STAGE_DIR}"
if command -v xz >/dev/null 2>&1; then
  tar -xJf "$NODE_CACHE" -C "$STAGE_DIR/runtime/node" --strip-components=1
else
  python3 - "$NODE_CACHE" "$STAGE_DIR/runtime/node" <<'PY'
import sys
import tarfile

archive, dest = sys.argv[1], sys.argv[2]
with tarfile.open(archive, "r:xz") as tf:
    for member in tf.getmembers():
        parts = member.name.split("/", 1)
        if len(parts) < 2 or not parts[1]:
            continue
        member.name = parts[1]
        tf.extract(member, dest)
PY
fi
rm -rf \
  "$STAGE_DIR/runtime/node/include" \
  "$STAGE_DIR/runtime/node/lib/node_modules" \
  "$STAGE_DIR/runtime/node/share" \
  "$STAGE_DIR/runtime/node/CHANGELOG.md" \
  "$STAGE_DIR/runtime/node/README.md"
rm -f \
  "$STAGE_DIR/runtime/node/bin/corepack" \
  "$STAGE_DIR/runtime/node/bin/npm" \
  "$STAGE_DIR/runtime/node/bin/npx"

MOSDNS_TMP="${CACHE_DIR}/mosdns-${TARGET_ARCH}"
rm -rf "$MOSDNS_TMP"
mkdir -p "$MOSDNS_TMP"
unzip -q -o "$MOSDNS_CACHE" -d "$MOSDNS_TMP"
MOSDNS_BIN="$(find "$MOSDNS_TMP" -type f -name mosdns -perm -111 | head -1)"
if [ -z "$MOSDNS_BIN" ]; then
  MOSDNS_BIN="$(find "$MOSDNS_TMP" -type f -name mosdns | head -1)"
fi
[ -n "$MOSDNS_BIN" ] || {
  printf '[offline-package] ERROR: mosdns binary not found in %s\n' "$MOSDNS_CACHE" >&2
  exit 1
}
cp "$MOSDNS_BIN" "$STAGE_DIR/vendor/mosdns/mosdns"
chmod 0755 "$STAGE_DIR/vendor/mosdns/mosdns"
download_default_assets "$STAGE_DIR/defaults/assets"

cp -R dist "$STAGE_DIR/dist"
cp -R dist-server "$STAGE_DIR/dist-server"
cp -R deploy/. "$STAGE_DIR/deploy/"
cp scripts/install.sh "$STAGE_DIR/scripts/install.sh"
[ -f .env.example ] && cp .env.example "$STAGE_DIR/.env.example"
chmod 0755 "$STAGE_DIR/scripts/install.sh"

cat >"$STAGE_DIR/offline-package.env" <<EOF
PACKAGE_ARCH=${TARGET_ARCH}
PACKAGE_VERSION=${PACKAGE_VERSION}
NODE_VERSION=${NODE_VERSION}
MOSDNS_VERSION=${MOSDNS_VERSION_RESOLVED}
EOF

cat >"$STAGE_DIR/INSTALL.txt" <<EOF
mosdns WebUI offline package

This package is self-contained for installation. It does not run apt-get,
npm install, or download Node.js, mosdns, or rule assets during install.
The target machine does not need Node.js, npm, mosdns, or dig preinstalled.

Install on Debian/Ubuntu:

  tar -xzf ${PACKAGE_NAME}.tar.gz
  cd ${PACKAGE_NAME}
  sudo bash scripts/install.sh

Optional:

  sudo PORT=8090 bash scripts/install.sh
  sudo WEBUI_USERNAME=admin WEBUI_PASSWORD=change-me bash scripts/install.sh

After install:

  http://<server-ip>:8080

Included runtime:

  Node.js ${NODE_VERSION}
  mosdns ${MOSDNS_VERSION_RESOLVED}
  default rule assets under defaults/assets/

Notes:

  The web page can sync rule assets from the internet after installation.
  Offline environments can skip that action and use the bundled defaults.
EOF

cat >"$STAGE_DIR/README-OFFLINE.md" <<EOF
# mosdns WebUI 离线包

离线包面向 Debian/Ubuntu systemd 系统。目标机器安装时不会联网，不会执行 \`apt-get\`，不会执行 \`npm install\`，也不要求系统预先安装 Node.js、npm、mosdns 或 \`dig\`。

包内已经包含：

- WebUI 前端构建产物：\`dist/\`
- WebUI 后端生产包：\`dist-server/\`
- Node.js 运行时：\`runtime/node/bin/node\`
- mosdns 二进制：\`vendor/mosdns/mosdns\`
- 默认规则资产：\`defaults/assets/\`
- 离线安装脚本：\`scripts/install.sh\`
- systemd 服务模板：\`deploy/mosdns-webui.service\`

## 安装

\`\`\`bash
tar -xzf ${PACKAGE_NAME}.tar.gz
cd ${PACKAGE_NAME}
sudo bash scripts/install.sh
\`\`\`

安装完成后访问：

\`\`\`text
http://<服务器IP>:8080
\`\`\`

自定义端口：

\`\`\`bash
sudo PORT=8090 bash scripts/install.sh
\`\`\`

安装时启用浏览器 Basic Auth：

\`\`\`bash
sudo WEBUI_USERNAME=admin WEBUI_PASSWORD=change-me bash scripts/install.sh
\`\`\`

## 运行说明

安装脚本会把应用复制到 \`/opt/mosdns-webui\`，写入 WebUI 和 mosdns 的 systemd 服务，并用包内的 \`runtime/node/bin/node\` 和 \`vendor/mosdns/mosdns\` 运行服务。

页面里的“同步规则资产”按钮用于从互联网更新规则列表；离线环境可以不使用它，安装包已经带有一份默认规则资产。

## 安装内容

默认安装到：

\`\`\`text
/opt/mosdns-webui
/etc/mosdns-webui.env
/etc/systemd/system/mosdns-webui.service
/etc/systemd/system/mosdns.service
/etc/mosdns/
/var/lib/mosdns/
/var/log/mosdns-webui/
\`\`\`
EOF

if command -v xattr >/dev/null 2>&1; then
  xattr -cr "$STAGE_DIR" || true
fi

TARBALL="${RELEASE_DIR}/${PACKAGE_NAME}.tar.gz"
rm -f "$TARBALL" "$TARBALL.sha256"
(
  cd "$RELEASE_DIR"
  tar --format ustar -czf "${PACKAGE_NAME}.tar.gz" "$PACKAGE_NAME"
)

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$TARBALL" >"${TARBALL}.sha256"
else
  shasum -a 256 "$TARBALL" >"${TARBALL}.sha256"
fi

log "created ${TARBALL}"
log "created ${TARBALL}.sha256"
