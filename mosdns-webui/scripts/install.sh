#!/usr/bin/env bash
set -Eeuo pipefail

APP_NAME="mosdns-webui"
INSTALL_DIR="${INSTALL_DIR:-/opt/mosdns-webui}"
ENV_FILE="${ENV_FILE:-/etc/mosdns-webui.env}"
WEBUI_SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"
MOSDNS_SERVICE_FILE="/etc/systemd/system/mosdns.service"
PORT="${PORT:-8080}"
HOST="${HOST:-0.0.0.0}"

log() {
  printf '[%s] %s\n' "$APP_NAME" "$*"
}

fail() {
  printf '[%s] ERROR: %s\n' "$APP_NAME" "$*" >&2
  exit 1
}

require_root() {
  if [ "$(id -u)" -ne 0 ]; then
    fail "请使用 root 执行：sudo bash scripts/install.sh"
  fi
}

require_systemd() {
  command -v systemctl >/dev/null 2>&1 || fail "未找到 systemctl；当前离线包面向 Debian/Ubuntu systemd 系统"
}

package_root() {
  local script_dir
  script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
  cd -- "${script_dir}/.." && pwd
}

copy_bundle() {
  local src_dir tmp_dir
  src_dir="$(package_root)"

  if [ "$src_dir" = "$INSTALL_DIR" ]; then
    return
  fi

  tmp_dir="${INSTALL_DIR}.new.$$"
  rm -rf "$tmp_dir"
  mkdir -p "$tmp_dir"

  log "复制离线包到 ${INSTALL_DIR}"
  (
    cd "$src_dir"
    tar \
      --exclude='.git' \
      --exclude='node_modules' \
      --exclude='release' \
      --exclude='.env' \
      -cf - .
  ) | (
    cd "$tmp_dir"
    tar -xf -
  )

  systemctl stop "$APP_NAME" >/dev/null 2>&1 || true
  rm -rf "$INSTALL_DIR"
  mv "$tmp_dir" "$INSTALL_DIR"
}

load_package_info() {
  if [ -f "$INSTALL_DIR/offline-package.env" ]; then
    # shellcheck disable=SC1091
    . "$INSTALL_DIR/offline-package.env"
  fi
}

assert_supported_arch() {
  local system_arch expected_arch
  system_arch="$(uname -m)"
  expected_arch="${PACKAGE_ARCH:-unknown}"

  case "$system_arch" in
    x86_64|amd64) system_arch="linux-x64" ;;
    aarch64|arm64) system_arch="linux-arm64" ;;
    *) fail "不支持的 CPU 架构：$(uname -m)" ;;
  esac

  if [ "$expected_arch" != "unknown" ] && [ "$expected_arch" != "$system_arch" ]; then
    fail "离线包架构为 ${expected_arch}，当前系统为 ${system_arch}"
  fi
}

assert_bundle_files() {
  [ -x "$INSTALL_DIR/runtime/node/bin/node" ] || fail "离线包缺少 Node 运行时：runtime/node/bin/node"
  [ -x "$INSTALL_DIR/vendor/mosdns/mosdns" ] || fail "离线包缺少 mosdns 二进制：vendor/mosdns/mosdns"
  [ -f "$INSTALL_DIR/dist-server/index.js" ] || fail "离线包缺少后端产物：dist-server/index.js"
  [ -f "$INSTALL_DIR/dist/index.html" ] || fail "离线包缺少前端产物：dist/index.html"
  [ -s "$INSTALL_DIR/defaults/assets/geosite_cn.txt" ] || fail "离线包缺少默认规则资产：defaults/assets/geosite_cn.txt"
  [ -s "$INSTALL_DIR/defaults/assets/geosite_no_cn.txt" ] || fail "离线包缺少默认规则资产：defaults/assets/geosite_no_cn.txt"
  [ -s "$INSTALL_DIR/defaults/assets/gfw.txt" ] || fail "离线包缺少默认规则资产：defaults/assets/gfw.txt"
  [ -s "$INSTALL_DIR/defaults/assets/geoip_cn.txt" ] || fail "离线包缺少默认规则资产：defaults/assets/geoip_cn.txt"
  [ -s "$INSTALL_DIR/defaults/assets/ai_domains.txt" ] || fail "离线包缺少默认规则资产：defaults/assets/ai_domains.txt"
}

