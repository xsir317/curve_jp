# 服务器运维

## 服务器与访问

| 项目 | 当前值 |
| --- | --- |
| 云厂商、主机名 | 雨云，`RainYun-Wgb9Ivct` |
| 公网入口 | `154.21.200.170`，TCP 22 为 SSH，TCP 80/443 为 Caddy |
| 规格 | amd64，2 vCPU，约 2 GiB 内存，40 GiB 系统盘 |
| 系统时区 | `Asia/Shanghai` |
| SSH 管理账号 | `root`，使用已授权公钥 |
| SSH 主机指纹 | ED25519 `SHA256:ZlIj7K4zbaeOO2wdMBQEf3IHipTW2SIfyJG1Er2cszw` |

Windows PowerShell 从保存了本机专用私钥和已核验主机密钥的环境登录。

```powershell
ssh -p 22 -i "$env:USERPROFILE/.ssh/codex-new-server-20261113" `
  -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes `
  -o "UserKnownHostsFile=$env:USERPROFILE/.ssh/codex-new-server-20261113.known_hosts" `
  root@154.21.200.170
```

首次在另一台电脑连接，或服务器重装导致主机指纹变化时，从雨云控制台运行 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`，核对后再更新本机信任记录。账号公钥位于 `/root/.ssh/authorized_keys`，私钥和服务器口令保存在管理端。

## 系统版本与初始化记录

2026-11-13 升级 118 个 Debian 软件包，安装完整版 Vim，重启后复验运行内核和 SSH。APT 模拟升级显示 0 个待更新软件包。

| 组件 | 服务器实测版本 |
| --- | --- |
| Debian | 13.7（trixie） |
| 运行内核 | `6.12.116+deb13-amd64` |
| OpenSSH Server | `1:10.0p1-7+deb13u4` |
| Vim | 9.1，Debian 包 `2:9.1.1230-2+deb13u2` |
| Docker Engine / Compose | 29.9.3 / 5.7.1 |
| containerd / Buildx | 2.4.2 / 0.39.0 |
| 宿主机 Caddy | 2.11.9 |
| 应用运行时与 PostgreSQL | Node.js 22.23.3 / PostgreSQL 16.16 Alpine |

