# Doubao Seed Audio 1.5 模型使用指南

Seed Audio 1.5 是火山方舟的多模态音频生成模型。它可以根据文本、参考音频、参考视频或人物图片，生成包含对白、环境声、音效与配乐的音频，也支持音频分轨和视频翻配。

| 项目 | 说明 |
| --- | --- |
| Model ID | `doubao-seed-audio-1-5-261128` |
| 请求方式 | 同步、非流式 `POST https://ark.cn-beijing.volces.com/api/v3/contents/generations` |
| 认证方式 | `Authorization: Bearer $ARK_API_KEY` |
| 输出格式 | `wav`、`mp3`、`pcm`、`ogg_opus` |
| 输出时长 | 生成或翻配单次最多 6 分钟。分轨单条最多 6 分钟，合计最多 36 分钟 |
| 支持语种 | 生成支持 21 个语种。视频翻配支持中文或英文源视频，目标语种共 30 个 |

Seed Audio 1.5 使用方舟 Content Generation API。Seed Audio 1.0 使用 OpenSpeech 接口。实时对话可使用豆包语音合成 2.0 的双向流式接口。参见 [1.0 迁移指南](https://ark.volcengine.com/region:cn-beijing/docs/migrate-from-seed-audio-1-0)和[双向流式语音合成 WebSocket](https://docs.volcengine.com/docs/6561/2550782?lang=zh)。

## 快速上手

1. 登录火山引擎账号并开通 Seed Audio 1.5。[登录控制台](https://console.volcengine.com/) · [开通模型](https://ark.volcengine.com/region:cn-beijing/openManagement?LLM=%7B%7D&advancedActiveKey=model&projectName=default&tab=ComputerVision)
2. 可直接在控制台上传素材和调试提示词。[音频生成体验中心](https://ark.volcengine.com/region:cn-beijing/experience/audio-generation?model=doubao-seed-audio-1-5-261128) · [操作视频](https://arkdocs.tos-cn-beijing.volces.com/videos/audio-generation/seed-audio-1-5-tutorial-video.mp4)
3. 通过 API 调用时，创建 API Key，将其设为本地环境变量 `ARK_API_KEY`，然后运行下文的文生音频示例。[API Key 管理](https://ark.volcengine.com/region:cn-beijing/apikey)
4. 请求成功后，从 `content.audios` 各条目的 `url` 下载音频。音频、视频和字幕的结果 URL 有效期为 24 小时，最多下载 100 次。

## 任务速查

同一次请求只能提交一种任务。通过 `content[].role` 区分任务，每个媒体素材都需要显式设置 `role`。文本条目使用 `type: "text"`，无需设置 `role`。

| 任务 | 输入与素材 `role` | 输出 |
| --- | --- | --- |
| 文生音频 | 一条文本提示词 | 一段音频，可选生成语言字幕 |
| 音频参考（TA2A） | 文本 + 最多 6 段 `reference_audio` | 一段音频，可选生成语言字幕 |
| 图片参考（TI2A） | 文本 + 一张 `reference_image` | 一段音频，可选生成语言字幕 |
| 视频参考（TV2A） | 文本 + 一段 `reference_video` | 一段音频，可选生成语言字幕与配音视频 |
| 音视频参考（TAV2A） | 文本 + 一段 `reference_video` + 最多 6 段 `reference_audio` | 一段音频，可选生成语言字幕与配音视频 |
| 音频分轨 | 文本 + 一段 `separate_audio` | 最多 6 条音轨 |
| 视频翻配 | 一段 `dubbing_video` + `dubbing_config.target_language` | 一段音频，可选源语言字幕、目标语言字幕与配音视频 |

图片只能单独作为参考素材。视频参考可使用有音轨或无音轨的视频，视频翻配建议使用带有可辨识语音的源视频。

## 调用示例

### 文生音频

在提示词中写出完整台词，并描述说话人的音色、情绪、语速，以及环境声、配乐和音效的安排。文生音频与多模态参考生音频均要求提供具体台词，纯音乐请求会报错，模型也不会自动补写台词。[官方音频示例](https://arkdocs.tos-cn-beijing.volces.com/audio/audio-generation/seed-audio-1-5-t2a-cn.wav)

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {
        "type": "text",
        "text": "生成约 8 秒的护肤品广告音频。开场用轻柔的合成器铺底。女播音员用清晰、温和的普通话说道：[1.5s:5.5s]“把每天的护肤，变成留给自己的一点时间。”台词结束后加入轻微水滴声，配乐自然淡出。"
      }
    ],
    "output_format": "wav",
    "audio_config": {
      "sample_rate": 44100
    },
    "include": ["subtitles.srt", "subtitles.jsonl"],
    "watermark": true
  }'
```

### 多模态参考生音频

音频参考用于复用参考音色，图片参考用于根据人物特征匹配音色，视频参考用于根据画面与动作安排对白、音效和配乐。以下示例同时传入视频和音频，用参考音色为画面配音。只传视频即为 TV2A，只传音频即为 TA2A。TI2A 使用 `type: "image_url"`、`image_url.url` 和 `role: "reference_image"`。[官方参考与成品示例](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5#omni-reference-to-audio)

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {
        "type": "text",
        "text": "旁白使用 @音频1 的音色，用温和的普通话说：[1.0s:5.0s]“出门那天，我只带走了一只箱子和这块怀表。”根据画面补充轻微的表链声与雨声，配乐保持安静。"
      },
      {
        "type": "video_url",
        "video_url": {
          "url": "https://arkdocs.tos-cn-beijing.volces.com/videos/audio-generation/seed-audio-1-5-tav2a-reference-video.mp4"
        },
        "role": "reference_video"
      },
      {
        "type": "audio_url",
        "audio_url": {
          "url": "https://arkdocs.tos-cn-beijing.volces.com/files/audio-generation/seed-audio-1-5-tav2a-reference-audio.wav"
        },
        "role": "reference_audio"
      }
    ],
    "output_format": "wav",
    "include": ["video_url", "subtitles.srt", "subtitles.jsonl"]
  }'
```

### 音频分轨

在提示词中明确需要哪些轨道。每条音轨包含 `type` 和 `description`。`type` 可为 `speaker`（人声）、`sfx`（音效）、`bgm`（背景音乐）或 `composite`（复合轨）。需要合并类别时，可写成“人声一轨，音乐和音效合成一轨”。分轨按实际输出音频总时长计费，不支持字幕和语速、音量、音调调节。[官方分轨示例](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5#separate-audio)

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {"type": "text", "text": "将所有人声、背景音乐和音效分别拆为一条音轨。"},
      {
        "type": "audio_url",
        "audio_url": {
          "url": "https://arkdocs.tos-cn-beijing.volces.com/audio/audio-generation/seed-audio-1-5-separate-input.mp3"
        },
        "role": "separate_audio"
      }
    ],
    "output_format": "wav",
    "audio_config": {"sample_rate": 44100}
  }'
```

### 视频翻配

视频翻配保留画面，替换音轨，并可输出源语言和目标语言字幕。请求只接受视频作为主体素材，无需提供文本提示词。附件说明处理耗时为 10 分钟量级，调用方需留出足够的请求超时。字幕以独立文件返回，翻配任务不支持语速、音量、音调调节。Seedance 生成的视频可以作为源素材。[Seedance 2.5 模型使用指南](Seedance-2.5-系列模型使用指南.md)

#### 自动翻译配音

只设置 `target_language` 时，模型先翻译再配音。可通过 `dubbing_config.glossaries` 传入最多 20 个词对。源词和目标词不同时指定译法，相同时作为热词帮助识别。下例将英语视频翻配为法语。[官方翻配示例](https://docs.volcengine.com/docs/82379/2862262#translate-and-dub)

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  --max-time 900 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {
        "type": "video_url",
        "video_url": {
          "url": "https://arkdocs.tos-cn-beijing.volces.com/videos/audio-generation/seed-audio-1-5-dubbing-input-en.mp4"
        },
        "role": "dubbing_video"
      }
    ],
    "dubbing_config": {"target_language": "fr"},
    "output_format": "wav",
    "include": ["video_url", "subtitles.srt", "subtitles.jsonl", "subtitles_source.srt", "subtitles_source.jsonl"]
  }'
```

#### 按目标语言字幕配音

已有译文时，在 `dubbing_config.custom_subtitle` 提供 UTF-8 编码的 SRT 文件，支持 URL 或 TOS URI。字幕语言须与 `target_language` 一致，每条字幕最长 15 秒。时间戳须非负、按顺序排列且不得重叠或超出视频时长，每条的开始时间须早于结束时间。模型按给定台词和时间轴配音。`custom_subtitle` 与 `glossaries` 互斥。

```json
{
  "dubbing_config": {
    "target_language": "en",
    "custom_subtitle": {
      "format": "srt",
      "url": "https://example.com/target.srt"
    },
    "dialogue_enhancement": "medium"
  }
}
```

两种翻配方式都支持 `dialogue_enhancement`。`off` 为默认值，`low` 轻度压低背景，`medium` 在人声出现时降低背景音并在停顿时恢复，`high` 大幅降低背景音但仍保留环境声与配乐。

## 固定音色

在多模态参考生音频任务中，通过 `audio_url.url` 引用固定音色。同一个请求可混用预置音色和自有音色，音色 ID 与其他参考音频合计最多 6 段。

| 音色 | `audio_url.url` | `role` |
| --- | --- | --- |
| 平台预置音色 | `speaker://<SPEAKER_ID>` | `reference_audio` |
| 自有音色 | `file://<FILE_ID>` | `reference_audio` |

预置音色 ID 可从官方音色列表查询。[预置音色与试听](https://docs.volcengine.com/docs/DoubaoVoice/Tonelist-1?lang=zh)

自有音色需先通过 Files API 上传 WAV 或 MP3，音频时长为 2–30 秒，文件不超过 15 MB。注册音色使用方舟默认托管存储，账号默认最多注册 1,000 个音色文件，同时受全局 20 GB 总容量限制。取响应中的 `id` 拼接为 `file://<FILE_ID>`，文件过期或删除后该 ID 失效。[Files API 上传文件](https://ark.volcengine.com/region:cn-beijing/docs/upload-files-api)

```bash
curl https://ark.cn-beijing.volces.com/api/v3/files \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -F 'purpose=voice' \
  -F 'model=doubao-seed-audio-1-5-261128' \
  -F 'file=@voice_sample.wav' \
  -F 'description=中文青年女性音色' \
  -F 'expire_at=-1'
```

## 输出参数

| 字段或 `include` 条目 | 说明 |
| --- | --- |
| `output_format` | 默认 `wav`，另支持 `mp3`、`pcm`、`ogg_opus` |
| `audio_config.sample_rate` | WAV、MP3、PCM 支持 8000、16000、24000、32000、44100、48000 Hz，默认 44100 Hz。OGG Opus 仅支持 48000 Hz |
| `audio_config.speech_rate` | 文生音频和多模态参考生音频可用。范围 `[-50, 100]`，默认 `0`，端点约为 0.5 倍和 2 倍 |
| `audio_config.loudness_rate` | 文生音频和多模态参考生音频可用。范围 `[-50, 100]`，默认 `0`，端点约为 0.5 倍和 2 倍 |
| `audio_config.pitch_rate` | 文生音频和多模态参考生音频可用。范围 `[-12, 12]`，默认 `0` |
| `video_url` | 仅 TV2A、TAV2A 和视频翻配可用。输出视频与输入视频格式一致 |
| `subtitles.srt`、`subtitles.jsonl` | 生成语言字幕。生成任务的 SRT 为句级、JSONL 为字级，视频翻配的两种格式均为句级 |
| `subtitles_source.srt`、`subtitles_source.jsonl` | 源语言字幕，仅视频翻配可用，两种格式均为句级 |
| `watermark` | 默认 `false`。设置为 `true` 时在音频末尾添加音频节奏标识 |

输出成品视频时，保持 `speech_rate` 未设置或为默认值 `0`。变速只作用于音轨，会影响音画同步。

## 提示词写法

- 写出每句台词，注明角色、语言、音色、情绪和语速。可以描述停顿、笑声、叹息等表演细节。
- 给出预期总时长，用 `[1.5s:5.5s]` 等时间区间安排对白、配乐与音效。分轨的输出时长由输入音频决定，翻配的输出时长由输入视频决定。
- 参考多个音色时，按 `content` 中参考音频的顺序用 `@音频1`、`@音频2` 等标记绑定角色。
- 使用视频参考时，直接描述需要生成的内容。模型读取已上传的视频画面，提示词不支持 `@视频` 标记。

可选的 `seed-audio-1-5-pe` Skill 用于整理提示词和补充表演、配乐、环境声及时间安排，不调用生成 API。官方安装命令如下。[官方提示词指南](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5-prompt-guide)

```bash
npx --yes skills@latest add "https://arkdocs.tos-cn-beijing.volces.com/skills/" \
  --skill seed-audio-1-5-pe \
  --yes
```

安装后可在 Agent 对话中输入“请使用 `seed-audio-1-5-pe` 优化以下提示词，保留原始台词和要求，仅返回修改后的提示词”。

## 支持语种

| 使用场景 | 语种代码 |
| --- | --- |
| 文生音频和多模态参考生音频（21 种） | `zh`、`en`、`ja`、`ko`、`es-MX`、`de`、`fr`、`pt-BR`、`th`、`id`、`vi`、`ms`、`ar`、`es-ES`、`pt-PT`、`fil`、`it`、`ru`、`nl`、`pl`、`tr` |
| 视频翻配（30 种） | 上述 21 种，加 `sv`（瑞典语）、`fi`（芬兰语）、`da`（丹麦语）、`no`（挪威语）、`cs`（捷克语）、`hu`（匈牙利语）、`el`（希腊语）、`ro`（罗马尼亚语）、`hi`（印地语） |

视频翻配的源语言为中文或英文。生成可指定英音、美音、印度英语等口音，暂不支持纯方言。

## 输入、保存与限流

| 素材 | 支持格式和传入方式 | 限制 |
| --- | --- | --- |
| 提示词 | `type: "text"` | 每请求最多一条，最长 10,000 字符，超出部分自动截断 |
| 参考音频 | WAV、MP3。支持 URL、Base64 或音色 ID | 单段 2–30 秒、最多 15 MB。含音色 ID 最多 6 段，总时长最多 180 秒 |
| 待分轨音频 | WAV、MP3。支持 URL 或 Base64 | 仅一段，2–360 秒，最多 90 MB |
| 参考图片 | JPEG、PNG、WebP、BMP、TIFF、GIF、HEIC、HEIF。支持 URL 或 Base64 | 仅一张，最多 10 MB。宽高比 0.4–2.5，宽和高各为 300–6000 px。不能与音频或视频同时传入 |
| 参考或翻配视频 | MP4、MOV。支持 HTTP(S) URL 或 TOS URI | 仅一段，4–360 秒，12–60 FPS，分辨率支持 360p、480p、720p、1080p。宽高比 0.4–2.5，宽和高各为 300–6000 px，总像素数为 172,800–2,086,876 |

- 请求体上限为 128 MB，较大的音频或图片优先通过 URL 传入。
- 视频通过 HTTP(S) URL 传入时最多 200 MB，通过 TOS URI 传入时最多 1 GB。TOS Bucket 须与模型推理接入点属于同一账号和 Project，并完成授权。[TOS 授权说明](https://ark.volcengine.com/region:cn-beijing/docs/file-api#tos-authorization)
- 产物 URL 保留 24 小时，最多下载 100 次。
- 同一主账号下，同一模型的版本共享同步接口额度，最多 120 请求/分钟、5 个并发请求。

## 参考资料

根据提供的 Seed Audio 1.5 文档整理，调用示例使用示例素材与简化提示词。

- [Seed Audio 1.5 官方使用指南](https://docs.volcengine.com/docs/82379/2862262)
- [音频生成 API](https://ark.volcengine.com/region:cn-beijing/docs/generate-audio-api)
- [Seed Audio 1.5 提示词指南](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5-prompt-guide)
