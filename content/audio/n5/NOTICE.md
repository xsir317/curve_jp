# N5 音频来源

本目录的 MP3 由阿里云百炼 CosyVoice-v2 合成，使用日语女声音色 `loongtomoka_v2`。生成请求开启 AI 标识，文件按接口原样保存。[CosyVoice HTTP 接口](https://www.alibabacloud.com/help/en/model-studio/cosyvoice-tts-http-api)

例句按语料 ID 命名，合成用日文原文。`vocabulary.json` 用词形与指定读音查找词汇音频，并保留已编写教学义项的 ID。不同写法的同音词各有文件，相同词形和读音的义项共用同一份音频。

「伯母さん」的 `w-671ed0a230db7c92.mp3` 使用已确认的[辨音录音「おばさん」](../kana/cosyvoice-kd.vowel_length.01.1.mp3)原始字节。