APT 主仓库由云镜像配置在 `/etc/apt/sources.list`，使用中科大 Debian 镜像。新增 `/etc/apt/sources.list.d/debian-updates.sources`，通过 Debian 官方仓库接收 `trixie-updates` 和 `trixie-security`，使用 Debian 归档密钥验证。[Debian 软件源说明](https://www.debian.org/releases/trixie/release-notes/upgrading.en.html)

SSH 设置保存在 `/etc/ssh/sshd_config.d/10-disable-password.conf`，其中 `PasswordAuthentication no` 和 `KbdInteractiveAuthentication no`。重启后重新验证了 root 公钥登录，服务端只提供公钥认证。

云镜像自带的 `rc-local.service` 在升级前已报失败。重启日志显示 `growpart` 返回 `NOCHANGE`，根分区已占满系统盘，网卡和 SSH 服务均正常。

## 主机维护与排障

在服务器的 root shell 执行。先看待升级包及是否涉及移除软件，再执行升级。安装新内核时，重启后复查 `uname -r` 和 SSH 连通性。

```bash
apt-get update
apt-get -s full-upgrade
apt-get --no-remove full-upgrade
dpkg --audit
cat /etc/debian_version
uname -r
dpkg-query -W vim openssh-server linux-image-amd64
systemctl --failed
```

SSH 主配置为 `/etc/ssh/sshd_config`，本机附加设置位于 `/etc/ssh/sshd_config.d/`。修改后先运行 `sshd -t`，再运行 `systemctl reload ssh`，保留旧会话并用新会话验证。用 `sshd -T` 查看有效配置，用 `journalctl -u ssh -n 50 --no-pager` 查看可用日志。SSH 无法连接时，从雨云控制台检查网卡、路由和 `systemctl status ssh`。[Debian OpenSSH 手册](https://manpages.debian.org/trixie/openssh-server/sshd.8.en.html)

## 容器运行环境和 Swap

2026-11-13 通过 [Docker 官方 Debian 仓库](https://docs.docker.com/engine/install/debian/)安装 Docker Engine、containerd、Compose 和 Buildx。仓库定义为 `/etc/apt/sources.list.d/docker.sources`，签名密钥为 `/etc/apt/keyrings/docker.asc`。Docker 和 containerd 已设为开机启动，Docker CLI 使用本机 Unix socket。

`/swapfile` 分配 2 GiB，归 root 所有，权限为 `0600`。`/etc/fstab` 中的 Swap 条目已生成 `swapfile.swap`，并加入 `swap.target`。可用以下命令复核版本、服务和 Swap。

```bash
docker version
docker compose version
systemctl is-active docker containerd nftables
systemctl is-enabled docker containerd nftables
swapon --show
free -h
```

临时 BusyBox Compose 服务已验证拉取、启动、健康检查和本机访问。测试结束后已清理容器和网络。应用镜像与业务服务待发布。

## 公网防火墙

主机通过 `nftables.service` 从 `/etc/nftables.conf` 加载 `inet pbpacer_firewall`，已设为开机启用。公网网卡为 `ens18`。入站默认丢弃，仅允许 TCP 22/80/443、回环、已建立及关联连接、ICMP/ICMPv6。公网新建的转发连接也默认丢弃，包括 Docker 发布端口的 DNAT 流量。已用公网新会话复验 SSH，并用临时 Docker 端口验证本机可访问、公网请求被转发链丢弃。

Docker 使用默认 iptables 后端，Debian 的 iptables 使用 nft 兼容层。防火墙配置只替换自己的表，`/etc/systemd/system/nftables.service.d/10-preserve-docker-rules.conf` 清除了发行版服务的全量清空操作。实测重载防火墙后，Docker 端口转发规则及本机访问仍然有效。[Docker 防火墙说明](https://docs.docker.com/engine/network/firewall-iptables/)

- 调整前保留当前 SSH 会话和配置备份，确认雨云控制台可用。先用 `nft -c -f` 检查规则，设置定时回退，再重载。用新的公网 SSH 会话和相关端口复验后取消回退。
- TCP 80/443 由宿主机 Caddy 监听。公网到 Docker 的新建转发连接继续丢弃。Caddy 管理端口 `127.0.0.1:2019` 仅供本机使用。
- PostgreSQL 和 API 保持在 Compose 容器网络，数据库运维从主机使用 `docker compose exec`。如确需宿主机客户端直连，端口只绑定 `127.0.0.1`。Docker API 继续使用本机 socket。

## 公网域名

2026-11-13 通过公共解析器 `1.1.1.1` 核对。三个名称均解析到 `154.21.200.170`，查询未返回 AAAA 地址。

| 名称 | DNS 记录 |
| --- | --- |
| `pbpacer.com` | A → `154.21.200.170` |
| `curve.pbpacer.com` | CNAME → `pbpacer.com` |

## 共享 Caddy 入口

2026-11-13 从 [Caddy 官方稳定仓库](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)安装宿主机 Caddy 2.11.9。仓库配置为 `/etc/apt/sources.list.d/caddy-stable.sources`，签名密钥为 `/etc/apt/keyrings/caddy-stable.asc`。服务由 systemd 开机启动，证书及续期状态由 Caddy 保存在 `/var/lib/caddy/.local/share/caddy/`。

主配置 `/etc/caddy/Caddyfile` 如下。HTTP/1.1 和 HTTP/2 使用 TCP，防火墙无需开放 UDP 443。

```caddyfile
{
	servers {
		protocols h1 h2
	}
}

import conf.d/*.caddy
```

两个域名均由 Caddy 管理 Let's Encrypt 证书，HTTP 返回 308 跳转到原域名的 HTTPS。浏览器使用 app 域名的同源 `/api/*`。

Suica 已上线，独立站点文件为 `/etc/caddy/conf.d/suica.caddy`，上游为 `127.0.0.1:18081`。共享 Caddy 重载可能影响 Suica 的 WebSocket。重载前核对上游连接，切换后复查 Suica 健康接口。PB Pacer 日常应用发布沿用固定的回环上游。

站点文件由 `root:caddy` 持有，权限为 `0640`。保留上一个可用配置，按 Caddy 服务账号校验，重载后复查各域名。

```bash
runuser -u caddy -- caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
journalctl -u caddy -n 50 --no-pager
```

## Curve

Curve 使用 `curve.pbpacer.com`。2026-11-30 只读 SSH 核对确认该域名已解析到共享主机，Docker 与 Caddy 均在运行，Curve 站点和容器待部署。

接入时使用独立 Compose 项目、SQLite 数据卷和回环上游。Caddy 新增独立站点，变更前核对端口和现有站点，验证配置与回滚步骤。当前验证覆盖[本地开发环境](development.md)和共享主机的只读检查。
