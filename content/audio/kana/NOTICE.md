# 平假名音频来源

`cosyvoice-` 开头的 MP3 为阿里云百炼 CosyVoice-v2 合成，使用日语女声音色 `loongtomoka_v2`。输入来自 [假名数据](../../kana.json) 和 [辨音题组](../../kana-discrimination.json)。生成请求开启 AI 标识，文件按接口原样保存。[CosyVoice HTTP 接口](https://www.alibabacloud.com/help/en/model-studio/cosyvoice-tts-http-api)

「へ／ヘ」的单音曾在试听时被听成 `ke`，现用明确读作 `he` 的日语同音词输入重新合成。`cosyvoice-u3078-r2.mp3` 用于新课和五十音图，已保存课次使用的 `cosyvoice-u3078.mp3` 也指向同一音频内容。方向助词「へ」在课内通过句子示范 `e`。

其余 MP3 用于已保存的课次，由 Open JTalk 1.11 使用 HTS 声库 NIT ATR503 M001 1.05 合成，随后编码为单声道 MP3。输入来自相同的假名和辨音数据。

HTS 声库由 HTS Working Group 发布，署名 Nagoya Institute of Technology, Department of Computer Science 和 Tokyo Institute of Technology, Interdisciplinary Graduate School of Science and Engineering。随本目录音频保留声库署名与许可链接。[上游声库及许可声明](https://sourceforge.net/projects/open-jtalk/files/HTS%20voice/hts_voice_nitech_jp_atr503_m001-1.05/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
