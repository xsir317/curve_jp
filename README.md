# curve(暂定代号)

Curve 是面向中文母语者的日语学习应用，按 JLPT 分级整理从零到 N1 的学习内容。按项目采用的分级参考词表，课程覆盖 N5 至 N1 的绝大部分词汇。N5 至 N3 的词汇纳入本级默认课程，N2、N1 默认学习核心词汇，选修词汇可自行开启。 [当前收录范围](docs/product.md#31-当前收录范围)

N2、N1 全量词汇增补已在 r19 开发预览验收。正式站点开放邀请试用，已发布内容见上线记录。 [Curve](https://curve.ku10.com/) · [上线记录](docs/operations.md#curve)

## 文档

| 文档 | 内容 |
|---|---|
| [docs/product.md](docs/product.md) | 项目目标、愿景、目标用户、产品原则、产品形态 |
| [docs/architecture.md](docs/architecture.md) | 系统架构、数据结构、技术选型 |
| [docs/interaction.md](docs/interaction.md) | 文字阶段、起步期和常规期的交互与已定规则 |
| [docs/ui.md](docs/ui.md) | 已定的界面风格、基础交互和页面线框图 |
| [docs/mvp.md](docs/mvp.md) | MVP 范围:做什么、不做什么、里程碑、评审基准 |
| [docs/outside-resources.md](docs/outside-resources.md) | 站外学习资源推荐清单 |
| [docs/kanban.md](docs/kanban.md) | 工作看板:进行中、待办、待决策、延后事项 |
| [AGENTS.md](AGENTS.md) | 项目开发约定 |
| [docs/development.md](docs/development.md) | 本地环境状态、配置和运行说明 |
| [客户端接入与交互](docs/api/client-guide.md) | 第三方联调、学习流程、音频与错误处理 |
| [客户端 OpenAPI](docs/api/openapi.yaml) | `/api/v1` 请求、响应与共享音频的机器可读规范 |
| [客户端外观约定](docs/api/client-appearance.md) | 移动端布局、字体、颜色、无障碍和五十音图打印 |
| [docs/content.md](docs/content.md) | 已整理的内容、数据文件、来源和审核状态 |
| [docs/content-production-guide.md](docs/content-production-guide.md) | N5、N4 内容制作复盘与后续起草、审阅、配音和接入指南 |
| [docs/content-staging/README.md](docs/content-staging/README.md) | N5、N4 待入库文稿和逐条复核记录 |
| [docs/mobile-verification.md](docs/mobile-verification.md) | 手机微信、日文输入法和音频实测 |
| [docs/release.md](docs/release.md) | 应用发布、镜像层复用、切换与回退 |
| [docs/operations.md](docs/operations.md) | 共享服务器、首次接入、文件传输与 SQLite 导入导出 |

## 分工

- 发起人:产品决策、安排开发和内容整理工作。
- Claude:讨论产品和需求、确定技术架构、后续评审以防跑偏。不负责写代码。

## 文档约定

- 文档里标注 **【已定】** 的是讨论中达成共识的内容;标注 **【建议】** 的是提出但尚未确认的方案;标注 **【待定】** 的是还没有讨论的问题。
- 决策发生变化时直接改对应文档,并在看板的"决策记录"里追加一行。
