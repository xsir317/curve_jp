# N5 语法骨架来源与许可

[语法骨架](n5-grammar-skeleton.json)收录固定快照中的全部 81 条 N5 参考句型。数据来自 OpenJLPT 贡献者编写的语法清单，级别采用社区分级。现行 JLPT 自 2010 年改制后停止公布官方分级语法表。[OpenJLPT 上游署名](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md) · [JLPT 官方常见问题](https://www.jlpt.jp/faq/)

## 快照及改动

- OpenJLPT 0.3.0，提交 `0d1d3410bec90bd4098a7c72de820543cb4f707c`。[N5 原始 JSON](https://raw.githubusercontent.com/evanclan/OpenJLPT/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/grammar/n5.json) · [版本元数据](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/data/json/meta.json)
- 原始 JSON 的 SHA-256 为 `fb8151594263f5e98372adc51d4498578bc198e22259b161fba524eea2faa0bd`。
- 提取上游用法键 `id`、句型 `pattern` 和级别 `levels`，添加本地 `sample_ids`。全部 20 条本地语法知识点各有一处关联。没有可关联样例的条目使用空数组。
- 2026-12-01 项目复核调整 `made` 与 `ku-nai-katta-ku-nakatta` 的展示标签，分别注明时间或地点终点与い形容词普通体活用。 [复核记录](../docs/content-review.md#第二轮复核结果)

`sample_ids` 记录已编写样例所覆盖的用法。以上游「を」为例，参考条目涵盖直接宾语及移动的经过和出发地点，现有样例覆盖直接宾语。「ている」的进行和结果状态也在上游合列。可后续核对对比助词「は」、引述助词「と」和名词谓语的普通体过去否定等候选用法。[东京外国语大学格助词](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/explanation/053.html) · [名词谓语普通形](https://www.coelang.tufs.ac.jp/mt/ja/gmod/contents/card/041.html) · [《いろどり》初级 1](https://www.irodori.jpf.go.jp/assets/data/elementary01/pdf/Y_all.pdf)

## 署名及使用条款

派生语法骨架按 CC BY-SA 4.0 提供，允许商业使用。公开分发时须保留 OpenJLPT 贡献者署名、注明改动，并以相同或兼容许可发布派生语法数据。[OpenJLPT 许可](https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/LICENSE) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