write_env_file() {
  if [ ! -f "$ENV_FILE" ]; then
    log "创建 ${ENV_FILE}"
    cat >"$ENV_FILE" <<EOF
HOST=${HOST}
PORT=${PORT}
COMMAND_TIMEOUT_MS=30000
LOG_ROOT=/var/log/mosdns-webui
MOSDNS_WEBUI_HOME=${INSTALL_DIR}
MOSDNS_WEBUI_NODE=${INSTALL_DIR}/runtime/node/bin/node
EOF
    if [ -n "${WEBUI_USERNAME:-}" ] && [ -n "${WEBUI_PASSWORD:-}" ]; then
      {
        printf 'WEBUI_USERNAME=%s\n' "$WEBUI_USERNAME"
        printf 'WEBUI_PASSWORD=%s\n' "$WEBUI_PASSWORD"
      } >>"$ENV_FILE"
    else
      {
        printf '# 设置后会启用浏览器 Basic Auth\n'
        printf '# WEBUI_USERNAME=admin\n'
        printf '# WEBUI_PASSWORD=change-me\n'
      } >>"$ENV_FILE"
    fi
    chmod 600 "$ENV_FILE"
  fi
}

ensure_mosdns_account_and_dirs() {
  getent group mosdns >/dev/null 2>&1 || groupadd --system mosdns
  id mosdns >/dev/null 2>&1 || useradd --system --no-create-home --gid mosdns --shell /usr/sbin/nologin mosdns

  mkdir -p /etc/mosdns/assets /etc/mosdns/rules /etc/mosdns/hosts /var/lib/mosdns /var/log/mosdns-webui
  chown -R mosdns:mosdns /var/lib/mosdns
}

seed_default_assets() {
  local src_dir dest_dir asset dest
  src_dir="${INSTALL_DIR}/defaults/assets"
  dest_dir="/etc/mosdns/assets"

  [ -d "$src_dir" ] || return

  log "写入默认规则资产"
  for asset in geosite_cn.txt geosite_no_cn.txt gfw.txt geoip_cn.txt ai_domains.txt; do
    dest="${dest_dir}/${asset}"
    if [ "${SEED_ASSETS:-keep}" = "overwrite" ] || [ ! -s "$dest" ]; then
      install -m 0644 "${src_dir}/${asset}" "$dest"
    fi
  done
}

install_mosdns_service() {
  log "安装内置 mosdns 服务"
  if [ -f "$MOSDNS_SERVICE_FILE" ] && ! grep -q "Managed by mosdns-webui offline installer" "$MOSDNS_SERVICE_FILE"; then
    cp -a "$MOSDNS_SERVICE_FILE" "${MOSDNS_SERVICE_FILE}.bak.$(date +%Y%m%d%H%M%S)"
  fi

  cat >"$MOSDNS_SERVICE_FILE" <<EOF
# Managed by mosdns-webui offline installer
[Unit]
Description=mosdns DNS forwarder
Documentation=https://github.com/IrineSistiana/mosdns
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=mosdns
Group=mosdns
WorkingDirectory=/var/lib/mosdns
ExecStart=${INSTALL_DIR}/vendor/mosdns/mosdns start -c /etc/mosdns/config.yaml -d /var/lib/mosdns
Restart=on-failure
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
EOF
}

initialize_mosdns_config() {
  if [ -f /etc/mosdns/config.yaml ] && [ "${INIT_MOSDNS_CONFIG:-keep}" != "overwrite" ]; then
    return
  fi

  log "初始化 /etc/mosdns/config.yaml"
  NODE_ENV=production \
  MOSDNS_WEBUI_HOME="$INSTALL_DIR" \
  MOSDNS_WEBUI_NODE="$INSTALL_DIR/runtime/node/bin/node" \
    "$INSTALL_DIR/runtime/node/bin/node" "$INSTALL_DIR/dist-server/cli/init-config.js"
}

install_webui_service() {
  log "安装 WebUI 服务"
  sed "s#/opt/mosdns-webui#${INSTALL_DIR}#g" \
    "$INSTALL_DIR/deploy/mosdns-webui.service" >"$WEBUI_SERVICE_FILE"
}

start_services() {
  systemctl daemon-reload
  systemctl enable --now mosdns
  systemctl enable --now "$APP_NAME"
}

main() {
  require_root
  require_systemd
  copy_bundle
  load_package_info
  assert_supported_arch
  assert_bundle_files
  write_env_file
  ensure_mosdns_account_and_dirs
  seed_default_assets
  install_mosdns_service
  initialize_mosdns_config
  install_webui_service
  start_services

  log "安装完成：访问 http://<本机IP>:${PORT}"
  log "WebUI 状态：systemctl status ${APP_NAME} --no-pager"
  log "mosdns 状态：systemctl status mosdns --no-pager"
}

main "$@"
