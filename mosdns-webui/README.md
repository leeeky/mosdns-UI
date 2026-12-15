# mosdns WebUI

这是从远端项目 DNS 模块拆出的独立 Web 项目，只保留 mosdns 配置管理能力。项目以离线安装包形式发布，安装到 Debian/Ubuntu 后，可以通过 `http://ip:端口` 管理 `/etc/mosdns/config.yaml`、规则资产、静态解析、缓存、解析测试和 mosdns 服务启停。

## 功能范围

- 智能 DNS / 代理 DNS 两种配置模式
- 手动配置一个或多个 mosdns 监听地址与端口
- 管理自定义域名规则（支持单条规则启用/停用开关）、静态 A 记录、上游 DNS
- 同步内置规则资产，并支持 cron 定时同步
- 查看和清除 mosdns 缓存
- 使用内置普通 DNS UDP/TCP 查询做解析测试，不依赖 `dig`
- 通过 systemd 启动、停止、开机启用或禁用 `mosdns`
- 支持浅色 / 跟随系统 / 深色三态主题切换与防闪烁持久化

## 目标机器要求

- Debian 12、Ubuntu 22.04/24.04 或同类系统
- systemd
- root 权限
- 常见基础命令：`bash`、`tar`、`systemctl`

离线包已经包含 Node.js 运行时、mosdns 二进制、前端构建产物、后端构建产物和默认规则资产。目标机器安装时不会联网，不会执行 `apt-get`，不会执行 `npm install`，也不要求系统预先安装 Node.js、npm、mosdns 或 `dig`。

## 构建离线包

在有网络的构建机上执行：

```bash
npm install
npm run package:offline
```

默认构建 `linux-x64` 包。如需 ARM64：

```bash
TARGET_ARCH=linux-arm64 npm run package:offline
```

产物在 `release/`：

```text
mosdns-webui-<version>-linux-x64.tar.gz
mosdns-webui-<version>-linux-x64.tar.gz.sha256
```

默认安装到：

```text
/opt/mosdns-webui
```

## 离线安装

把 `.tar.gz` 上传到目标 Debian/Ubuntu 机器后执行：

```bash
tar -xzf mosdns-webui-<version>-linux-x64.tar.gz
cd mosdns-webui-<version>-linux-x64
sudo bash scripts/install.sh
```

默认监听：

```text
http://0.0.0.0:8080
```

安装完成后访问：

```text
http://目标机IP:8080
```

可以通过环境变量覆盖安装位置和端口：

```bash
sudo INSTALL_DIR=/opt/mosdns-webui PORT=8090 bash scripts/install.sh
```

安装时启用浏览器 Basic Auth：

```bash
sudo WEBUI_USERNAME=admin WEBUI_PASSWORD=change-me bash scripts/install.sh
```

## 配置文件

WebUI 的运行环境文件：

```text
/etc/mosdns-webui.env
```

示例：

```env
HOST=0.0.0.0
PORT=8080
COMMAND_TIMEOUT_MS=30000
LOG_ROOT=/var/log/mosdns-webui
```

如需启用浏览器 Basic Auth，在 `/etc/mosdns-webui.env` 增加：

```env
WEBUI_USERNAME=admin
WEBUI_PASSWORD=change-me
```

然后重启：

```bash
sudo systemctl restart mosdns-webui
```

## 服务管理

```bash
sudo systemctl status mosdns-webui --no-pager
sudo systemctl restart mosdns-webui
sudo journalctl -u mosdns-webui -n 100 --no-pager
```

## mosdns 写入路径

WebUI 会写入或管理这些路径：

```text
/etc/mosdns/config.yaml
/etc/mosdns/webui-config.json
/etc/mosdns/assets/
/etc/mosdns/rules/
/etc/mosdns/hosts/
/etc/cron.d/mosdns-asset-sync
/usr/local/bin/mosdns-sync-assets
/var/lib/mosdns/
/var/log/mosdns-webui/
```

当监听端口配置为 `53` 且启用 mosdns 时，WebUI 会把 `/etc/resolv.conf` 接管到 mosdns 监听地址，并在第一次接管前备份到：

```text
/etc/resolv.conf.mosdns.bak
```

禁用 mosdns 时会尝试恢复该备份。

## 本地开发

本地开发需要 Node.js 20.19+：

```bash
npm install
npm run dev
```

默认开发服务：

```text
http://127.0.0.1:3000
```

（容器或生产服务可通过 `PORT` 环境变量自定义端口，如离线安装脚本默认配置为 `8080`。）

代码检查、类型检查与构建：

```bash
npm run lint
npm run typecheck
npm run build
```

注意：`scripts/install.sh` 面向已经构建好的离线包目录，源码目录中通常不直接运行它。
