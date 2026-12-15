# mosdns WebUI 离线包

离线包面向 Debian/Ubuntu systemd 系统。目标机器安装时不会联网，不会执行 `apt-get`，不会执行 `npm install`，也不要求系统预先安装 Node.js、npm、mosdns 或 `dig`。

包内已经包含：

- WebUI 前端构建产物：`dist/`
- WebUI 后端生产包：`dist-server/`
- Node.js 运行时：`runtime/node/bin/node`
- mosdns 二进制：`vendor/mosdns/mosdns`
- 默认规则资产：`defaults/assets/`
- 离线安装脚本：`scripts/install.sh`
- systemd 服务模板：`deploy/mosdns-webui.service`

## 安装

```bash
tar -xzf mosdns-webui-0.1.0-linux-arm64.tar.gz
cd mosdns-webui-0.1.0-linux-arm64
sudo bash scripts/install.sh
```

安装完成后访问：

```text
http://<服务器IP>:8080
```

自定义端口：

```bash
sudo PORT=8090 bash scripts/install.sh
```

安装时启用浏览器 Basic Auth：

```bash
sudo WEBUI_USERNAME=admin WEBUI_PASSWORD=change-me bash scripts/install.sh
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
