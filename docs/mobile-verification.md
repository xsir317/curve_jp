# 手机输入与音频实测

看板 0.9 的测试页覆盖罗马字转假名、日文输入法组字、首次播放、重听和慢速播放。事件计数和音频状态显示在页面上。

## 在手机上打开

先按[本地开发文档](development.md#安装与校验)安装依赖。让 Windows 开发机与手机连接同一可信 Wi‑Fi。在 Windows 运行 `ipconfig`，找到当前 Wi‑Fi 适配器的 IPv4 地址，再用它替换下面的示例地址。

```powershell
$probeAddress = '192.168.1.10'
docker compose run --rm --publish "${probeAddress}:4173:4173" tools npm run probe:mobile
```

在手机浏览器中访问 `http://192.168.1.10:4173/`，将示例地址换成刚才的 IPv4，再用微信内置浏览器打开同一地址。先用系统浏览器可以确认手机和开发机之间的连接。记录手机型号、系统和微信版本。测试结束后用 Ctrl+C 停止测试容器。[Docker Compose 端口说明](https://docs.docker.com/reference/cli/docker/compose/run/) · [Windows ipconfig](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/ipconfig)

## 日文输入法

- iPhone 在「设置 → 通用 → 键盘 → 键盘 → 添加新键盘」添加「日语－罗马字」。输入时长按键盘的切换键，选择日语－罗马字或英文。[Apple 键盘指南](https://support.apple.com/guide/iphone/add-or-change-keyboards-iph73b71eb/27/ios/27) · [Apple 支持的键盘列表](https://www.apple.com/ios/feature-availability/)
- Android 使用 Gboard 时，在键盘设置的「语言 → 添加键盘」选择日语和 QWERTY 布局。输入时长按空格键切换日语或英文。[Gboard 添加语言指南](https://support.google.com/gboard/answer/7068494?co=GENIE.Platform%3DAndroid&hl=zh-Hans)

日语罗马字布局可以试 `xa` 或 `la` 输入「ぁ」，`xtu` 或 `ltu` 输入「っ」。使用带小字切换键的 12 键假名布局时，可先输入「あ」或「つ」，再用布局的小字切换键。 [课程输入指南](content.md#小假名输入) · [Gboard 12 键说明](https://www.docomo.ne.jp/binary/pdf/support/manual/SO-01M_J_syousai_11.pdf#page=61)

## 实测步骤

| 检查 | 预期 |
| --- | --- |
| 英文键盘分别输入 `gakkou`、`xa`、`xtu` 后按回车 | 假名预览依次显示「がっこう」「ぁ」「っ」，每次提交计数加一 |
| 用日文罗马字键盘组字并确认「学校」候选 | 确认候选时计数保持原值，之后单独点「提交测试」才加一，结果保留「学校」 |
| 用日文罗马字键盘提交「がっこう」，另试 `xa` 和 `xtu`，再试取消候选或切换键盘 | 假名可直接使用，小字正确显示。取消候选和切换键盘时计数保持原值 |
| 首次打开页面并点「播放 / 重听」 | 事件记录分别显示无手势尝试与点击结果。点击后应能听见声音，重听从头播放 |
| 点「慢速」和「切换音频」 | 播放速度为 0.75 倍，可听出「おばさん」与「おばあさん」的区别 |
| 微信退到后台再回来 | 再次点击播放可听见声音，输入不发生意外提交 |

如果候选确认时计数变化，展开「实测事件记录」并记下 `compositionend` 与回车的先后，以及 `isComposing` 和 `keyCode`。例如 WebKit 有先发出 `compositionend`，随后以 `229` 标记候选确认回车的情况。[WebKit 组字事件记录](https://bugs.webkit.org/show_bug.cgi?id=324380)

## 验证状态

| 环境 | 当前结果 |
| --- | --- |
| Docker 自动检查 | 通过。覆盖组字状态、回车与按钮提交、罗马字转写、音频 HTTP Range 和 HEAD 响应 |
| 桌面 Chromium，390 px 窄屏 | 英文转写后按回车成功，手动输入的汉字可提交。初始自动播放被阻止，点击、慢速及换音频均可播放。页面无横向溢出 |
| 手机微信 | 发起人于 2026-12-02 实测并再次确认目前无兼容问题。机型、系统、微信版本及日文输入法和音频的逐项覆盖可随下次实测补记。[评审答复](reviews/2026-12-02-m2-m3-review.md#7-发起人答复和据此调整的建议2026-12-02) |
