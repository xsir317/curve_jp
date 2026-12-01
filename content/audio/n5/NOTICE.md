# N5 音频来源

初始批次由阿里云百炼 CosyVoice-v2 合成，使用日语女声音色 `loongtomoka_v2`，生成请求开启 AI 标识。试听修订使用 CosyVoice v2 / v3、Qwen-Audio 3.1 Flash 和 Qwen3 TTS Flash，并按需要处理首尾静音或音量。含「図書館」的五条例句采用 Qwen-Audio 的日语男声「凪」，词汇录音采用 CosyVoice v3。模型选择、试听反馈与定稿见[音频复核记录](../../../docs/content-review.md)。

例句按语料 ID 命名，合成用日文原文，修订时可明确标注易读错的词。`vocabulary.json` 用词形与指定读音查找词汇音频，并保留已编写教学义项的 ID。不同写法的同音词各有文件，相同词形和读音的义项共用同一份音频。音频修订沿用原文件名，起步课播放地址根据文件内容更新缓存参数。

「伯母さん」的 `w-671ed0a230db7c92.mp3` 使用已确认的[辨音录音「おばさん」](../kana/cosyvoice-kd.vowel_length.01.1.mp3)原始字节。

「お祖父さん」的 `w-44071d69e10cd261.mp3` 使用已确认的[辨音录音「おじいさん」](../kana/cosyvoice-kd.vowel_length.02.2.mp3)原始字节。
