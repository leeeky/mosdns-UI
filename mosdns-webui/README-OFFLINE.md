# mosdns WebUI 离线包

离线包面向 Debian/Ubuntu systemd 系统。目标机器安装时不会联网，不会执行 `apt-get`，不会执行 `npm install`，也不要求系统预先安装 Node.js、npm、mosdns 或 `dig`。

包内已经包含：

- WebUI 前端构建产物
- 已打包的 Node.js 后端
- Linux Node.js 运行时
- Linux mosdns 二进制
- 默认规则资产
- `mosdns-webui.service` 和 `mosdns.service`
- 离线安装脚本

## 构建离线包

在有网络的构建机上执行：

```bash
npm run package:offline
```

默认构建 `linux-x64` 包。如需 ARM64：

```bash
TARGET_ARCH=linux-arm64 npm run package:offline
```

产物在 `release/`。安装时上传 `.tar.gz` 和可选的 `.sha256` 校验文件即可：

```text
mosdns-webui-<version>-linux-x64.tar.gz
mosdns-webui-<version>-linux-x64.tar.gz.sha256
```

## 离线安装

把 `.tar.gz` 上传到目标 Debian/Ubuntu 机器后执行：

```bash
tar -xzf mosdns-webui-<version>-linux-x64.tar.gz
cd mosdns-webui-<version>-linux-x64
sudo bash scripts/install.sh
```

自定义端口：

```bash
sudo PORT=8090 bash scripts/install.sh
```

安装时启用浏览器 Basic Auth：

```bash
sudo WEBUI_USERNAME=admin WEBUI_PASSWORD=change-me bash scripts/install.sh
```

安装完成后访问：

```text
http://<服务器IP>:8080
```

## 运行说明

安装脚本会把应用复制到 `/opt/mosdns-webui`，写入 WebUI 和 mosdns 的 systemd 服务，并用包内的 `runtime/node/bin/node` 和 `vendor/mosdns/mosdns` 运行服务。

页面里的“同步规则资产”按钮用于从互联网更新规则列表；离线环境可以不使用它，安装包已经带有一份默认规则资产。

## 安装内容

默认安装到：

```text
/opt/mosdns-webui
/etc/mosdns-webui.env
/etc/systemd/system/mosdns-webui.service
/etc/systemd/system/mosdns.service
/etc/mosdns/
/var/lib/mosdns/
/var/log/mosdns-webui/
```
