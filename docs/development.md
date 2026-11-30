# 本地开发

## 当前状态

仓库处于阶段 0。`compose.yaml` 的 `tools` 服务使用 Node.js 24 运行 TypeScript、Zod 校验和单元测试。当前可在本地检查[内容数据](content.md)，也可打开手机兼容测试页。学习应用和数据库的启动命令将在 M1 落地时补充。

## 安装与校验

启动 Docker Desktop，在仓库根目录运行：

```powershell
docker compose run --rm tools npm ci --ignore-scripts --no-audit --no-fund
docker compose run --rm tools npm test
docker compose run --rm tools npm run typecheck
docker compose run --rm tools npm run content:check
```

首次安装会从 npm 公共注册表下载锁定的依赖。`tools` 每次执行完即退出，源码从宿主机挂载，依赖保存在 Compose 的 `node_modules` 卷。修改依赖后重跑 `npm ci`。

`content:check` 校验文件结构、唯一标识和跨文件引用，并输出实际条数与待审核条数。退出码 `0` 表示结构和引用通过。内容检查可离线运行，无需 API 密钥。

## 手机兼容测试页

先安装依赖，再启动本机预览：

```powershell
docker compose run --rm --publish 127.0.0.1:4173:4173 tools npm run probe:mobile
```

在开发机打开 `http://127.0.0.1:4173/`。手机连接、输入法设置和测试步骤见[手机输入与音频实测](mobile-verification.md)。

## 重建平假名与辨音音频

修改这批音频的读法或题组后，可以使用 [Open JTalk 声库](../content/audio/kana/NOTICE.md) 重建音频。先按前文安装依赖，再运行：

```powershell
docker compose build audio-tools
docker compose run --rm audio-tools npm run content:audio
docker compose run --rm tools npm test
```

镜像从 Debian 的签名软件仓库安装 Open JTalk、词典、声库和 LAME。重建时逐条校对引擎输出的音素，全部通过后将 MP3 写入 `content/audio/kana/`。普通测试直接读取仓库中的 MP3。

## 环境约定

- 默认用 Docker Compose 运行前后端、测试和数据库相关操作。挂载本地源码以支持热更新，为 `node_modules` 使用独立容器卷。开发流程不依赖宿主机安装 Node.js 或 npm。
- 调试时发现 Docker 或项目容器未启动，可以自行启动，也可以暂停依赖该环境的工作并请用户操作。启动后确认相关服务就绪，再继续开发或测试。
- 配置和启动步骤随代码一起维护。密钥禁止入库，示例配置仅使用占位值。
- 清空开发数据卷前，先征得用户确认。
