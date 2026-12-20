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

Curve 的主域名和过渡期旧域名由 Caddy 管理证书和跳转，具体路由见 [Curve 站点文件](../deploy/curve.caddy)。站点文件由 `root:caddy` 持有，权限为 `0640`。保留上一个可用配置，按 Caddy 服务账号校验，重载后复查 Curve 的公网入口和相关跳转。

```bash
runuser -u caddy -- caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl reload caddy
journalctl -u caddy -n 50 --no-pager
```

## Curve

Curve 邀请试用环境的默认入口是 [curve.ku10.com](https://curve.ku10.com/)，旧域名在过渡期以 301 跳转到新域名。2026-11-30 21:59（北京时间）首发使用 `curve-web:db5f973`，服务器记录的 OCI manifest 为 `sha256:b197ab9c4b5c3f8321b55398fd4041a446f82e8d4a268ed9952d1b7087b18e8d`。

2026-12-14，维护者确认 Suica 和 PB Pacer 已自行下线。Curve 的例行发布和运行检查以本项目的容器、回源端口、公网入口、课程和备份为范围。

2026-12-15，维护者确认 Family 与 Curve 共用此服务器。两项目独立管理应用目录、服务、回源端口、数据及站点路由。Curve 的发布、备份、回退和清理限定在本项目资源内。涉及共享 Caddy 配置时，仅调整 Curve 的路由，重载前校验整份配置并核对 Family 的路由定义保持原样。

| 项目 | 线上配置 |
| --- | --- |
| 应用目录与发布参数 | `/opt/curve`，`release.env` |
| 容器及端口 | `curve-production-web-1`，仅绑定 `127.0.0.1:18082` |
| 数据卷与数据库 | `curve-production_curve_data`，`/app-data/curve.sqlite` |
| 只读教学内容 | `/opt/curve/content-releases/n5-2026-12-19-r9` 挂载到 `/app-n5-content`。用 `CURVE_N5_CONTENT_SOURCE` 选择当前版本，用 `CURVE_N5_HISTORY_SOURCE=/opt/curve/content-releases/history-2026-12-19` 保留历史课次录音。 |
| 只读 N4 课程 | `/opt/curve/content-releases/n4-2026-12-19-r2` 挂载到 `/app-n4-content`，由 `CURVE_N4_CONTENT_SOURCE` 选择课程版本。目录包含课程、审定素材 SQLite 和定稿录音。 |
| 只读 N3 课程 | `/opt/curve/content-releases/n3-2026-12-19-r8` 挂载到 `/app-n3-content`，由 `CURVE_N3_CONTENT_SOURCE` 选择。 [学习入口](api/client-guide.md#学习入口与状态) |
| 只读 N2、N1 课程 | `/opt/curve/content-releases/advanced-2026-12-19-r21` 挂载到 `/app-advanced-content`，由 `CURVE_ADVANCED_CONTENT_SOURCE` 选择，`CURVE_ADVANCED_CONTENT_SHA256` 校验两级共用的数据库。 [上线记录](#2026-12-19-起步至-n1-习题与学习交互上线) |
| 只读基础录音 | `/opt/curve/content-releases/legacy-audio-2026-12-05-r1` 挂载到 `/app/content/audio`，由 `CURVE_LEGACY_AUDIO_SOURCE` 选择。旧音频地址继续有效。 |
| 只读影视清单 | `/opt/curve/media-content` 挂载到 `/app-media-content`，由 `CURVE_MEDIA_CONTENT_SOURCE` 配置。正式清单及按摘要保存的版本按[影视清单独立发布](release.md#影视清单独立发布)更新。 |
| Caddy 站点 | `/etc/caddy/conf.d/curve.caddy` |
| 共享入口切换快照 | `/opt/curve/rollbacks/20261130T215909-db5f973` |
| 自动备份 | `curve-backup.timer` 每天北京时间 04:10，宿主机私有备份在 `/opt/curve/backups/` |

Curve 的 Caddy 配置向应用传递 `X-Curve-Client`，供生产登录和注册按来源限流。新版本在缺失或无效时返回 503，并在应用日志记录 `curve.auth.client_source_unavailable` 警告类别。健康检查、会话读取和注销无需这个请求头。 [Caddy 站点配置](../deploy/curve.caddy)

起步课和正式课的线上内容报错按来源独立增量提取，处理过程及验收结果登记在[线上反馈台账](online-feedback.md)。

基础录音已随 N3 迁入独立只读目录。线上验收对照了原镜像的公开假名录音和旧课录音。后续独立变更按文件摘要发布。 [内置录音迁出与差量更新](release.md#内置录音迁出与差量更新) · [N3 上线记录](#2026-12-05-n3-正式文字课程上线)

新增 Curve 站点前验证了完整 Caddy 配置。重载前等待既有 HTTPS 和上游连接释放。切换前后 PB Pacer、Suica 首页均为 `200`，其余探测响应、Caddy 主进程、既有站点配置和既有容器标识与基线一致。

公网验收通过 HTTP 到 HTTPS 的 `308` 跳转、TLS 证书校验和静态资源加载。专用验收账号覆盖单次邀请码、HTTPS 会话 Cookie、学习引导、认读判分、MP3 分段播放、恢复听辨断点和注销。PB Pacer 与 Suica 首页也通过了公网复查。

### 2026-12-01 邀请试用更新

北京时间 06:53 部署 Git 提交 `f4613d1e7d88`，生产镜像为 `curve-web:f4613d1e7d88`，OCI manifest 为 `sha256:45a284dc03d4ea8d732ccba5aa41bc074b4c06567953b68cd8558ce84b11f003`。本次按发起人确认使用 `CURVE_CONTENT_SCOPE=trial`。五十音图、修订音频、学习进度和首批三节起步课随邀请试用开放。音频和文本的人工状态仍按[复核清单](content-review.md)记录。

- 从干净 Git 导出构建的 `linux/amd64` 镜像通过本地回归，76 项测试通过。隔离环境实测旧账号与听辨断点升级后可继续，新版写入的课次回退后仍可播放、作答，再升级后可读回两版记录。
- 通过已核验主机密钥的 SCP 传输压缩归档，实际传输 328,041,862 字节，耗时 487 秒。两端归档 SHA-256 为 `f92e110e4ce1d2d2e12dc388a112a0630483300c4c5dd2fdc113c1f9c9a2b8eb`。
- 切换前生成快照 `/opt/curve/backups/curve-20261201T065308+0800-JgJ2nwrj.sqlite`，SHA-256 为 `d6b7c4696aed8c27e9a22050b3d6f49d4fcca287c97a18447a3b369badd09c8d`。上一版发布参数和 Compose 保存在 `/opt/curve/rollbacks/20261201T065248-f4613d1e7d88.NRpXhSbB`。只重建 Curve 的 `web`，保留同一数据库路径、卷和回环端口。发起切换至健康和服务器侧验收用时 6 秒。
- 公网验收覆盖 HTTPS 跳转和会话、邀请码注册、作答续学、365 天活动、起步课与报错的访问条件，以及修订版「へ」MP3 的完整字节和分段请求。PB Pacer 与 Suica 的探测结果和容器标识与切换前一致，Caddy 进程和配置哈希一致。生产保留新版本，回退在隔离环境演练。

### 2026-12-01 课程单音修订

北京时间 07:46，按项目发起人的复听结论将「え／エ」「お／オ」「へ／ヘ」修订版用于试用课程、旧课次续学和五十音图。生产镜像为 `curve-web:54a682334e47`，OCI manifest 为 `sha256:c02982e93a8b013b826e0b25df65fe9a09fa3c406adf55e85f55f1f09b9c3dac`。本次沿用现网的 `trial` 开放范围。

- 77 项测试通过。隔离环境使用实际上一版镜像、独立账号和数据卷，覆盖旧课次、新课次和三段课程音频的完整字节及分段响应。回退后上一版仍可正常读写同一测试卷，再升级后保留回退期间的作答记录。
- 本次试用差量传输，上传 26,822,714 字节用时 30 秒。服务器从已核验的上一版归档复用 717,646,834 字节，重建的候选 tar 与本地构建归档 SHA-256 一致，为 `5e48af548791ac4cf4f2a61aab782c164f654cd6946aa7fc9bc01885a34621cc`，随后用标准 Docker 导入。
- 切换前的 SQLite 快照为 `/opt/curve/backups/curve-20261201T074622+0800-5OIq047l.sqlite`，SHA-256 为 `e377dfa336f2bf7897985ec5810bdd95974262cfa905ecfbd8ea790f1299383f`。上一版配置在 `/opt/curve/rollbacks/20261201T074608-54a682334e47.8BFG6EGI`。
- 只重建 Curve 的 `web`，服务器侧切换与验收用时 6 秒。共享 Caddy 的进程和配置哈希前后一致。PB Pacer、Suica 的同组探测结果和容器标识前后一致。
- 公网核验五十音图三段录音的完整字节、HEAD 和 Range。使用邀请账号走通正常日课，确认「え」「お」在新学、认读反馈和恢复听辨时都返回复听通过的文件。定时备份仍为启用状态。

### 2026-12-01 邀请试用音频定稿

北京时间 10:08 发布 Git 提交 `d38e71c4358d`，生产镜像为 `curve-web:d38e71c4358d`，OCI manifest 为 `sha256:3481998957b11ef7be17108d9a601066af1fcc838611ae179cbc8435130a5b32`。沿用现网的 `trial` 开放范围。已确认的 98 张修订卡接入五十音图、假名课程、辨音、词汇和起步课。`#046「ん／ン」` 采用「パン」的尾音。[定稿记录](content-review.md#2026-12-01-邀请试用音频定稿)

- 干净提交构建的 `linux/amd64` 镜像对应 83 项通过的回归测试，类型与内容校验通过。隔离环境在同一 SQLite 卷运行上一版、候选、回退和再升级，验证旧课次、起步课及回退期间的作答可延续。104 个定稿地址通过完整字节、HEAD 和 Range 校验，另检验了 4 个旧版假名兼容地址和 `published` 门禁。
- SCP 差量传输 26,733,078 字节，用时 36 秒，复用 717,646,834 字节的旧镜像层。服务器重建归档和本地归档的 SHA-256 均为 `e1f66fbba7bdb3fa033620bfdbb7b62eceff40c0b5c1d9fcd3a5120916b87269`。
- 切换前备份为 `/opt/curve/backups/curve-20261201T100828+0800-ZeFyLNQq.sqlite`，SHA-256 为 `81a88a3d17542d045ad229cbb347f543a54796bfff0e4d643e69556ac0b5cb40`。上一版镜像 `curve-web:54a682334e47` 的配置保存在 `/opt/curve/rollbacks/20261201T100814-d38e71c4358d.OHGlnGIi`。
- 只重建 Curve 的 `web`，沿用原 SQLite 路径、数据卷和回环端口。切换到容器健康并通过服务器侧验收用时 5 秒。Caddy 进程、配置哈希、PB Pacer 和 Suica 的容器标识及探测结果前后一致。两个站点的公网首页均为 `200`。
- 公网检查通过 HTTP 到 HTTPS 的 `308` 跳转、匿名访问限制、一次性邀请码、会话注销、正常日课及 365 天活动。五十音图引用正确，104 个定稿录音地址通过完整字节、HEAD 和 Range 校验。新学、认读反馈和恢复听辨均返回已确认的「え」「お」录音。自动备份定时器仍处于启用状态。

### 2026-12-01 统一旧课次和兼容录音

北京时间 10:45 上线 `curve-web:c3c9da19b0e7`，OCI manifest 为 `sha256:fbfaf48088ec487579467610f697d025d7486dc7bad7a5dd66428156305c2e2d`。发布前只读统计确认两节未完成课次的当前题目还会返回首发录音。本次修复旧课次的音频选择，同时覆盖 91 个首发 MP3 地址及 7 个词汇别名文件。首发录音的哈希在现用音频目录中已无匹配。生产继续使用 `trial`。 [复核记录](content-review.md#2026-12-01-旧课次与通用音频地址)

- 86 项测试、类型及内容校验通过。隔离环境从实际首发镜像建立旧格式课次，重现了正式学习页取旧录音。候选版的新学、认读反馈、听辨、长音和浊音播放与试听定稿一致。`trial` 验证 107 个兼容地址，`published` 验证该范围允许的 91 个兼容地址。隔离同卷回退后可继续作答，再升级后保留课次、题目、进度和回退期间的作答。
- 限速 SCP 传输 26,856,743 字节，用时 36 秒，复用 717,646,834 字节的旧镜像层。两端候选归档 SHA-256 一致，为 `99b2e66dc8365918ed6fb97d3732332e34d1b1d3505882329f2d2b7351889793`。
- 切换前备份为 `/opt/curve/backups/curve-20261201T104533+0800-UfNCaxtb.sqlite`，SHA-256 为 `8c2c8cb04018c3acd78608e350a6f8782bbec1b81463055e93f07eb0b79c8c0e`。上一版配置保存在 `/opt/curve/rollbacks/20261201T104520-c3c9da19b0e7.FeW8g83t`。
- 仅重建 Curve 的 `web`，沿用原 SQLite 路径、数据卷和回环端口。切换与服务器侧健康验证用时 6 秒。Caddy 主进程和配置哈希、PB Pacer 与 Suica 的容器标识及探测结果均与发布前基线一致。
- 生产容器内 959 个 MP3 的整体指纹与验收通过的内容包一致。公网 107 个兼容地址的完整 GET、HEAD 和 Range 均与试听定稿匹配。通过一次性邀请码测试「今日」里「あいうえお」的新学、认读反馈和续学，音频与试听字节一致，进度和作答活动按预期记录。公网入口、静态资源、匿名限制和邻站首页通过复查。

### 2026-12-02 学习流程及内容审核发布

北京时间 13:19:20 上线 `curve-web:66954ccc8664`，OCI manifest 为 `sha256:98d467220ebbc658f8cb82dc9232afc328928fe0c374f1785e1d2325709103ad`，镜像配置摘要为 `sha256:5abb9f5c857dd886acb8a631bf3b5e368c5c4db9b0b3ef81e59e0cd502daea09`。沿用 `trial`，正式起步课仍为三节，完成前三节后可在手册读第 4 课的三句已审对话。常规期入口按现网配置锁定。[文字试点](content.md#文字先行试点)

- 从干净 Git 导出构建 `linux/amd64` 镜像，试用和发布范围各 229 项测试通过，内容、复核表和类型检查通过。用实际旧版 `c3c9da19b0e7` 在隔离卷验证 SQLite v0 升 v9、旧课次续做、回退写入与再升级。新版创建的课次在回退前先备份，再补齐旧版识别的音频路径，旧版可以播放原音频并继续作答。
- 隔离环境核对 780 个既有获准录音地址的完整 GET、HEAD 和 Range。80 个草稿例句直链通过关闭检查。隔离用例还验证了三节课完成后开放第 4 课的手册文字。
- 限速 SCP 传输的差量包为 272,678,195 字节，耗时 462 秒。复用 235,707,990 字节的旧镜像层。服务器重建归档与本地 SHA-256 一致，为 `16e8687ee543174c9d18c70826d1c1dfe77ef4a378cb8cfea117e83020726340`。
- 切换前备份为 `/opt/curve/backups/curve-20261202T131910+0800-LWZ9mPQj.sqlite`，SHA-256 为 `d6e54e1a12392de77d61cf2824a49bc7a68214466d4b4af9ed9a878982b72e7e`。上一版镜像引用、配置和回退参数保存在 `/opt/curve/rollbacks/20261202T131848-66954ccc8664.FeOR6s6m`。切换到健康并通过服务器侧检查用时 7 秒。
- 生产只重建 Curve 的 `web`，沿用原数据库路径、卷及回环端口。SQLite 结构版本为 9，完整性、外键、旧学习记录和事件补录检查通过。备份定时器仍启用。Caddy 主进程和配置哈希、PB Pacer 与 Suica 的容器和探测结果均与基线一致，两个邻站公网首页均返回 200。
- 公网通过 HTTPS 跳转、页面和静态资源、试用入口及匿名访问限制检查。抽验的既有假名和 N5 录音可完整下载和分段播放，字节与试听定稿一致。抽验的草稿例句和固定听力直链返回 404。
- 用一次性邀请码验证公网注册、设置、假名新学与认读、音频和进度记录。退出后从新会话登录，恢复到同一个听辨断点。新账号仍需满足起步和片假名课的前置条件，常规期接口保持锁定。

### 2026-12-03 N5 核心起步课上线

北京时间 01:56:01 启动 `curve-web:487b4a5c25de`，OCI manifest 为 `sha256:d95c76287ac7a8957472d44edf9e1f07ce31865d00d91870b4744fb24089d2ca`，镜像配置摘要为 `sha256:eae89f88811115696df4c9568ed0ebe2f8335cda9cbf6335b9bd289d275ac8cf`。邀请试用开放第 1 至第 25 课。第 26 至第 34 课保留为后续选修，常规期入口仍受现网配置控制。[N5 内容盘点](content.md#n5-内容盘点)

- 教学库与 MP3 首次单独挂载，当前版本为 `n5-2026-12-03-r3`。清单 SHA-256 为 `8ae7d1cd0bab41f88a1def44abadc67f9572f033ac0ad70082f3068f51bdb108`，教学 SQLite SHA-256 为 `eb0851c3e2ad6a7c25f8bed9d006fdccb1a99732ec8208f97a9d9785a2bba977`。宿主机复算 876 份 MP3 和 882 条录音关联，在暂存目录校验后以只读权限安装。
- 首次完整教学包传输 38,942,586 字节。程序镜像的限速 SCP 差量为 33,460,865 字节，耗时约 82 秒，复用 759,466,482 字节的旧镜像层。重建归档 SHA-256 为 `26b8b2cf88f7f88c8ffa2ab5d4d42ce010cdc4a256c3f7289f21bf02bea8b0dc`，与本地一致。
- 本地 239 项测试、类型检查和挂载前后的内容校验通过。隔离环境使用实际旧镜像学习前三课，升级后续学第 4 课，回退期间继续写入假名作答，再升级后恢复第 4 课断点并完成听写与替换，解锁第 5 课。
- 生产切换前备份为 `/opt/curve/backups/curve-20261203T015555+0800-HALlouNP.sqlite`，SHA-256 为 `cef95ca234693e4c2b1612232225eac5c59c22286618778ae1e1123220fd48bb`。上一版镜像和 Compose 参数记录在 `/opt/curve/rollbacks/20261203T015526-487b4a5c25de.NPZ64bkX`。仅重建 Curve 的 `web`，校验用时 9 秒。沿用原学习数据卷及回环端口，SQLite 结构版本仍为 9，完整性及外键检查通过。
- 生产核对了只读教学挂载、容器健康和自动备份定时器，以及第 4 课四段录音的完整 GET、HEAD 和 Range。Caddy 进程与配置、邻站容器标识及探测结果均与发布前一致。生产保留新版本，回退在隔离环境演练。
- 公网验收覆盖 HTTPS 跳转、页面、静态资源、匿名访问限制和既有录音。第 4、8、25 课共抽验 11 段新挂载录音，GET 和 Range 字节与试听定稿一致，HEAD 返回正确音频类型。PB Pacer 与 Suica 公网首页均返回 200。
- 专用验收账号通过一次性邀请完成注册，确认起步课显示总数为 25，前置条件照常校验。通过假名作答、进度检查和重新登录后恢复听辨断点。既有账号进入第 4 课的验证在隔离环境完成。

### 2026-12-03 N5 全量日课上线

北京时间 10:27 发布 `curve-web:05762b69195d`，OCI manifest 为 `sha256:c340556ee0666497cdc56f24cea90a974fd876063b047d34fe684c64792bb849`。沿用邀请试用范围并启用常规期。完成平假名出口和 25 节核心课后，可进入 N5 日课及第 26 至第 34 节选修。片假名词及固定听读分别按学习记录开放。

- 现网由教学包 r3 切到 r7。服务器复用已有 876 份 MP3，新增传输 0 份。教学差量压缩包为 938,992 字节。程序差量为 35,553,505 字节，复用旧镜像层 759,466,482 字节。包括配置和校验工具在内，首次上传 36,525,235 字节，用时约 89 秒。重建归档 SHA-256 为 `b770f9f3ef0826d0697e8f0195a05e3ce0c5bbfd15afdcb642a9bbfbf76cd741`。
- r7 清单 SHA-256 为 `98d28ea03b4b5e508f42a8413922fbc7fa195956fc3cdec888021c52d56b0d57`，教学 SQLite 为 `084ae03bb42f41bff869b27979c1b77e5ed60581029a042931609e91ab1e1188`。已挂载当前及历史只读内容，原有学习数据卷和回环端口继续使用。
- 本地 266 项测试、类型检查及 320 px 浏览器验收通过。真实 r7 挂载的隔离学员作答覆盖 1,327 个知识点、全部 12 份固定听读和 36 道听后自查题。使用实际线上旧镜像演练升级、回退和再升级，保留两版学习断点与作答记录。
- 首次生产切换时，验收仍按 r3 规则把已重新开放的试听定稿 #817 当作草稿，触发自动回退。核对文字、假名和录音 SHA-256 后，更新探测项，复测确认 #817 字节正确、固定听读直链受限，再切换到同一镜像和内容版本。
- 正式切换前私有快照为 `/opt/curve/backups/curve-20261203T102657+0800-w53qLBpa.sqlite`，SHA-256 为 `3f39d679d66f177e58cb2d864296e87182adfd096eea7dfc77a36def44b8cc29`。回退配置保存在 `/opt/curve/rollbacks/20261203T102651-05762b69195d.GT03T8vD`。只重建 Curve 的 `web`，学习库升级至 v10，完整性和外键校验通过。切换和服务器端验收用时 10 秒。
- 公网侧通过页面、匿名门禁、既有录音的 GET、HEAD、Range 和固定听读直接地址限制检查。专用验收账号完成邀请注册、学习设置、平假名作答和重新登录续学，也核对了新账号的核心课和常规期门槛。生产预检通过百炼结构化请求。共享 Caddy 进程、配置和邻站容器保持一致，PB Pacer 与 Suica 两个首页均为 200，同组探测状态前后一致，Curve 备份定时器仍运行。

### 2026-12-03 日语影视推荐上线

北京时间 15:30 发布 `curve-web:9abd35343dfb`，OCI manifest 为 `sha256:6aaa12303ff44a25bc7326d7ffb61139365c9319327510f81f0290696e0d55d0`。`/media` 对访客开放 54 条作品。假名日课小结和「今日」完成卡提供入口。新版网页使用 `/api/v1`，仍开放旧版网页依赖的兼容接口。

- 教学包继续使用 r7，清单 SHA-256 为 `98d28ea03b4b5e508f42a8413922fbc7fa195956fc3cdec888021c52d56b0d57`。沿用邀请试用范围、常规期及只读历史挂载，教学文件传输为 0。程序镜像差量 36,833,221 字节，复用旧镜像层 759,466,482 字节。差量与校验工具共传输 36,841,871 字节，耗时约 66 秒。重建归档 SHA-256 为 `38166ff254b527544945a556d8c4ae69df2797213222fa63243671a3a9476796`。
- 切换前快照为 `/opt/curve/backups/curve-20261203T152956+0800-OQVoCgXc.sqlite`，SHA-256 为 `b2c512def4a8ee481b54682206618236ac5153eaa5820f93a6b3de458914f5c4`。回退参数保存在 `/opt/curve/rollbacks/20261203T152955-9abd35343dfb.ofQ0CEmx`。仅重建 Curve 的 `web`，切换和服务器验收用时 14 秒。原学习库仍为 v10，完整性和外键校验通过，备份定时器处于活动状态。
- 公网实测影视页免登录返回 54 张卡片，静态资源可加载，HTTP 跳转到 HTTPS。已部署的学习页资源包含两个入口。匿名学习接口继续受限。抽检原有 MP3 的 GET、HEAD 和 Range 完整性，固定听读直接地址仍受限。共享 Caddy 进程、配置和邻站容器保持一致，PB Pacer 和 Suica 首页均返回 200。
- 用实际上一版及候选镜像在隔离数据卷上完成升级、回退和再升级，原课次可续学，回退期间的作答可恢复。两个入口的登录后点击流程在本机 Chromium 验收。生产未创建验收账号或写入测试进度，本次未触发生产回退。

### 2026-12-03 影视清单独立发布和假名修正

北京时间 16:01 发布 `curve-web:16f5d5278922`，OCI manifest 为 `sha256:b2c9a24b90c1f8015108b5faf1f39c2758165a052da83cb5ec92676ff0469cc8`。假名学习卡区分「を／ヲ」的读音 `o` 与键入 `wo`，单独键入 `n` 时预览「ん／ン」。保留邀请试用范围、常规期及 r7 教学包。

- 镜像差量为 36,774,495 字节，复用旧镜像层 759,466,482 字节。镜像差量、两版清单及工具共传输 36,856,518 字节，约 91 秒。重建归档 SHA-256 为 `49991ecf19a23c40d6551619ea172da52ffdc58c1460826937d4e4b3e1c9e0fc`。教学文件传输为 0。
- 切换前的学习库快照为 `/opt/curve/backups/curve-20261203T160120+0800-ipgiEvpW.sqlite`，SHA-256 为 `e8f6f243119e07f1574a8d7e638dfb96525415f8901a5790a8008ff18b0adf1e`。回退参数保存在 `/opt/curve/rollbacks/20261203T160117-16f5d5278922.xRB8HFkz`。只重建 Curve 的 `web`。学习库仍为 v10，完整性和外键校验通过。切换及验收用时 17 秒。
- 生产程序从挂载目录读取原 54 条，再原子发布 56 条，同一容器的 ID 和启动时间一致。新清单 SHA-256 为 `6c4336fda84709744f4cd2f9418badcb8c75419230eda0d81db8dfdfc1a0786d`，保留的上一版为 `ac6c26d617b2fdb05888f18a132f959879d7d42d7fb526a554a8dee61b210700`。
- 隔离环境验收了两版《舞伎家的料理人》的分类和观看状态、非法清单拒绝、按摘要回退及假名预览与判分。生产核对公开页面、健康检查、原录音的 GET、HEAD 与 Range，以及匿名学习权限。共享 Caddy 和邻站容器前后一致，PB Pacer 和 Suica 首页均为 200。

### 2026-12-04 N4 首批课程上线

北京时间 01:32 启动 `curve-web:90614dc911eb`。OCI manifest 为 `sha256:0e8d9842e549993178f83075123dd4c5a6709eb4f2c719a4f1c52be11e7bb130`，镜像配置摘要为 `sha256:191a5c3091417cf40bdb8f5cabac21b99ff850ddcecd7d808987e0d187d8c347`。沿用邀请试用范围，完成学习设置的账号可从「今日」进入 N4，按顺序开放首批 7 个模块、49 课。N5 使用原 r7 教学包及历史录音挂载，公开影视目录为 56 条。已定的[课内录音权限、学习接口限流及每日新学上限](api/client-guide.md#访问频率与每日学习上限)随本版启用。

- N4 首次只读挂载 `n4-2026-12-04-r1`。课程版本为 `d9bb43bba05327aa1a740595f68dec1f7f4c2e6f602413a415ef79702de021e4`，`course.json` SHA-256 为 `39b26a314d9f61e073e8218245462b2416688d80d19ffbd72863ecf26dcf10ce`，素材清单为 `ed74b2235c7fe1da4b2f9caca79abaf3e5740b85072c5718ec1aca286ed6f6ab`，审定素材 SQLite 为 `a329fc381596037ba6174dd5f8cbb6dcaf865e6c823d4fdd3bb15b88736c47bd`。完整性检查通过，1,406 处引用的 1,401 份 MP3 在候选容器内均可读取。
- 教学差量压缩包 48,228,750 字节，上传约 78 秒。上传 1,397 份 MP3，服务器从 N5 r7 复用 4 份指纹相同的 MP3。镜像差量 42,646,910 字节，另有 8,650 字节重建工具，上传约 73 秒。复用旧镜像层 759,466,482 字节，重建归档 SHA-256 为 `102636d0ff2ae3a17ac76b54b4ecbe7fddeb75a6ee6d7ba8b1dff730002b54cc`。
- 切换前快照为 `/opt/curve/backups/curve-20261204T013223+0800-NJjqdij5.sqlite`，SHA-256 为 `fea8f40adc2bec881733bbd337f7b38db4adeaff32b36f335d4e58866ac120bb`。快照副本在隔离容器通过 v11 迁移和完整性检查。回退参数保存在 `/opt/curve/rollbacks/20261204T013221-90614dc911eb.i9X6mo9C`。只重建 Curve 的 `web`，学习库沿用原卷并升至 v11，完整性检查通过，外键问题为 0。切换及服务器侧验收用时 16 秒，Curve 自动备份定时器保持活动。
- 实际旧版镜像与候选镜像在隔离数据卷上完成升级、回退、旧版 N5 作答和再次升级。回退期间的 N5 作答、新版 N4 判分与断点均能恢复。用重建后的 N4 发布包复演了全部 49 课和 280 道到期复习。[逐模块本地验收](kanban-archive.md#n4-分模块本地验收)
- 公网一次性验收账号通过邀请码注册、N4 课程顺序、错答反馈、续学、正确判分和 N5 假名学习。N4 与 N5 抽验录音的完整 GET、HEAD 和 Range 均通过。两个 Curve 域名 HTTPS 首页及健康接口返回 200，HTTP 返回 308。Caddy 进程、配置摘要与邻站容器标识前后一致，PB Pacer 和 Suica 公网首页均返回 200。生产使用候选版本，回退在隔离环境完成。

### 2026-12-04 假名输入和阶段测试入口发布

北京时间 10:45 切换到 `curve-web:58a533f997f7`。OCI manifest 为 `sha256:4ec9658e5dfeff83169a1d18b9eaca3ac988a8dd81f1f760e6881bd3bf510838`，镜像配置摘要为 `sha256:5ed807f63037ca4c4e8be14af8a5f9a153ea40bdfdb320c4390d7ea84e253d44`。本版包含假名输入和同页判分、阶段测试入口，以及自选学习起点和 N5／N4 共享新学额度。沿用 `trial` 范围、N5 r7 及历史内容、N4 r1 和现用影视清单。

- 只发布程序。差量为 43,172,909 字节，限速 SCP 实测 209.6 秒，另传送了 12,308 字节的切换脚本。服务器从上次归档复用 759,466,482 字节。差量 SHA-256 为 `5762e915b62763833375e14c2db2700df5df319cf06fb77b886f2be99dcfd1e5`。原样重建的归档保留在 `/opt/curve/incoming/code-58a533f997f7/curve-web-58a533f997f7.tar`，SHA-256 为 `5bcb6d78a9f296d552cd3248daf2b6860f8a63bc0bc69413c084e569d3321175`。独立教学文件和 MP3 传输量为 0。[镜像差量流程](release.md#传输镜像)
- 切换前生成私有 SQLite 快照 `/opt/curve/backups/curve-20261204T104449+0800-H9NnW5x6.sqlite`，SHA-256 为 `1eb380b6cea47a66f6ad637cf2bb77c7dd9fe91c7854bc8567c2ad7fb93207e3`。快照副本通过 v11 至 v13 迁移、完整性和外键检查。切换仅更新 `CURVE_IMAGE` 并重建 Curve 的 `web`，生产学习库沿用原卷并升级到 v13。完整性检查为 `ok`，外键问题为 0。切换及服务器侧验收用时 14 秒，定时备份保持活动。回退参数保存在 `/opt/curve/rollbacks/20261204T104447-58a533f997f7.sfC3Dwe7`。
- 本地 383 项测试和类型检查通过。用两版实际镜像和独立卷完成升级、回退及再升级，保留 N5／N4 断点和回退期间新增作答。验收 `ninn` 判分、首次开启 20 题阶段测试并续做原场次、N4／N5 共用 40 项新学额度，以及受保护课程音频。移动宽度浏览器另验收了同页判分和延迟刷新下首次进入测试。
- 两个公网域名的 HTTPS、HTTP 跳转、静态资源和匿名权限均通过。抽验「あ」「ぢ」「づ」「ん」及两段受限录音的 HEAD、完整 GET 和 Range，与定稿 SHA-256 一致。一次性验收账号通过了注册、真实认读作答和重登续学。自选 N4 的验收账号打开首课后，N5 读到共同额度剩余 24 项。PB Pacer 和 Suica 公网首页均为 200，Caddy 进程、配置摘要和邻站容器标识前后一致。生产继续运行候选版本。

### 2026-12-04 假名学习预算和阶段衔接发布

北京时间 12:08 切换到 `curve-web:696f1d98427f`。OCI manifest 为 `sha256:58bdc5e7a0bd3c3bf7574f6ceb4ad62d2334c024a92a22e1715d3fb348a95a7b`，镜像配置摘要为 `sha256:95b50cdc12555bea8c9552d5344252f68961150292dce75dc3d2c20d66296578`。假名新课次按当天剩余估时安排，考试开考、答题与续做不受该预算限制。同期发布平片假名通过即毕业和 N5 r8 起步课提示修订。继续使用 `trial`，保留 r7 历史内容、N4 r1 和现用影视清单。 [假名日课预算](api/client-guide.md#假名日课预算)

- 程序差量 43,238,033 字节，限速 SCP 用时 104.9 秒，服务器从上一版归档复用 759,466,482 字节。差量 SHA-256 为 `800c898157e5e4b34946d532cc71025a3040c5010f8ebed0054f7e66eb29d547`，重建归档位于 `/opt/curve/incoming/daily-budget-r8/curve-web-696f1d98427f.tar`，SHA-256 为 `3cb5fd62f8185592f9fde71bdfcc933c84624e84e42808a62f2a8042841d1ef8`。
- 教学差量 942,557 字节，用时 8.3 秒，复用全部 876 份 MP3。r8 部署于 `/opt/curve/content-releases/n5-2026-12-04-r8`，清单 SHA-256 为 `34b4ad5720ca2ea68b5c4114601837edd0ef8d578ac9822253cae21b0ee37719`，教学库为 `21d01f5d6060ee0fe7c3fbba0fcbda1fa385a20ea0252c6d8b030987eb0f923a`。候选镜像以运行账号只读加载并核对了第 1 课提示及 34 节起步课。 [教学差量归档](../content-archive/README.md#从归档恢复)
- 切换前快照为 `/opt/curve/backups/curve-20261204T120745+0800-w9kFvQyH.sqlite`，SHA-256 为 `21ec23d34886ab31415a83ea2fa5a5da7d6c1f78ff193fcf63d8ed8b12c0fdeb`。快照副本和切换后学习库均通过 v13 完整性和外键校验。只替换 Curve 的镜像和 N5 挂载目录，沿用学习数据卷，定时备份保持活动。切换及服务器验收用时 13 秒。上一个镜像与 r7 的回退参数保存在 `/opt/curve/rollbacks/20261204T120743-696f1d98427f.CLx938Nv`。
- 本地 389 项测试、类型检查和生产构建通过。320 像素浏览器验证了零预算开考、刷新后续做、交卷及两个起步期衔接入口。在隔离数据卷用现网镜像与 r7 留下旧考试断点，切到候选与 r8 后跨日答完最后一题。回退期间的起步课作答在再次升级后保留。
- 两个公网域名的 HTTPS、HTTP 跳转、匿名权限及抽验录音通过。验收账号完成注册、认读判分和续做，普通预算用尽后仍可继续原课次，完成后再次请求普通日课返回当前状态。自选 N4 的账号可开启首课、播放受限录音，N5 读到共同额度剩余 24 项。PB Pacer 和 Suica 公网首页在切换前后均返回 200，Caddy 进程、配置摘要及邻站容器标识前后一致。

### 2026-12-04 Web 品牌图标上线

北京时间 22:57:32 启用 `curve-web:e002ffd588d2`，OCI manifest 为 `sha256:fd76480049f1eb32eb6b8e782232a2d582d47204ec15f6f096060bfe1decfa87`。候选将图标提交 `16703a4` 移植到现网基线 `696f1d98427f`，看板沿用基线版本。候选树为 `33ee0284068539e578916935fb61dca40950db6f`。运行配置继续使用 `trial`、N5 r8 及历史内容、N4 r1、现用影视清单和原学习数据卷。

- 按旧归档重建镜像，上传差量 39,563,097 字节，SHA-256 为 `f8e5002234930cb299810c6c3387815cf63afeb4a5e9fe347e60f3e8378ad3ff`。重建归档 SHA-256 为 `710cd0406423e87cb84d1ad23b53d798cda5097884b1ad5931b1cae9f3e879de`。发布副本 17 项网页回归及隔离容器的首页、影视页、图标和健康检查通过。
- 切换前私有 SQLite 快照为 `/opt/curve/backups/curve-20261204T225715+0800-x9U855PA.sqlite`，SHA-256 为 `04c32a0990a86a260214df6084eb89b3d199bcf862032f7c1586fc653e3120d3`。切换前后 SQLite 版本为 13，完整性检查通过且外键异常为 0。原镜像及配置记录在 `/opt/curve/rollbacks/20261204T225712-e002ffd588d2.kDmx3ewB`，验收通过后保留该回退点。
- 两个生产域名的 HTTPS 图标字节、首页和影视页标识、健康检查及匿名学习接口权限均通过验证。使用干净的 Chrome 配置复核 `curve.ku10.com` 的首页和影视页，确认浏览器标签引用的图标和页面上显示的 Logo 均为新版。Caddy、PB Pacer 和 Suica 的探测和容器基线一致。 [网页品牌标识](ui.md#11-基调)

### 2026-12-20 首页分享图上线

北京时间 11:25 完成从 `7be1f492c011` 到 `curve-web:290963b8ded1` 的切换。差量 40,074,164 字节，本地与服务器重建的归档 SHA-256 均为 `e6fb34a2d4eadf1a547d5803c723f046b291cd41114064c79a5e8e4f71b30ee5`。首次导入后因配置摘要与清单摘要混用，在切换前停止。核对归档后按 OCI manifest `sha256:fc965cd3fef4d9040f9fa1c0453f8492f187995cc19ac9ace6e23351459ad1f2` 验证通过。仅更换程序镜像，沿用 trial、课程挂载、数据卷及回源端口。

回退配置保存在 `/opt/curve/rollbacks/20261220T112402-share.5DL7ZQjd`。切换前后 SQLite v20 快照均通过快速检查和外键检查。切换前 `curve-20261220T112443+0800-u44yNbbF.sqlite` 的 SHA-256 为 `30a7641f1fbaffbc762799745a0830cfdea32279cd5a248dd754bb03cdf1703b`，切换后 `curve-20261220T112513+0800-U2t4zK5s.sqlite` 为 `2147efb40a675eedc9fe22735311262ea7e86e5b22df314abd7a2e54324fda9d`。

课程完整性与隔离回退续学演练通过，现网未回退。隔离环境和公网通过五级注册、开课、作答、重登续学、N5 和 N4 音频、匿名权限及静态资源检查。普通和微信标识的匿名请求均在首页原始 head 读到七项 Open Graph 字段。图片直接返回 200 和 image/png，79,336 字节与仓库一致。微信接收端显示另待实机确认。

### 2026-12-20 今日复习与答题交互上线

- 北京时间 11:05 完成验收。仅重建 Curve web，程序由 `45818e840820` 升至 `7be1f492c011`，OCI 摘要为 `sha256:9051684b1f070a302a2cc7c63a8694e81890516eca869b0ea75043456ccdacf7`，镜像配置摘要为 `sha256:9da1342266fb94b89e61036bad03a6574e172cf76462138737bf70f003a22de4`。保留邀请试用范围、教学包、录音、影视清单、学员库 v20、数据卷和回源端口。三项[反馈](online-feedback.md#问题台账)均已关闭。
- 差量包 39,991,257 字节，SHA-256 为 `bcc13a080aae580a7744f56e71e2a91d415583d2bf6b08dc0bda15c29432b04e`。复用上一版 759,466,482 字节。本机和服务器分别还原的 856,134,656 字节完整归档 SHA-256 均为 `07273433d0bcc622afce64d2e6805cbe6cbed8e1d5377acb7872d5e9fa8842b1`。
- 本地类型检查、618 项测试和 6 项[联合验收](development.md#正式课程联合验收)通过。隔离项目补齐历史录音挂载和可读的 N4 副本后通过健康检查。Chrome 模拟触屏验证选项颜色和连续报错。快速连点曾触发限流，保留限流与断言，按正常答题节奏复测中途刷新、完成提示及一次主动加练通过。微信内置浏览器及原生实机未验。
- 服务器隔离库验证旧版断点升级、新版会话回退写入、再次升级保留完成状态。核对 4 条新录音及 2 条历史录音。隔离和正式容器内分别用内存库验证当天不追加、加练仅一次和「万一」七种输入。公网使用五个专用验收账号逐级验证注册、今日页、作答、刷新和重新登录续学。N5、N4 录音 HEAD、GET、Range 通过。外部复核两个域名健康、首页样式排除选项悬停变色、匿名复习接口返回 401。
- 切换前快照 `curve-20261220T110436+0800-cupstzsy.sqlite`（SHA-256 为 `ab29eb9130dab0fa59e1cfb6abab26ec1889694631655662e6030f89fb8b538a`），切换后快照 `curve-20261220T110502+0800-QWUl9GQ7.sqlite`（SHA-256 为 `30a7641f1fbaffbc762799745a0830cfdea32279cd5a248dd754bb03cdf1703b`）。快速检查和外键检查均通过。配置、挂载和快照摘要保存在 `/opt/curve/rollbacks/20261220T110354-daily.51idx1VK`。生产未触发回退。
- 归档清理脚本 9 项隔离测试通过。按预览清单删除 `e2e796cc24c3` 完整归档和本次差量包，共 2 个文件，占用 895,520,768 字节。文件系统可用空间净增 895,418,368 字节。复核当前及上一版完整归档、两份快照摘要、备份定时器和两个公网入口均正常。

### 2026-12-19 罗马字拨音与判分反馈上线

- 北京时间 15:17 完成切换验收。程序由 `e2e796cc24c3` 升至 `45818e840820`，OCI 摘要 `sha256:dd78f607718b2a03752527ad713af8c0666adc34c55d73942efe73ec6f714171`。仅重建 Curve web，邀请试用范围、教学包、录音、影视清单、学员库 v20、数据卷及回源端口不变。[拨音分界](api/client-guide.md#拨音分界)
- 归档差量 39,872,834 字节（SHA-256 为 `1f597a11cb330e63fea0e7b3fc535d8cdcd44f1456aa26b537d5a282fa40b989`），复用 759,466,482 字节。服务器还原的 855,765,504 字节完整归档 SHA-256 为 `7017367f23a20eff53ae2efe7a288f53d7a1bd1b98a2e8a112bf8fb4e5bcf86d`。
- 本地 605 项测试和类型检查通过。隔离库验证旧版开题、新版兼容判分、旧版读回并继续、新版保留进度。隔离容器和正式容器均使用内存学员库验证 N3「万一」原题七种输入和兼容反馈。公网验证五级注册、判分、刷新、重新登录续学，N5、N4 录音 HEAD、GET 和 Range 通过。
- 切换前后快照 `curve-20261219T151716+0800-sgwBiBWW.sqlite` 和 `curve-20261219T151746+0800-egdPiaSP.sqlite` 通过快速检查和外键检查。配置和快照摘要保存在 `/opt/curve/rollbacks/20261219T151632-romaji.NiGYEClN`。生产未触发回退。
- 归档脚本 9 项隔离测试通过。按预览清单删除 `4e9a870d2390` 完整归档和本次镜像差量包，共 2 个文件，释放 894,087,168 字节。复验当前及上一版归档摘要、两个公网入口健康与匿名门禁、自动备份定时器，均正常。

### 2026-12-19 起步至 N1 习题与学习交互上线

- 北京时间 14:24 完成公网验收。程序 `curve-web:e2e796cc24c3`，OCI 摘要 `sha256:d40e85e7a0d4a9c6b68a0fe54413b271757c85cf5cdd34e01822622c7c18efa2`。维持邀请试用 `trial`、学员库 v20、原数据卷和端口。只读教学包为 N5 r9、N4 r2、N3 r8、N2／N1 r21。[教学文件摘要](../content-archive/manifest-20261219.json) · [857 条定稿](reviews/2026-12-19-final-drafts/README.md)
- 镜像差量 39,773,591 字节，复用 759,460,900 字节，还原完整归档 SHA-256 为 `17f746589c77fd6a0ea90497b0eb6572cf73152b39c80a46fac9536eb6a33c1d`。课程与推荐清单压缩包 8,032,357 字节，SHA-256 为 `4a509984ed5482eed390698993dfd504b2949ca9f57d5923a99e64659ceabacd`。N5 复用 874 条录音，新增 4 条，另有 2 条转为历史保留。N4 复用原素材库和录音。影视清单增加三明治人的短剧与漫才，共 61 项，摘要 `a4d881487ae9861f83d7dc0271614e8029052273c65dcf3305d2703bdc460aea`。
- 本地 600 项测试全部通过。服务器隔离库演练五级开课和续学，抽查 N3、N2、N1 新旧题判分及回退后再次升级。第一次生产切换因历史包父目录仅 root 可读，录音检查失败，自动恢复旧镜像、挂载和清单。原目录权限未变，另建仅含 N5 r3、r7、r8 的只读历史目录。应用账号在隔离容器和生产环境均读回 4 条新录音和 2 条历史录音并核对摘要。
- 公网验收覆盖两个域名健康、首页静态资源、推荐页、匿名门禁、五级注册、作答、刷新与重新登录续学，N5、N4 录音 HEAD、GET 和 Range 均通过。最终切换前后快照为 `curve-20261219T142404+0800-SYoImZdo.sqlite` 和 `curve-20261219T142433+0800-kPd7zmer.sqlite`，快速检查和外键检查通过，配置与快照摘要保存在 `/opt/curve/rollbacks/20261219T142356-full-courses.54o7WFS7`。
- 归档脚本通过 9 项隔离测试。预览后删除两份过期归档与两个上传包，共释放 1,727,598,592 字节。重新核验当前版与上一版 `4e9a870d2390` 两份完整归档摘要，两个域名的首页、影视页、假名页、匿名学习接口及自动备份定时器复查通过。

### 2026-12-18 N3 至 N1 语法与辨析题上线

- 北京时间 20:47 完成切换。使用现网 `curve-web:4e9a870d2390`、邀请试用范围及学员库 v20，仅更新 N3 r7 和 N2／N1 r20 的只读教学挂载。上传压缩包 6,504,826 字节，SHA-256 为 `6d2a6756149d28fd4458ae06c726042c7cdb0fcbb9c8b7ee301b1bd60174501f`。两个完整教学库均在本地独立重建并对照发布摘要。 [N3 r7 清单](../content-archive/n3/manifest-r7.json) · [N2／N1 r20 清单](../content-archive/advanced/manifest-r20.json)
- 在独立学员 SQLite 验证三个级别用旧包开课、换包后按旧题判分、新会话按修订题判分、退回旧包及再次启用候选后读回作答。全量回归 572 项通过，4 项跳过，类型检查通过。公网以独立账号验证三个级别注册、开课和续学，两个域名健康及匿名门禁通过。 [题目复核](reviews/2026-12-18-n3-n1-grammar-review/README.md)
- 切换前后备份分别为 `curve-20261218T204636+0800-T4aqJzKH.sqlite` 和 `curve-20261218T204706+0800-WdcBCSes.sqlite`，均通过 SQLite 快速检查及外键检查。生产回退点为 `/opt/curve/rollbacks/20261218T204634-grammar-r7-r20.5ieN04lD`，保存上一组挂载配置和快照摘要。生产切换未触发回退。

### 2026-12-11 Web UI 与五级课程就绪检查上线

- 北京时间 14:05:27 切换至 `curve-web:4e9a870d2390`，OCI manifest 为 `sha256:242c54460fa608f94988ff82c101cfe7cf90828c36eaed64bb17293d54484a16`。本次只发布程序，沿用 `trial` 和 N5 r8、N4 r1、N3 r6、N1/N2 r19 的只读挂载，继续使用 v20 学员卷。程序差量 39,299,119 字节，SHA-256 为 `b5e2a5ab64473a02d7435e0180390722fb52b8414a1c0d6de350a46e7e82326f`，复用上一版归档 759,460,900 字节。重建归档 `/opt/curve/release-archives/curve-web-4e9a870d2390.tar` 的 SHA-256 为 `6decac219f1c605212e14a8559027bb666a593ae9fb9803e2e702bae469592c6`。 [课程完整性预检](release.md#正式课程完整性预检)
- 切换前用候选镜像和现场挂载通过完整性预检。隔离容器以与生产相同的内存及 CPU 上限逐级验收。公网为 N5 至 N1 分别验证邀请码注册、起点保存、「今日」新学、首课、判分、读取及重登续学。抽查 N5、N4 受保护录音的 HEAD、GET 和 Range，分段字节与完整响应一致。两个域名的健康接口、匿名门禁、首页静态资源、影视推荐和五十音图通过，Caddy 与邻站容器及探测响应和基线一致。
- 切换前备份为 `curve-20261211T140522+0800-heJXeiSf.sqlite`，SHA-256 为 `ba80a7976a73e86a719180de031a3affcdc5cc460d391150d3f89836b1930386`。切换后备份为 `curve-20261211T140551+0800-9fzJ5zoJ.sqlite`，SHA-256 为 `865b335f84e3c33a8a302154ed70213a0300257b4feb7042b06976762303c02e`。两份均通过 SQLite 快速校验和外键检查。回退参数保存在 `/opt/curve/rollbacks/20261211T140451-full-courses.L1qmsf7B`，生产验收通过后继续运行候选镜像。

### 2026-12-10 今日页正式课安排上线

- 北京时间 08:11 完成切换，运行 `curve-web:82d5857083bf`，OCI 清单摘要为 `sha256:e9f91916316532f8cf47faf7e41a87628540807b3f7c2cd05c4fc11ee5ebd6a7`。从 `37688a1707e6` 归档复用 759,466,482 字节，差量实传 25,809,506 字节，重建归档 SHA-256 为 `17b1fe3d1c698964216836a914b293bdb22484580a28315db573c5da17142fb6`。仅切换 Curve 的 `web` 镜像，沿用邀请试用范围、只读内容挂载和 v20 学员卷。
- 切换前后分别备份为 `curve-20261210T081048+0800-FjntShTT.sqlite` 和 `curve-20261210T081106+0800-8EWEfU3e.sqlite`，两份均通过 SQLite 快速及外键检查。配置、备份摘要及探测结果保存在 `/opt/curve/rollbacks/20261210T081045-today-availability.qC3TjHhB`。生产未触发回退。
- 生产构建和隔离验收通过。使用独立账号在公网验证邀请码注册、「今日」复习与新学状态、统一复习接口和 N3 课次续做，并核对匿名门禁、静态样式资源及两个域名的健康接口。Caddy、挂载、PB Pacer 与 Suica 容器和探测响应在切换前后一致。 [学习入口与状态](api/client-guide.md#学习入口与状态)
- 归档轮换脚本通过 9 项隔离测试。按预览清单删除 `49e64a3f429d` 的旧归档和本次用完的差量包，共释放 865,632,256 字节（约 826 MiB）。保留当前版与上一版的完整镜像归档，并复验两份摘要、备份定时器及公网健康。 [部署归档轮换](release.md#部署归档轮换)

### 2026-12-09 当前级别进度与 N3 r6 上线

- 北京时间 12:04 切换至 `curve-web:37688a1707e6`，OCI 摘要为 `sha256:aadc13a5acaef093a017ab9cfa68b620b04681f810a5e822ed655c5480738e7f`。以 `49e64a3f429d` 归档重建候选，镜像差量为 25,791,258 字节，候选归档 SHA-256 为 `1f35c3db3a9eb3c4aca1ddd8cf586bff4e2573157ee880664b0f9b162245f386`。同步切换 N3 只读包至 r6。 [N3 r6 清单](../content-archive/n3/manifest-r6.json)
- 学员库沿用 v20。切换前后分别备份为 `curve-20261209T120401+0800-TAh5ijTR.sqlite` 和 `curve-20261209T120421+0800-gACsVFp1.sqlite`，两份均通过 SQLite 快速及外键检查。配置快照和验收摘要保存在 `/opt/curve/rollbacks/20261209T120358-progress-r6.b0D6l89R`。隔离环境已验证从 r5 续学、回退写入和重新升级，生产切换未触发回退。
- 生产构建、全量应用回归及公网验证通过。验收账号有假名、起步课和跨级记录，选择 N3 后进度接口只返回 N3 能力。新开的 N3 第 2 课显示「とたん」写作「途端」，课次可继续。两个域名健康、相关接口门禁、共享主机 Caddy 和邻站探测通过。 [进度接口](api/client-guide.md#正式课程能力进度) · [试用反馈](online-feedback.md#问题台账)
- 归档清理脚本通过 9 项隔离测试。按预览清单删除两份旧镜像归档和三份已用或弃用的差量包，释放 1,752,821,760 字节（约 1.63 GiB）。保留 `37688a1707e6` 和 `49e64a3f429d` 两个镜像归档，重新核对两份 SHA-256 及公网健康检查。 [部署归档轮换](release.md#部署归档轮换)

### 2026-12-08 正式课前台计时、配额与补学上线

- 北京时间 21:38 切换至 `curve-web:49e64a3f429d`，OCI 摘要为 `sha256:41b59967365a1c4c62ec2f8d160f0f244d236b6d08067b330f7edcef9a4c6502`。用上一版 `18309bdda1fd` 的归档重建 839,809,536 字节的候选，传输差量 25,782,811 字节，候选归档 SHA-256 为 `e5fa7fbeeecc90e5d039dcbf92494ef2e4073f93aa4f552990a860e9e4eaa71a`。教学内容挂载沿用现网版本，包括 N2、N1 r19。只重建 Curve 的 `web` 服务。
- 学员库升级至 v20。切换前后分别生成 `curve-20261208T213804+0800-AMgcpZEi.sqlite` 和 `curve-20261208T213822+0800-TiTL7yGy.sqlite`，均通过 SQLite 快速及外键检查。配置快照、校验摘要和验收结果存于 `/opt/curve/rollbacks/20261208T213801-foreground-study.gEhcJWKR`。隔离库验证 v19 升级、上一版同卷读写和候选重新接管，生产切换未触发回退。
- 网页同时上线正式长课暂停提示。当天额度不足时显示已保存的课次断点，次日从同一步骤接着学。 [恢复约定](api/client-guide.md#正式课程到期复习和预算)
- 本地类型检查、生产构建和 546 项回归通过，4 项跳过。390 像素 Chrome 验证了补学开关与高级起点，模拟隐藏页面 2.7 秒后读回 684 毫秒前台展示。公网以隔离验收账号验证 25 分钟起步额度 12 项、补学开启与关闭、跳过起步期以及同一计时提交只入库一次。两个域名健康检查通过，Caddy、挂载与邻站探测和切换前一致。 [前台计时](api/client-guide.md#正式课前台计时) · [配额校准](architecture.md#41-按级别校准时间预算)

### 2026-12-08 分组学习与复习上线

- 北京时间 13:45 完成切换与公网验收。程序为 `curve-web:18309bdda1fd`，OCI 清单摘要为 `sha256:57d322819af223349ee192655f2cccc5fb1c6fc3817ea777834953d105ef46ed`。候选差量实传 25,337,166 字节，从原归档复用 759,466,482 字节，候选完整归档 SHA-256 为 `d0c3f092763fdab224a4bdab3634f0b26360957381bd9c631e6ffa5f1c32e356`。沿用邀请试用范围、N5 r8、N4 r1、N3 r5、N2 和 N1 r19，以及现有录音和学员卷。
- 切换前快照 `/opt/curve/backups/curve-20261208T134359+0800-GiJG6ZiT.sqlite`，SHA-256 为 `9c779815f896e5330b582c2f628adbef483e4fcb15eff17485d871886174faca`。切换后快照 `/opt/curve/backups/curve-20261208T134452+0800-uonnK60d.sqlite`，SHA-256 为 `09b316d191cdb18924e35fd4f41ce40298541970bdee8b1203be2239e58ff634`。两份均为 SQLite v19，完整性快检和外键校验通过。回退点为 `/opt/curve/rollbacks/20261208T134259-grouped-study.iacReVc9`，原配置和兼容回退配置均已保存。
- 兼容回退镜像 `curve-web:5406b282e22a`，OCI 清单摘要为 `sha256:b66c7370abba532ffa1211da296839e084f02e5e22c4d47ce2ccde6b1609310c`。桥接差量实传 25,083,069 字节，完整归档 SHA-256 为 `726e3a5f2198a4f012c0b3fab9488cb524eb090ce9571f4122ffa20c7b64583d`。隔离库验证旧课由候选续做、兼容镜像推进新版回顾及揭晓状态、候选读回期间的写入。回顾后作答保留弱证据。生产验收后保留候选在用。 [兼容回退步骤](release.md#分组学习发布的兼容回退)
- 本地 538 项回归、类型检查、构建及候选镜像的 HTTP 验收通过。公网通过专用测试账号验证邀请码注册、登录、N3 第 1 课五张词卡先于两道填空、起步句型替换查看参考答案、起步复习回顾及续学、录音权限、HEAD、完整 GET 和 Range 字节比对。两个域名的健康检查、起步复习页、N3 页和静态资源通过，网站介绍 PDF 和共享主机 Caddy、PB Pacer、Suica 的探测与基线一致。原生交接已更新，Android 和 Apple 的 App 接入和实机验证由客户端团队跟进。 [原生交接](api/native-client-review.md#分组教学复习与起步课参考答案)
- 归档轮换脚本删除四个已核对的文件，共释放 1,725,313,024 字节。保留现网 `18309bdda1fd` 和原生产版 `33361db906d6` 两份完整归档，且重新校验了两者摘要。兼容回退镜像 `5406b282e22a` 仍在生产宿主机的 Docker 镜像库。清理后公网健康检查通过。

### 2026-12-08 起步课句型替换提示上线

- 北京时间 11:57 完成切换。程序为 `curve-web:33361db906d6`，OCI 清单摘要为 `sha256:aea5c1afdcf49d751d30b9f8c3f2824faa302ed2d611a0ea499699c6067fa4b7`。传输镜像差量 25,051,508 字节，复用 759,466,482 字节，重建归档 SHA-256 为 `0f27bb7d0c4f93c6a59dd94faeb53027550ea3fd63ab52a941ad5c2ad7c7bea1`。沿用试用范围、r19、现有教学及音频挂载和原学员卷。
- 切换前备份 `/opt/curve/backups/curve-20261208T115659+0800-5aRYSmgy.sqlite`，SHA-256 为 `9c51323a959e1ac264d90f5fced09f604762834dc61df26f07f57c439cb1cf74`。切换后备份 `/opt/curve/backups/curve-20261208T115721+0800-Qud80y19.sqlite`，SHA-256 为 `cd7db53a980cf6a27d1e44491808e2efb4d801dd702854ab9875325b20d7e250`。两份均为 SQLite v19，完整性快检和外键校验通过。上一版镜像引用和配置记录在回退点 `/opt/curve/rollbacks/20261208T115650-starter-cues.K1RUqSjt`。
- 本地 Chrome 验收原句、句型提示、错答保留、编辑、清空和重试。逐题检查 34 道替换题，526 项回归、类型检查、镜像构建和隔离镜像续学通过。公网用独立验收账号验证第 4 课原句、额外问候语判错、空格和常见标点判分及续学。两个域名的健康检查、起步页和静态资源通过，PDF 字节及共享主机上的 Caddy 与邻站探测通过。 [反馈台账](online-feedback.md#问题台账)
- 归档轮换脚本删除两份旧完整归档和两份已使用的差量，共释放 1,724,174,336 字节。重新校验现网 `33361db906d6` 和上一版 `01f5c5d84d37` 两份归档，复查公网健康通过。

### 2026-12-08 报错现场快照上线

- 北京时间 01:04 完成切换与验收。程序为 `curve-web:01f5c5d84d37`，OCI 摘要 `sha256:a192d42d13d91bb37960ef62158d8f7d344dd4be8492741aa860cf0d4c171b27`。实传镜像差量 25,042,061 字节，复用 759,466,482 字节，重建归档 SHA-256 为 `c25ed48aa06b9412efeb491efa29db9eacbee81fe8ba1dac8302816c1ddbec5a`。沿用 r19、原学员卷与只读挂载，邻站状态与切换前一致。
- 学员库 v19 为两张报错表增添可空 `context_json`。用生产备份副本核对原有报错逐行保留，并通过新版写带现场的报错、上一版继续写旧格式报错、再次升级读回两条的演练。切换前 v18 备份 `/opt/curve/backups/curve-20261208T010309+0800-wlpqbgNP.sqlite` 的 SHA-256 为 `90aa5339aeaffec51efec85ab5a9c5d36ec6a93c8bbc696a04258ce462d25073`。切换后 v19 备份 `/opt/curve/backups/curve-20261208T010357+0800-pDkg1DiT.sqlite` 的 SHA-256 为 `b5890f64b92ec625e8bc921f36ff6fc93aadcd6e2f8f079f41b76f441fa13249`。均通过完整性快检和外键校验。原镜像 `13ee85d35fec` 和配置记录在 `/opt/curve/rollbacks/20261208T010239-issue-context.c3UxQ20v`，生产保留新版。
- 525 项本地测试、类型检查及镜像构建通过。公网验收覆盖 N2 和 N1 旧请求格式的教学卡报错、新请求格式的练习报错。读回生产记录核对了题面、判分、内容版本及附带答案，4 条探针均已从台账游标增量读回并归类。 [反馈台账](online-feedback.md) · [原生客户端接入](api/client-guide.md#内容报错)

### 2026-12-08 N1 解锁修复与介绍 PDF 上线

- 北京时间 00:23 完成切换与验收。程序为 `curve-web:13ee85d35fec`，OCI 摘要为 `sha256:e4363335b7ea75268a06fae33eb0316525002426682672c7b8507c230e5d86b0`。实传镜像差量 25,023,721 字节，复用 759,466,482 字节，重建归档 SHA-256 为 `267b71c744c381086f1703b45cb6f5551e6ca7850da1a4aea86e81546fab2694`。仅切换 Curve 的 `web`，沿用 r19、学员卷及原挂载，邻站状态与基线一致。
- 本地 523 项测试、类型检查和镜像构建通过。在生产学员库副本与 r19 上验证 N2 基础主题完成 23 课时 N1 仍锁定，完成第 24 课后开放。公网通过两级课程目录的「（选修）」后缀、开课、读音判分、重登续学、报错去重与匿名门禁。网站根路径 `/curve-intro.pdf` 返回 `application/pdf`，响应正文 SHA-256 与仓库 `public/curve-intro.pdf` 一致，为 `f169f8dcafef37cc9db7349d5bac2f8d12d8763854a5722df2703bb72bb16872`。
- 切换前 v18 快照为 `/opt/curve/backups/curve-20261208T002245+0800-Hl1BD27G.sqlite`，SHA-256 为 `9f0783667f7a1e34eb0f76115cccadb5365b24fddff0c1dfc06fd98ad5f1efaf`。切换后快照为 `/opt/curve/backups/curve-20261208T002327+0800-Jwc8RuEk.sqlite`，SHA-256 为 `3c02fc2967989b97904f1ba42c8a6b8596a66d13cbe1c1143d169f75940c9466`。两份快照通过 SQLite 快检及外键检查，备份定时器处于活动状态。原镜像 `60d68560eafa` 与参数保存在 `/opt/curve/rollbacks/20261208T002237-coursefix.2Tc96sB4`，生产保留新版。

- 按归档轮换清单，使用现有脚本清理 `32aa64e8bf31`、`ffb71873c8c2` 两份旧镜像归档及 `60d68560eafa`、`13ee85d35fec` 两份用毕差量，释放 1,722,445,824 字节（约 1.60 GiB）。脚本复核并保留现用 `13ee85d35fec` 与上一版 `60d68560eafa` 的完整归档。清理后根盘可用约 22 GiB，备份定时器正常，公网健康检查和 PDF 摘要复核通过。 [部署归档轮换](release.md#部署归档轮换)

### 2026-12-08 正式复习调度与 N1、N2 r19 上线

- 北京时间 00:04 完成生产切换与验收。程序为 `curve-web:60d68560eafa`，OCI 摘要为 `sha256:4460450c1ecd0de44891d4da249e670d5792221117650acb18a93258a7d3f661`。随版上线正式课程按重要程度计算的复习间隔、N1 和 N2 选修词汇开关，以及 r19 全量增补。开放范围沿用 `trial`，N5 r8、N4 r1、N3 r5 和录音挂载继续使用。
- r19 只读挂载为 `/opt/curve/content-releases/advanced-2026-12-07-r19`，SQLite SHA-256 为 `27c1e41579f171a78b325550f5ab3e31afcfad823c8074f7d7e6a59f969ddffc`。按源课次对账共 N2 213 课和 N1 366 课。镜像差量 24,498,987 字节，教学压缩包 4,346,156 字节，录音传输量为 0。重建镜像归档 SHA-256 为 `1801d740209211faac6945e6c591afcc9ff24e8ca7ad9a90d18f075195c0ce7b`。 [r19 清单](../content-archive/advanced/manifest-r19.json)
- 在生产学员库备份副本上完成 v17 至 v18 升级，以旧镜像在 v18 上写入，再以新镜像恢复读取并核对选修设置和报错记录。切换前备份 `/opt/curve/backups/curve-20261208T000341+0800-tfBvvi5a.sqlite`，SHA-256 为 `8f6bb46bae885b448fb431a748249906cf45196d768027af3c9c9b553c4e143f`。切换后备份 `/opt/curve/backups/curve-20261208T000419+0800-kbRGvCkQ.sqlite`，SHA-256 为 `9f0783667f7a1e34eb0f76115cccadb5365b24fddff0c1dfc06fd98ad5f1efaf`。两份均通过 SQLite 完整性快检和外键检查。回退点 `/opt/curve/rollbacks/20261208T000256-n1n2-r19.olAI5Q6V` 保留上一版程序及 r15 挂载参数。生产沿用原学员卷，未执行回退。
- 本地构建、内容校验和 520 项测试通过，3 项依赖本地未挂载的 N4、N5 内容包而跳过。生产核对了两级匿名门禁、邀请码注册、选修开关、开课、读音判分、重登续学和课内报错，以及健康接口、旧域名跳转、五十音录音和邻站基线。
- 00:04:46 独立影视清单完成验收。原子发布后从 56 部增至 60 部，公开页面已核对《食彩之国》、东京燃气广告合集、《异兽魔都》和《古畑任三郎》。清单 SHA-256 为 `cd47cf3b1d4b1b8aa9a34b0c091fb1476f646e6da8d75f5bac4e02a18fddd0c7`，上一版为 `6c4336fda84709744f4cd2f9418badcb8c75419230eda0d81db8dfdfc1a0786d`。影视发布时容器 ID 一致，公开健康接口通过。

### 2026-12-07 邀请试用反馈与 N2、N1 读音题上线

- 北京时间 09:27，生产启用 `curve-web:32aa64e8bf31`，OCI 摘要 `sha256:159999d8e19f80046f9d025a6a68986a0054696fc396baacd797369cc4069b23`。同次切换只读 r15 内容库，SQLite SHA-256 为 `bc986adc530e95ce883eb80fdc2ebb4b10f216b59161ab9b40c49f863b358577`。按发起人确认沿用邀请试用范围，新增 N2 384 道、N1 540 道假名输入读音题，来源及派生复核记录见[归档](../content-archive/advanced/README.md#r15-读音练习开发候选)。
- 实传镜像差量 24,425,455 字节和教学压缩包 1,799,925 字节。重建归档复用 759,466,482 字节，SHA-256 为 `557a0966e28eebd41314f75db6a1eca0717e3fb4930e7604a9cd7df2f6ab3637`。发布仅重建 Curve 的 `web`，沿用原学员卷、回环端口和其他教学及录音挂载。Caddy、PB Pacer 和 Suica 的探测和容器基线一致。
- 切换前 v16 学员库快照为 `/opt/curve/backups/curve-20261207T092712+0800-yTDp0q8x.sqlite`，SHA-256 为 `05313b5b5910c7c44eca66bedf92c83f8cb998c8cd203b8ef2b6cb6060d13b9d`。隔离副本升级至 v17 后，上一版镜像写入账号与设置，再升级可以读取该写入及新版正式课报错。生产切换后 v17 快照为 `/opt/curve/backups/curve-20261207T092744+0800-zHDQcEYZ.sqlite`，SHA-256 为 `8f6bb46bae885b448fb431a748249906cf45196d768027af3c9c9b553c4e143f`。两次快照通过 SQLite 完整性快检和外键核对，备份定时器处于活动状态。回退点 `/opt/curve/rollbacks/20261207T092632-n1n2-r15.Fw1VxDRY` 保存 `ffb71873c8c2`、r14 与原发布参数。生产保留新版。
- 隔离与公网均验证了两级邀请码注册、起点调整后保留断点、内容报错去重、新读音题判分、重新登录续学和匿名门禁。公网健康接口、旧域名跳转及五十音录音文件摘要通过。起步课听写标点规则随程序发布，本地回归覆盖全角、半角标点和原有读音判分。 [开发验收](development.md#邀请试用反馈回归)
- 归档清理脚本通过 9 项 Linux 隔离测试后，按预览轮换 3 份旧完整镜像归档和 3 份已用差量，共释放 2,581,987,328 字节（约 2.40 GiB）。保留现用 `32aa64e8bf31` 与上一版 `ffb71873c8c2` 的完整归档，脚本复验两份摘要。根盘可用约 23 GiB，复查公网首页、静态资源、健康接口以及五十音录音的 GET、HEAD 和 Range 均通过，备份定时器仍为活动状态。 [部署归档轮换](release.md#部署归档轮换)

### 2026-12-06 注册邀请码缩短

- 北京时间 17:47，生产启用 `curve-web:ffb71873c8c2`，OCI 摘要 `sha256:0a9462c6d283189dd3484052eada45d8b18126bd4e2f723d25d4d215534e174c`。新签发邀请码为 8 位，旧长码继续可用，兑换不区分大小写且仅限一次。实传镜像差量 24,411,674 字节，未传输教学文件，完整归档 SHA-256 为 `61bf599f312908e043629cca7ea2367efe287f9ba082a62a9fe9c6503f9a1797`。
- 公网验证短码注册、重复兑换拒绝、会话与注销。切换后用备份副本补跑容器标准输入验收，确认 8 位、旧长码和单次兑换。只重建 Curve 的 `web`，学员卷、教学挂载、共享 Caddy 和邻站基线均一致。
- 切换前备份为 `/opt/curve/backups/curve-20261206T174636+0800-pFwT27zT.sqlite`，SHA-256 为 `7bca660e87aab4d856280b31bc056ed549fae2a27b9a1636ff4f711e61451301`。切换前后均通过 v16 完整性及外键检查。回退点为 `/opt/curve/rollbacks/20261206T174605-short-invite.XN2Qucb7`，上一版为 `024f3e9da0c5`。

### 2026-12-06 N1 与 N2 正式文字课程上线

- 北京时间 14:46 完成邀请试用切换。新镜像为 `curve-web:024f3e9da0c5`，OCI 摘要 `sha256:b11d50a3ff65a2f26bdeca579f28ebdfd4c8a06869c46be193bec73f78fe2d16`。两级启用同一 r14 只读文字包，N1 为 93 课、700 道题，N2 为 57 课、528 道题。SQLite 摘要为 `243b78df4eaf4ce1ac4c5a89276b86644b351b831541d40144d9474143a57b15`。 [r14 清单](../content-archive/advanced/manifest-r14.json)
- 实传程序差量 24,401,777 字节，复用现有归档的 759,466,482 字节，重建归档 SHA-256 为 `a1101b26ef7f7729317a62685e7061263a17684483bdb63c4ea05e19cda999d9`。内容上传包为仓库中的 r14 SQLite gzip，沿用之前的录音挂载，没有传输 MP3。
- 本地全量验证 150 课与 1,228 道题的投放和判分。隔离候选用生产备份副本验收两级的注册、起点、开课、判分和续学，候选写入后的副本可由旧镜像打开并通过 SQLite 检查。生产开放两级后通过同组公网探测、匿名门禁、新入口健康、旧域名跳转与五十音录音校验。Caddy 及邻站基线一致，其余生产挂载和学员卷保留。
- 切换前备份为 `/opt/curve/backups/curve-20261206T144553+0800-VbfsWl63.sqlite`，SHA-256 为 `890df34e7a69d2e48c9ea72a12e00d8aea7847d88c61ee0db0bcbc8d77b6ef7e`。切换前后学员库均为 v16，完整性与外键检查通过，备份定时器仍活动。上一版 `0254d65766d1` 及 Compose、发布参数可从 `/opt/curve/rollbacks/20261206T144504-n1n2-r14.sbD7VmbG` 对照恢复。生产未回退。
- 归档清理脚本只读预览已校验现用和上一版两份归档，待删清单为 `curve-web-1f1706784532.tar` 和 `curve-web-024f3e9da0c5.delta.zip`，预计释放 862,101,504 字节。等待删除授权。

### 2026-12-05 清理 N3 r1 首发验收记录与过滤

- 北京时间 09:54:19 上线 `curve-web:0254d65766d1`，OCI SHA-256 `335456750e0a127bb3d86ae30570b48ac6f69528f0075c561e772b8e709fd7bf`，沿用 N3 r5 内容挂载及 v16 学员库。现行程序移除 1,450 道 r1 旧题的排除清单、生成工具和运行时过滤，共用掌握、进度与复习继续读取统一日志。差量传输 24,147,463 字节，重建归档 SHA-256 为 `ba1f8faede6951bb5774d57b41157865fbdb19eeba9870f869e0e9e8bce29b59`。
- 停 Curve 前先用生产备份副本验证定点清理、升级、回退旧镜像继续写入、再升级。停机后对原卷生成私有备份 `/opt/curve/backups/curve-20261205T095352+0800-2JBnrWox-pre-n3-r1-purge.sqlite`，SHA-256 `9c1e1d436ef5c043a673134af53b15f04d052effe05c484bd724749362f89fbd`；旧镜像和参数记录在 `/opt/curve/rollbacks/20261205T095308-0254d65766d1.2JBnrWox`。程序回退沿用清理后的原卷。 [恢复约定](release.md#n3-r1-首发验收数据清理)
- 生产清理前后独立逐行对照，共移除唯一经核对的首发验收账号及其 19 行关联数据（11 张表），包括已兑换的邀请码、课次、作答与归档表中属于该账号的记录。其余行变化为零。用新验收账号完成公网注册、N3 r5 判分、提交去重与重新登录续学，N4 音频和共用复习门禁通过。Caddy、PB Pacer 和 Suica 与基线一致。
- 生产验收后快照 `/opt/curve/backups/curve-20261205T095415+0800-FhrnACEs.sqlite`，SHA-256 `39f7579ed169c22d53c2503116e2d227a17327349057ec9ba6846daca7f09154`。SQLite 完整性检查通过，外键异常为零，旧验收账号及 r1 作答和课次复查均无残留。全量 473 项测试通过，零跳过。
- 发布验收后，归档脚本按轮换清单清理旧镜像归档 `curve-web-ec8041085bb3.tar` 和已用差量 `curve-web-0254d65766d1.delta.zip`，文件分配量 861,995,008 字节。保留现用与回退的 `0254d65766d1`、`1f1706784532` 完整归档。轮换后复查现网镜像已移除旧清单和专用过滤文件，公网健康及备份定时器正常。

### 2026-12-05 N3 r5 题库整改交付

- 北京时间 09:34:34 确认 N3 r5 生效。只读目录 `/opt/curve/content-releases/n3-2026-12-05-r5`，课程版本 `dd1f111c794dbd02a4316ad4eacfd1aad9e918eb13945fdf5706000eb86120b5`。三份文件合计 13,563,529 字节，清单文件 SHA-256 为 `524c2e57a39641970898df91511432d0878eeb26f53ffcc47ffa3280246b36b1`，教学 SQLite SHA-256 为 `566ab3f353da3774f92c7a4abb523036b8c2bdbb59ee1f817213a4d7167c9ac5`。 [交付清单](../content-archive/n3/manifest-r5.json)
- 发布配置只切换 N3 教学挂载。Curve `web` 沿用 `curve-web:1f1706784532`、学员卷 v16 和 `trial`，其他挂载及共享服务经比对一致。切换前使用生产备份副本演练 r2 开课、切 r5 恢复、退 r2 继续答题、重启 r5 读回作答。核对原有账号、课次和学习日志。隔离演练通过，生产切换成功。
- 切换前备份 `/opt/curve/backups/curve-20261205T093404+0800-9LrT85tv.sqlite`，SHA-256 为 `50a802583ab4372ebb20417ad2cd8365dde63dbd0e217fcc54e0b4457ae2ec19`。回退点 `/opt/curve/rollbacks/20261205T093402-n3-content.3RAlzMlD` 记录恢复 r2 挂载所需参数。公网验收后另有备份 `/opt/curve/backups/curve-20261205T093430+0800-SsKxPEdf.sqlite`，SHA-256 为 `9c1e1d436ef5c043a673134af53b15f04d052effe05c484bd724749362f89fbd`。两份备份完整性检查通过，外键异常为零。
- 公网邀请码注册、旧客户端起点兼容、N3 首课读音和知义、动态选项原文判分、同一次重试只记一次、重新登录续学、跨级复习入口、N4 受保护录音和匿名门禁通过。Caddy、PB Pacer 和 Suica 与基线一致。原生客户端调用和呈现要求已同步到[接入指南](api/client-guide.md#正式课程作答续学和客户端验收)。
- 公网验收后按本次授权用仓库轮换脚本删除 `curve-web-0be33791ff8c.tar` 和 `curve-web-d980b79ed0e9.tar` 两份旧部署归档，释放约 1.55 GiB（预览核对的文件分配量为 1,663,680,512 字节）。脚本复验并保留 `1f1706784532` 与 `ec8041085bb3` 两份完整归档。轮换后复查两份归档、磁盘、N3 r5 挂载、备份定时器和公网健康均通过。

### 2026-12-05 学习库 v16 兼容层退役上线

- 北京时间 08:26:53，确认 `curve-web:1f1706784532` 生效，OCI 摘要 `sha256:379618056d5052338d25403b7b15471fd3c2413b387c59f2d9db8139e598942b`。仍为 `trial`，沿用现有教学内容挂载、原学习数据卷和回环端口。用过渡镜像归档重建候选，上传差量 25,242,695 字节，重建及归档 SHA-256 为 `214253dafcb273894c6737ee79ff21d2a5f6c215d9027f94bf64cedaf240f2bc`。完整归档位于 `/opt/curve/release-archives/curve-web-1f1706784532.tar`。
- 挂载实际 N5 与 N4 教学包的本地全量测试 441 项通过，零跳过，类型、内容及实际容器 HTTP 检查通过。生产备份副本依次验收过渡镜像在 v15 开课、候选升至 v16、退回过渡镜像在 v16 继续写入、再次切换候选读回作答和断点，覆盖假名、起步课及 N5～N3。生产未作实际回退。 [复现与断言](development.md#学习库退役跨镜像验收)
- 切换前 SQLite 快照为 `/opt/curve/backups/curve-20261205T082639+0800-MfoHb0Gz-pre-study-bridge.sqlite`，SHA-256 为 `68313e1fa83b64af719f6963329b865a195bb58584ea7d3b0de473d8fa200b8b`。现网 v16 的完整性检查通过，外键异常为零。用切换前后快照核对八张旧表的既有记录仍在归档表中，同步触发器为零。同卷回退使用 `curve-web:ec8041085bb3`，配置保存在 `/opt/curve/rollbacks/20261205T082553-1f1706784532.MfoHb0Gz`。更早的镜像仅与相应快照在隔离环境配套恢复。
- 公网确认邀请码注册、N3 起点和旧客户端兼容、N3 r2 判分及续学、跨级复习入口、N4 录音和匿名门禁。五十音图录音摘要和旧域名查询转发通过。Curve 自动备份仍启用，Caddy、PB Pacer 与 Suica 的复查结果与切换前一致。
- 本次发布结束时完成部署归档只读核对。两份超出保留范围的部署归档在之后的 N3 r5 发布验收后完成轮换。 [轮换记录](#2026-12-05-n3-r5-题库整改交付)

### 2026-12-05 共用学习日志直写过渡版上线

- 北京时间 08:18:50，切换到 `curve-web:ec8041085bb3`，OCI 摘要 `sha256:634ffee2b9f6e5418c0a77208b07f4e16ddd879751178116505c3d6d596117ec`。学员库保持 v15，继续保留旧镜像回退所需的同步结构。程序修正了 N3 r1 无效题证据的使用范围，教学内容挂载沿用 N3 r2 及已有 N5、N4 版本。用现网镜像归档重建候选，限速传输差量 25,287,660 字节，重建 SHA-256 为 `9e3f36a66f48d5e7fc0a861721093061c5946d60c750cf22f4bcce8b11175c0d`。
- 本地全量测试 441 项通过，零跳过，类型检查和候选真实 HTTP 验收通过。用生产备份副本依次运行原镜像、过渡镜像、回退原镜像写入、再启过渡镜像。确认假名错答原文及重复提交、起步课版本和断点，以及 N5～N3 的实际判分和续学均可恢复。 [跨镜像验收](development.md#学习库退役跨镜像验收)
- 切换前备份为 `/opt/curve/backups/curve-20261205T081834+0800-gQRzhksv-pre-study-bridge.sqlite`，SHA-256 为 `e248fe3830cc8a424cfb47113aef1a64ecef6840b469188a1c2585e5f7d45340`。回退参数保存在 `/opt/curve/rollbacks/20261205T081750-ec8041085bb3.gQRzhksv`。原学习卷和回环端口沿用，完整性和外键检查通过。
- 公网邀请注册、N3 判分与重登续学、复习入口、N4 保护音频和旧域名查询转发均通过。Caddy 与邻站基线无变化。公网作答后已再备份并复查健康。该过渡镜像为 v16 的同卷回退候选。

### 2026-12-05 正式课程统一学习上线

- 北京时间 02:22:53，生产切换和服务端检查完成。镜像 `curve-web:d980b79ed0e9` 对应提交 `d980b79ed0e9ce8e0391f58780fe05f3b4b3c070`，OCI 摘要 `sha256:f36e0e8742d150c1100f73550e154ff476c08708ec79df1dc2f41ecfb49c037d`。启用 N3 r2，课程版本 `8559d37f06c3207c36008461ba0c2f3bb41dcc67d5a477f223b0fefe6937cded`，继续使用邀请试用范围。仅重建 Curve 的 `web`，沿用学习卷、回环端口和其他内容挂载。N2、N1 占位课程仅在测试中注入。
- 本地挂载正式内容后的全量测试 433 项通过，跳过 0 项。类型检查、内容检查、镜像构建及真实 HTTP 验收通过。10 分钟账号在实际三等级内容中完成了 9 项去重考查，计划估时 198 秒。验证了重复开课、重试、重登续学及 N5、N4 音频分段读取。
- 生产备份副本逐表保留 v14 原记录，通过 v15 升级、旧镜像写入、再升级。切换前快照 `/opt/curve/backups/curve-20261205T022237+0800-Vi6TF1zt-pre-formal.sqlite`，SHA-256 为 `1246ded4b5b4a918ba0fc8e597d09a57235e830b75570c310ea2019270961240`。回退配置保存在 `/opt/curve/rollbacks/20261205T022222-d980b79ed0e9.Vi6TF1zt`。切换后的 v15 快照完整性检查为 `ok`，外键异常为 0。生产未执行回退。
- 公网验收覆盖邀请码注册、N3 起点及旧客户端资料字段、N3 r2 首题判分及重登续学、统一复习入口、N4 音频 GET、HEAD、Range 及匿名门禁。旧域名 301 保留路径和查询，Caddy、PB Pacer 和 Suica 的进程、容器和探测对照通过。公网验收后快照为 `/opt/curve/backups/curve-20261205T022516+0800-XpBlgZUO.sqlite`，SHA-256 为 `e248fe3830cc8a424cfb47113aef1a64ecef6840b469188a1c2585e5f7d45340`，定时备份服务正常。
- 本机与生产的旧镜像归档层编码不同，差量在校验阶段停下。实际限速传输完整压缩镜像 362,891,949 字节及 N3 内容包 2,076,347 字节。解压镜像归档的 SHA-256 为 `ef4937c154e8a5846a32f58fdb989a016c30d772ad1d5c17e9ad147cddab07b2`，通过本机与生产校验。当前和上一版归档已在 `/opt/curve/release-archives` 核对保留。 [外审逐项答复](reviews/2026-12-05-formal-study-response.md) · [第一阶段验收](architecture.md#26-正式课程统一学习第一阶段-已定)

### 2026-12-05 N3 正式文字课程上线

北京时间 00:17:07 完成 `curve-web:0be33791ff8c` 发布，提交 `0be33791ff8ca0f3e5f163fcc08d0cd4c684d569`，OCI manifest `sha256:a3de6aaed19df85b98fed6456dfd2e54ff1cb92eba3373c5bd02976fcc91ff90`。沿用 `trial` 和 `curve-production_curve_data` 学员卷。正式文字包 r1 共 41 个模块、204 课、2,213 张卡和 2,313 道练习，课程版本和只读内容摘要已校验。 [N3 内容清单](../content-archive/n3/manifest-r1.json)

- 限速上传 22,678,845 字节镜像差量和 1,984,916 字节 N3 内容归档。生产宿主机用上一版归档重建镜像，SHA-256 与隔离候选一致。基础录音和两个索引从上一版镜像迁出，共 966 个文件，目录摘要 `85bd133c38d4ad22b710be17c635ae4eab63098475a3cad2dc876f4f35347710`。原 N5、N4、历史录音和影视清单挂载沿用。 [候选文件摘要](#2026-12-05-n3-正式文字包隔离演练)
- 先在生产在线备份副本上验收 v13→v14，再暂停 Curve 写入并核对最终快照。逐表对照确认 21 张原有表的 1,467 行记录全部保留。学员库和快照的完整性检查通过，外键异常均为 0。回退点保存在 `/opt/curve/rollbacks/20261205T001637-0be33791ff8c.vSLIpnFL`，包含上一版配置、镜像引用和迁移证明。实际切换成功，沿用原卷。
- 两个域名的 HTTPS 健康检查、首页、图标、影视页及匿名门禁通过。合成验收账号在切换后继续 N5、N4 原断点，课内音频 GET、HEAD 和 Range 字节一致。N3 入口、判分、重复提交、刷新及重新登录续学均通过。验收后再次生成 v14 备份，确认包含本次作答。Caddy 配置和进程、PB Pacer 和 Suica 容器标识及探测结果均与切换前一致。

| 私有 SQLite 快照 | SHA-256 |
| --- | --- |
| `/opt/curve/backups/curve-20261205T001647+0800-vSLIpnFL-pre-n3.sqlite` | `2c60203898aa95ad3623b51461a3887aadc5ddfb38ccaefcaebd6ffec292da20` |
| `/opt/curve/backups/curve-20261205T001704+0800-zRFDm4W5.sqlite` | `1246ded4b5b4a918ba0fc8e597d09a57235e830b75570c310ea2019270961240` |

### 生产包与演练

从通过测试的提交构建 `linux/amd64` 镜像，镜像包含 SQLite 运维命令、Next.js 生产产物和基础教学文本。共享主机导入已构建镜像并挂载已校验的录音。以下是在 Windows 开发机上用隔离数据卷的演练命令。

```powershell
$env:CURVE_IMAGE = 'curve-web:m1-rehearsal'
$env:CURVE_HOST_PORT = '18092'
$env:CURVE_CONTENT_SCOPE = 'published'
$env:CURVE_LEGACY_AUDIO_SOURCE = (Resolve-Path -LiteralPath 'content/audio').Path
docker build --platform linux/amd64 --tag $env:CURVE_IMAGE .
docker compose -f compose.production.yaml -p curve-pilot-rehearsal up -d --wait
Invoke-RestMethod 'http://127.0.0.1:18092/api/health'
curl.exe --fail --head 'http://127.0.0.1:18092/audio/kana/u3042.mp3'
docker compose -f compose.production.yaml -p curve-pilot-rehearsal stop
```

生产包使用独立的 `curve-production` Compose 项目、网络和 `curve_data` 卷。应用以 `node` 用户运行，容器上限为 0.75 vCPU 和 512 MiB，日志保留三份各 10 MB。SQLite 位于 `/app-data/curve.sqlite`。`/api/health` 在内容和 SQLite 就绪时返回 `200`，生产登录接口限制每来源及容器的认证请求速率。生产 Cookie 使用 HTTPS `Secure` 标记。

后续发布采用课程完整性预检。试用候选的课程包缺失或无法加载时，先检查 `web` 日志定位级别，再核对候选配置中的内容路径、文件权限和版本摘要。正式切换前保持当前服务运行。 [候选预检与切换](release.md#正式课程完整性预检)

2026-11-30 本地演练通过。实际生产镜像完成邀请注册、学习、MP3 分段读取和认证限流检查。在线备份后，停用应用并恢复到新文件，再启动时能登录同一测试用户并从听辨断点继续。原库保留。Curve 站点配置通过 Caddy 2.11.9 本地校验。

### 2026-12-05 N3 正式文字包隔离演练

候选为提交 `0be33791ff8ca0f3e5f163fcc08d0cd4c684d569` 构建的 `curve-web:0be33791ff8c`（`linux/amd64`）。OCI manifest 为 `sha256:a3de6aaed19df85b98fed6456dfd2e54ff1cb92eba3373c5bd02976fcc91ff90`。回退演练使用本地留存的上一版生产镜像 `curve-web:e002ffd588d2` 和对应的 Compose 配置。镜像摘要已对照上线记录核验。演练在本机回环端口运行，使用独立 Compose 项目和测试卷，生产环境未切换。 [上一版生产记录](#2026-12-04-web-品牌图标上线)

- N3 正式文字包 r1 含 41 个模块、204 课、2,213 张卡和 2,313 道练习。重建后 SQLite 和署名文件的摘要一致，容器的 `node` 用户通过只读挂载加载正式包。邀请试用入口、网页署名与判分通过检查，`published` 范围和匿名请求的访问限制也通过。 [内容清单](../content-archive/n3/manifest-r1.json)
- 使用上一版生产镜像和测试账号生成 v13 学员库，完成在线备份并还原到隔离副本。备份 SHA-256 为 `b4f26107f2944765a2ba217c3067044516f6e7f851572871067a58bad23cc391`。升级到 v14 后，N5 r8 与 N4 r1 的原答题断点、会话和音频均通过验证，N3 可开课、判分和重试。基础录音独立挂载后，公开假名录音与旧版的 GET、HEAD 和 Range 对照通过。
- 回退沿用 v14 学员库。上一版继续记录了 N5 和 N4 的新作答，N3 的会话、答案及共用日额度保留。再次载入候选后，三个级别均可继续学习。各阶段 SQLite 完整性检查通过，外键异常为 0。该演练使用合成账号备份，实际切换前仍按常规发布流程备份当时的生产学员库。 [发布步骤](release.md#切换验收与回滚)

| 本地待传输产物 | 字节 | SHA-256 |
| --- | ---: | --- |
| `curve-n3-r1.tar.gz` | 1,984,916 | `514fe9aa31fc4a9d7ba621cfed13d28bea037a85e75fc8132496cb2dff26c865` |
| `curve-web-0be33791ff8c.delta.zip` | 22,678,845 | `04d59dda9e8a8fa19c8405883a443221b183d0d77f6879244694d9f80f229c2a` |
| `curve-web-0be33791ff8c.tar` | 829,006,336 | `37ef0f56219b29e2163ae71dc534193ff73ad1a4eda8bd67d4d58cf32cc4962d` |

差量已用上一版已核验的归档重建，重建结果与完整候选镜像归档的 SHA-256 一致。正式切换还需选择基础录音的独立版本目录，保留现用 N5、N4 和历史录音。 [N3 正式包](release.md#n3-文字课程包)

### 首次接入与回滚

1. 在共享主机的 `/opt/curve` 放置镜像、已校验的基础录音目录与 [生产 Compose](../compose.production.yaml)。用 Curve 专用发布环境文件指定 `CURVE_IMAGE` 和 `CURVE_LEGACY_AUDIO_SOURCE`，保留 `127.0.0.1:18082` 回源。启动后确认健康接口和匿名学习接口能正确响应。
2. 确认 `/etc/caddy/conf.d/curve.caddy` 可新增，保存当前配置快照。按共享 Caddy 小节验证合并后的完整配置，在合适窗口重载，并核对 Curve 公网入口。 [Curve 站点文件](../deploy/curve.caddy)
3. 验证 Curve 的公网 HTTPS、匿名访问限制、邀请码注册、作答和音频。通过容器内 `npm run invite:create` 生成单次邀请码，交给受邀用户。记录镜像标识和实测结果。
4. 首次接入回滚时，将 Curve 站点文件移出 `conf.d`，验证并重载 Caddy，然后停止 Curve 的 Compose 服务。保留 SQLite 卷与镜像。固定回源后的更新和回滚见[常规发布](release.md#切换验收与回滚)。

Curve 使用独立站点文件，常规应用发布沿用现有 Caddy 路由。资产和数据库由 Curve 自己的容器管理。

### 2026-12-05 历史部署上传包清理

北京时间 00:37，按已确认的清单删除 `/opt/curve/incoming` 下 34 个历史镜像及教学内容上传包和 `/opt/curve/releases/db5f973/curve-web-db5f973.tar.gz`，共释放 12.08 GiB。根盘可用空间从 13.27 GiB 增至 25.35 GiB，使用率从 65% 降至 33%。保留运行镜像、在线内容、回退配置和学员库备份。最新快照清理前后 SHA-256 一致，SQLite 完整性和外键检查通过。备份定时器处于活动状态，Curve 公网健康检查正常。

### 2026-12-05 Curve 旧域名 301

北京时间 00:28，生产 Caddy 将旧域名的 HTTP 和 HTTPS 请求直接 301 到 `https://curve.ku10.com{uri}`。公网验证通过，保留路径、重复查询参数、百分号编码和空值，新域名健康接口返回 200。Caddy 主进程、邻站配置和各容器标识与重载前一致。旧站点配置备份为 `/opt/curve/rollbacks/20261205T002801-301.aDWJcBpH/curve.caddy`。

### 2026-12-03 Curve 双域名接入

- 北京时间 17:24，生产 Caddy 的 Curve 站点增加 `curve.ku10.com`，与 `curve.pbpacer.com` 共用 `127.0.0.1:18082`。公共 DNS 的 A 记录指向 `154.21.200.170`，无 AAAA 记录。登录 Cookie 按域名生效，切换域名时使用原账号重新登录。
- 完整 Caddy 配置校验后平滑重载。两个域名均通过公网 TLS、HTTP 308 跳转、首页和健康检查。服务器侧两个域名的影视页均返回 200。Caddy 主进程、Curve 及邻站容器标识和邻站配置摘要与基线一致。PB Pacer 和 Suica 公网首页均返回 200，PB Pacer API 根路径前后均为 503。
- 回退文件为 `/opt/curve/rollbacks/20261203T172424-domains.on4ZuFqG/curve.caddy`。恢复到站点目录后，按共享 Caddy 流程校验完整配置、重载并复查旧域名及邻站。

### 操作 Curve 的 Compose

在共享主机的 Bash 会话中定义生产命令。所有后续示例沿用同一个 Compose 项目、环境文件和工作目录。

```bash
export DOCKER_HOST=unix:///var/run/docker.sock
unset DOCKER_CONTEXT COMPOSE_PROJECT_NAME CURVE_IMAGE CURVE_HOST_PORT CURVE_DB_PATH \
  CURVE_CONTENT_SCOPE CURVE_REGULAR_MATERIAL CURVE_LEGACY_AUDIO_SOURCE \
  CURVE_N5_CONTENT_SOURCE CURVE_N5_HISTORY_SOURCE CURVE_N4_CONTENT_SOURCE CURVE_N3_CONTENT_SOURCE \
  CURVE_ADVANCED_CONTENT_SOURCE CURVE_ADVANCED_CONTENT_SHA256 CURVE_MEDIA_CONTENT_SOURCE
compose=(docker compose -p curve-production --project-directory /opt/curve
  --env-file /opt/curve/release.env -f /opt/curve/compose.production.yaml)
"${compose[@]}" ps web
```

### Curve 文件传输

镜像和数据库快照走已核验主机密钥的 SSH。先在生产主机用 `install -d -m 0700 /opt/curve/incoming` 准备私有收件目录。为本次传输选唯一文件名，上传后在目的端用 `sha256sum` 核对源端的 SHA-256，再导入镜像或复制进数据卷。大文件可按服务器带宽限速。下载快照使用受控的私有目录，文件权限限制到管理者本人。

在 Windows PowerShell 中设置连接参数。将文件变量替换为实际文件路径，传输前后比较 `Get-FileHash -Algorithm SHA256` 与服务器 `sha256sum` 的结果。SQLite 快照下载到仓库外的私有目录。

```powershell
$curveHost = 'root@154.21.200.170'
$curveSsh = @('-P','22','-i',"$env:USERPROFILE/.ssh/codex-new-server-20261113",
  '-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes',
  '-o',"UserKnownHostsFile=$env:USERPROFILE/.ssh/codex-new-server-20261113.known_hosts")
# 上传镜像归档或经核验的 SQLite 快照
scp @curveSsh -l 16000 $localFile "${curveHost}:/opt/curve/incoming/"
# 下载服务器记录的 SQLite 快照到已经准备好的私有本地路径
scp @curveSsh "${curveHost}:$remoteSnapshot" $privateLocalPath
```

### SQLite 备份与恢复

SQLite 快照包含账号及凭据哈希、邀请码、会话、引导资料、学习断点和作答记录。教学 JSON 与 MP3 按[内容发布](content.md#内容批次与发布)处理。现有工具支持整库快照和整库恢复，逐用户合并、增量导入和独立分析导出仍待实现。

#### 导出 SQLite

应用运行时，由已上线的 [Curve 备份服务](../deploy/curve-backup.service)生成一致性快照。快照包含 WAL 中已提交的数据，输出为通过完整性检查的独立文件。直接复制正在写入的主库文件可能漏掉 WAL 中的更新，应从备份命令取得快照。

```bash
systemctl start curve-backup.service
journalctl -u curve-backup.service -n 15 --no-pager
```

确认日志中出现本次新生成的 `/opt/curve/backups/curve-*.sqlite` 与 SHA-256。下载时用[文件传输](#curve-文件传输)复核文件。需要离机副本时，将快照存放在经确认的私有备份存储。快照禁止进入 Git、镜像或公开共享目录。记录生成时间、应用版本、文件名及哈希。

迁移时若需要保全最后一次写入，先完成隔离演练，再停止源端 Curve `web`，用同项目的单次容器导出最终快照。选用本次唯一的文件名，核对卷内与宿主机的 SHA-256 后传输。目的端接管写入时，源端保持停止。[Node.js SQLite 备份 API](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html#sqlitebackup-sourcedb-path-options)

```bash
volume_snapshot=/app-data/backups/curve-cutover-unique.sqlite
host_snapshot=/opt/curve/backups/curve-cutover-unique.sqlite
"${compose[@]}" stop web
"${compose[@]}" run --rm --no-deps -T --pull never web \
  npm run db:backup -- "$volume_snapshot" </dev/null
(umask 077; set -C; "${compose[@]}" run --rm --no-deps -T --pull never web \
  cat -- "$volume_snapshot" </dev/null > "$host_snapshot")
"${compose[@]}" run --rm --no-deps -T --pull never web sha256sum -- "$volume_snapshot" </dev/null
sha256sum -- "$host_snapshot"
```

每天的备份由 [Curve 定时单元](../deploy/curve-backup.timer)执行。脚本检查可用磁盘空间，复制并比对 SHA-256 后才发布宿主机副本。备份目录权限为 `0700`，文件权限为 `0600`。上线验收后的快照通过 `PRAGMA quick_check`，确认包含验收账号与作答记录。备份保存在同一台宿主机，历史备份由运维人员管理。[备份脚本](../deploy/backup.sh)

#### 导入与恢复 SQLite

本节的文件导入与恢复命令已用本地隔离卷和合成数据验证。实际生产恢复按本次计划单独安排。

1. 确认要恢复的时间点和数据库与镜像的兼容性。先用对应镜像在隔离 Compose 项目、独立卷和私有回环端口演练，用测试账号核对登录、作答、续学与复习。线上数据仅在必要且经授权的环境中使用。完整恢复会回退快照之后的邀请码、会话和学习进度。
2. 在生产变更窗口，保存当前镜像、数据库路径与 `release.env`，生成一份新的现场备份。将待恢复的单文件快照上传至私有目录并核对 SHA-256。停止 Curve 的 `web`，保留现有库和它的附属文件。
3. 将快照以容器内 `node` 用户写入数据卷，比对卷内和宿主机的 SHA-256，再恢复到唯一新文件。下面的文件名按本次实际操作替换。单次容器使用现有镜像及数据卷，保持生产端口空闲。

   ```bash
   host_file=/opt/curve/incoming/curve-import.sqlite
   staged=/app-data/incoming/curve-import.sqlite
   restored=/app-data/curve-restored-unique.sqlite
   chmod 0600 -- "$host_file"
   sha256sum -- "$host_file"
   "${compose[@]}" run --rm --no-deps -T --pull never web sh -ec \
     'umask 077; mkdir -p -m 0700 /app-data/incoming; set -C; cat > "$1"' \
     sh "$staged" < "$host_file"
   "${compose[@]}" run --rm --no-deps -T --pull never web sha256sum -- "$staged" </dev/null
   # 确认两个 SHA-256 一致后再执行
   "${compose[@]}" run --rm --no-deps -T --pull never web \
     npm run db:restore -- "$staged" "$restored" </dev/null
   ```

4. 确认还原到预期文件且主要表和记录数量与快照相符。在 `/opt/curve/release.env` 将 `CURVE_DB_PATH` 改为该文件的绝对容器路径，按[常规切换命令](release.md#切换验收与回滚)启动 Curve。应用开始监听后即可能接受公网写入。健康检查可以初始化空库，必须再用既有验收账号核对资料、作答、断点与复习。
5. 若需回退，先保全新库及切换后接收的写入，确认如何处理两份库之间的数据差异，再恢复上一版数据库路径与对应镜像。
