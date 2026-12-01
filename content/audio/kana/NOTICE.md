# 平假名音频来源

`cosyvoice-` 开头的 MP3 由阿里云百炼 CosyVoice 合成。初始批次使用 CosyVoice-v2 的日语女声音色 `loongtomoka_v2`，输入来自[假名数据](../../kana.json)和[辨音题组](../../kana-discrimination.json)，生成请求开启 AI 标识。[CosyVoice HTTP 接口](https://www.alibabacloud.com/help/en/model-studio/cosyvoice-tts-http-api)

- `cosyvoice-u3048-r2.mp3`（え／エ）从原有合成录音收紧首部静音并延长发声。
- `cosyvoice-u304a-r2.mp3`（お／オ）从原有合成录音收紧首部静音并提高音量。
- `cosyvoice-u304e-r2.mp3`（ぎ／ギ）取 CosyVoice 合成的「ぎりぎり」首拍，也是「き／ぎ」辨音的录音。
- `cosyvoice-u3058-r3.mp3`（じ／ジ）和 `cosyvoice-u3062-r3.mp3`（ぢ／ヂ）共用一段从 CosyVoice v3「じ。」剪辑的录音。
- `cosyvoice-u3078-r3.mp3`（へ／ヘ）从词汇录音[「部屋」](../n5/w-23523bbf8d9c4bfb.mp3)截取「へや」的首拍。此前两版单音分别收到类似 `ke` 和「はい」的试听反馈。方向助词「へ」通过原有[例句](../n5/s.n5.w.005.mp3)示范 `e`。
- `cosyvoice-u3093-r6.mp3`（ん／ン）取词汇录音[「パン」](../n5/w-6a195ff6cdc9b37c.mp3)尾拍，保音高放慢后保留自然衰减。

五十音图使用版本化地址。邀请试用的假名课程按当前素材表播放单音和辨音录音，首发时已经开始的课次也使用同一套素材。保存的课次地址供旧镜像回退使用。剪辑选择与试听结论见[音频复核记录](../../../docs/content-review.md)。

其余 MP3 用于已保存的课次，由 Open JTalk 1.11 使用 HTS 声库 NIT ATR503 M001 1.05 合成，随后编码为单声道 MP3。输入来自相同的假名和辨音数据。

HTS 声库由 HTS Working Group 发布，署名 Nagoya Institute of Technology, Department of Computer Science 和 Tokyo Institute of Technology, Interdisciplinary Graduate School of Science and Engineering。随本目录音频保留声库署名与许可链接。[上游声库及许可声明](https://sourceforge.net/projects/open-jtalk/files/HTS%20voice/hts_voice_nitech_jp_atr503_m001-1.05/) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)
