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

Curve 邀请试用环境已在 [curve.pbpacer.com](https://curve.pbpacer.com/) 上线。首发于 2026-11-30 21:59（北京时间），应用镜像为 `curve-web:db5f973`，服务器记录的 OCI manifest 为 `sha256:b197ab9c4b5c3f8321b55398fd4041a446f82e8d4a268ed9952d1b7087b18e8d`。

| 项目 | 线上配置 |
| --- | --- |
| 应用目录与发布参数 | `/opt/curve`，`release.env` |
| 容器及端口 | `curve-production-web-1`，仅绑定 `127.0.0.1:18082` |
| 数据卷与数据库 | `curve-production_curve_data`，`/app-data/curve.sqlite` |
| Caddy 站点 | `/etc/caddy/conf.d/curve.caddy` |
| 共享入口切换快照 | `/opt/curve/rollbacks/20261130T215909-db5f973` |
| 自动备份 | `curve-backup.timer` 每天北京时间 04:10，宿主机私有备份在 `/opt/curve/backups/` |

新增 Curve 站点前验证了完整 Caddy 配置。重载前等待既有 HTTPS 和上游连接释放。切换前后 PB Pacer、Suica 首页均为 `200`，其余探测响应、Caddy 主进程、既有站点配置和既有容器标识与基线一致。

公网验收通过 HTTP 到 HTTPS 的 `308` 跳转、TLS 证书校验和静态资源加载。专用验收账号覆盖单次邀请码、HTTPS 会话 Cookie、学习引导、认读判分、MP3 分段播放、恢复听辨断点和注销。PB Pacer 与 Suica 首页也通过了公网复查。

### 生产包与演练

从通过测试的提交构建 `linux/amd64` 镜像，镜像包含 SQLite 运维命令、Next.js 生产产物和日语内容。共享主机导入已构建镜像。以下是在 Windows 开发机上用隔离数据卷的演练命令。

```powershell
$env:CURVE_IMAGE = 'curve-web:m1-rehearsal'
$env:CURVE_HOST_PORT = '18092'
docker build --platform linux/amd64 --tag $env:CURVE_IMAGE .
docker compose -f compose.production.yaml -p curve-pilot-rehearsal up -d --wait
Invoke-RestMethod 'http://127.0.0.1:18092/api/health'
docker compose -f compose.production.yaml -p curve-pilot-rehearsal stop
```

生产包使用独立的 `curve-production` Compose 项目、网络和 `curve_data` 卷。应用以 `node` 用户运行，容器上限为 0.75 vCPU 和 512 MiB，日志保留三份各 10 MB。SQLite 位于 `/app-data/curve.sqlite`。`/api/health` 在内容和 SQLite 就绪时返回 `200`，生产登录接口限制每来源及容器的认证请求速率。生产 Cookie 使用 HTTPS `Secure` 标记。

2026-11-30 本地演练通过。实际生产镜像完成邀请注册、学习、MP3 分段读取和认证限流检查。在线备份后，停用应用并恢复到新文件，再启动时能登录同一测试用户并从听辨断点继续。原库保留。Curve 站点配置通过 Caddy 2.11.9 本地校验。

### 接入与回滚

1. 在共享主机的 `/opt/curve` 放置镜像与 [生产 Compose](../compose.production.yaml)。用 Curve 专用发布环境文件指定 `CURVE_IMAGE`，保留 `127.0.0.1:18082` 回源。启动后确认健康接口和匿名学习接口能正确响应。
2. 记录现有 PB Pacer 与 Suica 的访问和重连表现。确认 `/etc/caddy/conf.d/curve.caddy` 可新增，保存当前配置快照。使用 [Curve 站点文件](../deploy/curve.caddy)。按共享 Caddy 小节验证合并后的完整配置，在合适窗口重载，并重新核对现有站点。
3. 验证 Curve 的公网 HTTPS、匿名访问限制、邀请码注册、作答和音频。通过容器内 `npm run invite:create` 生成单次邀请码，交给受邀用户。记录镜像标识和实测结果。
4. 首次接入回滚时，将 Curve 站点文件移出 `conf.d`，验证并重载 Caddy，然后停止 Curve 的 Compose 服务。保留 SQLite 卷与镜像。后续版本回滚可先将 `CURVE_IMAGE` 指回已验证版本，再以同一流程验证健康和数据。

共享 Caddy 重载可能让其他站点的 WebSocket 断开并重连。Curve 的接入使用独立站点文件，资产和数据库由 Curve 自己的容器管理。[Caddy 重载与 WebSocket](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming)

### SQLite 备份与恢复

在 `/opt/curve` 用当次发布所用的 Compose 环境文件。约定 `release.env` 只包含 Curve 专用发布参数。备份可在运行期间生成，工具会校验完整性并拒绝覆盖旧文件。备份完成后，将快照复制到独立备份存储。以下文件名须用本次实际备份名替换。

```bash
docker compose --env-file release.env -f compose.production.yaml exec -T web \
  npm run db:backup -- /app-data/backups/curve-20261130.sqlite
docker compose --env-file release.env -f compose.production.yaml cp \
  web:/app-data/backups/curve-20261130.sqlite ./curve-20261130.sqlite
```

恢复时保留当前数据库。将验证过的快照放在 Curve 数据卷内，停止应用，然后将快照恢复成同一卷内的**新文件**。通过 `CURVE_DB_PATH` 切换。健康和作答验证完成后再接受新写入，需要回退时可以恢复原路径。

```bash
docker compose --env-file release.env -f compose.production.yaml stop web
docker compose --env-file release.env -f compose.production.yaml run --rm --no-deps web \
  npm run db:restore -- /app-data/backups/curve-20261130.sqlite /app-data/curve-restored.sqlite
```

在 `release.env` 设置 `CURVE_DB_PATH=/app-data/curve-restored.sqlite`，再用同一文件运行 `up -d --wait`。恢复旧快照会回退该快照之后的邀请码兑换、会话和学习记录。需要恢复时，先保全当前库，再核对恢复后的账号与作答状态。[Node.js SQLite 备份 API](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html#sqlitebackup-sourcedb-path-options)

每天的备份由 [Curve 定时单元](../deploy/curve-backup.timer)执行。脚本检查可用磁盘空间，复制并比对 SHA-256 后才发布宿主机副本。备份目录权限为 `0700`，文件权限为 `0600`。上线验收后的快照通过 `PRAGMA quick_check`，确认包含验收账号与作答记录。备份保存在同一台宿主机，历史备份由运维人员管理。[备份脚本](../deploy/backup.sh)
