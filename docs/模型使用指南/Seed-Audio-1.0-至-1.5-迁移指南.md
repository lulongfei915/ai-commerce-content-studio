# Seed Audio 1.0 至 1.5 迁移指南

Seed Audio 1.5 扩展了生成时长、支持语种和参考素材数量，并新增参考视频生音频、音频分轨和视频翻配能力。

Seed Audio 1.0 使用 OpenSpeech 接口，Seed Audio 1.5 使用火山方舟 Content Generation API。本文对比接口、鉴权、请求与响应字段，并提供迁移检查清单。

[火山方舟原文](https://ark.volcengine.com/region:cn-beijing/docs/migrate-from-seed-audio-1-0) · [Seed Audio 1.5 模型使用指南](Seed-Audio-1.5-模型使用指南.md)

## 核心能力对比

| 模型能力 | Seed Audio 1.0 | Seed Audio 1.5 |
| --- | --- | --- |
| 文生音频 | 支持 | 支持 |
| 文本 + 音频参考 | 支持 | 支持 |
| 文本 + 图片参考 | 支持 | 支持 |
| 文本 + 视频参考 | — | 支持 |
| 文本 + 音频 + 视频参考 | — | 支持 |
| 音频分轨 | — | 最多输出 6 条音轨，支持人声、音效、背景音乐和复合轨 |
| 视频翻配 | — | 支持自动翻译配音或按目标语言字幕配音，可选输出翻配视频、原文字幕和目标语言字幕 |
| 参考素材数量上限 | 1 张图片或 3 段音频 | 1 张图片、最多 6 段音频（总时长不超过 180 秒）、1 段视频。图片不能与音频或视频同时传入 |
| 提示词长度上限 | 3000 字符 | 10000 字符 |
| 输出音频时长 | 最长 2 分钟 | 最长 6 分钟 |
| 支持语种 | 20 种 | 生成场景 21 种。视频翻配支持中文或英文源视频，可翻配至 30 个目标语种 |
| 字幕输出格式 | 内嵌字幕对象 | SRT 或 JSONL 字幕文件。视频翻配可返回源语言字幕和目标语言字幕 |
| 字幕时间戳粒度 | 句级和字/词级 | SRT 为字幕条目级或句级。JSONL 在参考生成场景为字级，在视频翻配场景为句级 |

## 示例对比

以下对比文生音频和参考音频生音频的请求与响应结构。[Seed Audio 1.5 官方教程](https://ark.volcengine.com/region:cn-beijing/docs/seed-audio-1-5)

### 文生音频

#### Seed Audio 1.0 请求

```bash
curl https://openspeech.bytedance.com/api/v3/tts/create \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $SEED_AUDIO_1_0_API_KEY" \
  -d '{
    "model": "seed-audio-1.0",
    "text_prompt": "女声清晰自然地说道：欢迎体验音频生成。时长约 5 秒，无背景音乐。",
    "audio_config": {
      "format": "wav",
      "sample_rate": 44100
    },
    "watermark": {
      "aigc_watermark": true
    }
  }'
```

#### Seed Audio 1.0 响应

```http
status: 200
X-Tt-Logid: 2026070219553428A01BE5CBAB2D831E92

{
  "audio": "<BASE64_AUDIO>",
  "duration": 5.0,
  "original_duration": 5.0,
  "url": "https://example.com/generated/audio.wav"
}
```

#### Seed Audio 1.5 请求

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {
        "type": "text",
        "text": "女声清晰自然地说道：欢迎体验音频生成。时长约 5 秒，无背景音乐。"
      }
    ],
    "output_format": "wav",
    "audio_config": {
      "sample_rate": 44100
    },
    "watermark": true
  }'
```

#### Seed Audio 1.5 响应

```json
{
  "id": "<REQUEST_ID>",
  "model": "<ACTUAL_MODEL_VERSION>",
  "content": {
    "audios": [
      {
        "url": "https://example.com/generated/audio.wav"
      }
    ]
  },
  "output_format": "wav",
  "audio_config": {
    "sample_rate": 44100
  },
  "created": 1779348818,
  "usage": {
    "duration_ms": 5000,
    "final_duration_ms": 5000
  }
}
```

### 参考音频生音频

#### Seed Audio 1.0 参考音频请求

```bash
curl https://openspeech.bytedance.com/api/v3/tts/create \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $SEED_AUDIO_1_0_API_KEY" \
  -d '{
    "model": "seed-audio-1.0",
    "text_prompt": "用 @音频1 的音色朗读：欢迎体验音频生成",
    "references": [
      {
        "audio_url": "https://example.com/reference.wav"
      }
    ],
    "audio_config": {
      "format": "wav",
      "sample_rate": 44100
    }
  }'
```

#### Seed Audio 1.0 参考音频响应

```http
status: 200
X-Tt-Logid: 2026070219553428A01BE5CBAB2D831E92

{
  "audio": "<BASE64_AUDIO>",
  "duration": 3.2,
  "original_duration": 3.2,
  "url": "https://example.com/generated/audio.wav"
}
```

#### Seed Audio 1.5 参考音频请求

```bash
curl https://ark.cn-beijing.volces.com/api/v3/contents/generations \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ARK_API_KEY" \
  -d '{
    "model": "doubao-seed-audio-1-5-261128",
    "content": [
      {
        "type": "audio_url",
        "audio_url": {
          "url": "https://example.com/reference.wav"
        },
        "role": "reference_audio"
      },
      {
        "type": "text",
        "text": "用 @音频1 的音色朗读：欢迎体验音频生成"
      }
    ],
    "output_format": "wav",
    "audio_config": {
      "sample_rate": 44100
    }
  }'
```

#### Seed Audio 1.5 参考音频响应

```json
{
  "id": "<REQUEST_ID>",
  "model": "<ACTUAL_MODEL_VERSION>",
  "content": {
    "audios": [
      {
        "url": "https://example.com/generated/audio.wav"
      }
    ]
  },
  "output_format": "wav",
  "audio_config": {
    "sample_rate": 44100
  },
  "created": 1779348818,
  "usage": {
    "duration_ms": 3200,
    "final_duration_ms": 3200
  }
}
```

## 关键变更点

### 接口地址与鉴权

| 项目 | Seed Audio 1.0 | Seed Audio 1.5 |
| --- | --- | --- |
| 请求地址 | `POST https://openspeech.bytedance.com/api/v3/tts/create` | `POST https://ark.cn-beijing.volces.com/api/v3/contents/generations` |
| 鉴权 | 新版使用 `X-Api-Key: <API_KEY>`。旧版使用 `X-Api-App-Id` 和 `X-Api-Access-Key` | `Authorization: Bearer $ARK_API_KEY` |

[火山方舟 API Key 管理](https://ark.volcengine.com/region:cn-beijing/apikey)

### 计费与用量

- Seed Audio 1.0 使用 `original_duration` 记录计费用量，单位为秒。Seed Audio 1.5 使用 `usage.duration_ms`，单位为毫秒。
- 两个版本分属不同服务。Seed Audio 1.0 的资源包余额、免费额度和限流配置不会自动迁移到 1.5。Seed Audio 1.5 的计费方式、价格和免费额度以正式计费文档及控制台为准。

### 字段映射

下表列出变更、新增或删除的字段。[Seed Audio 1.0 API 文档](https://docs.volcengine.com/docs/6561/2550782?lang=zh) · [火山方舟音频生成 API](https://ark.volcengine.com/region:cn-beijing/docs/generate-audio-api)

#### 请求字段

| Seed Audio 1.0 | Seed Audio 1.5 | 变更类型 | 说明 |
| --- | --- | --- | --- |
| `model` | `model` | 取值调整 | 1.0 使用 `seed-audio-1.0`。1.5 使用 `doubao-seed-audio-1-5-261128`。 |
| `references` | `content` | 结构调整 | 1.0 通过可选的 `references` 数组传入参考素材，并通过 `text_prompt` 中的 `@音频N` 按顺序引用音频。1.5 使用必填的 `content` 数组统一传入文本和参考素材，通过 `type` 区分内容类型。 |
| `text_prompt` | `content[].text` | 结构调整 | 1.0 使用顶层字段，长度上限为 3000 字符。1.5 使用 `content` 中的文本元素，长度上限为 10000 字符。视频翻配场景不传文本。 |
| — | `content[].type` | 新增 | 声明输入内容类型，支持 `text`、`image_url`、`video_url` 和 `audio_url`。 |
| — | `content[].role` | 新增 | 每个媒体素材须显式设置 `role`。参考生成按素材类型设置 `reference_audio`、`reference_image` 或 `reference_video`。音频分轨和视频翻配分别使用 `separate_audio` 和 `dubbing_video`。 |
| `references[].audio_url` | `content[].audio_url.url` | 结构调整 | 1.0 支持 WAV、MP3、PCM 和 OGG_OPUS，每段不超过 30 秒和 10 MB，最多 3 段。1.5 支持 WAV 和 MP3，每段 2～30 秒且不超过 15 MB，最多 6 段且总时长不超过 180 秒。 |
| `references[].audio_data` | `content[].audio_url.url` | 结构调整 | 1.0 使用独立的 `audio_data` 字段传入 Base64 音频。1.5 在 `content[].audio_url.url` 中传入。各自版本对音频的限制与 URL 输入相同。 |
| `references[].speaker` | `content[].audio_url.url` | 取值调整 | 1.0 直接传音色 ID，`speaker`、`audio_data` 和 `audio_url` 互斥。1.5 使用 `speaker://<SPEAKER_ID>` 指定预置音色。自有音色可通过 Files API 上传后使用 `file://<FILE_ID>`。音色 ID 与音频 URL 共用最多 6 段参考音频的额度。 |
| `references[].image_url` | `content[].image_url.url` | 结构调整 | 1.0 支持 JPEG、PNG 和 WebP。1.5 还支持 BMP、TIFF、GIF、HEIC 和 HEIF。两个版本均最多传 1 张不超过 10 MB 的图片。1.0 图片不能与音频混用。1.5 图片不能与音频或视频混用，Base64 输入受 128 MB 请求体限制。 |
| `references[].image_data` | `content[].image_url.url` | 结构调整 | 1.0 使用独立的 `image_data` 字段传入 Base64 图片。1.5 在 `content[].image_url.url` 中传入。各自版本对图片的限制与 URL 输入相同。 |
| — | `content[].video_url.url` | 新增 | 支持通过 HTTP / HTTPS URL 或 TOS URI 传入 1 段 MP4 或 MOV 视频，时长为 4～360 秒。通过 `content[].role` 区分视频参考与视频翻配。 |
| `audio_config.format` | `output_format` | 结构调整 | 输出格式从 `audio_config` 移至顶层。 |
| `audio_config` | `audio_config` | 必填性调整 | 1.0 通过 `audio_config` 配置输出参数。1.5 可省略 `audio_config` 及其子字段，省略时使用默认值。 |
| `audio_config.sample_rate` | `audio_config.sample_rate` | 取值调整 | 字段名和类型不变。WAV 和 PCM 的默认值由 `40000` 改为 `44100`，1.5 不再支持 `40000`。 |
| `audio_config.speech_rate` | `audio_config.speech_rate` | 适用场景调整 | 字段名、类型和取值范围一致。1.5 仅在文生音频和多模态参考生音频中支持此字段。 |
| `audio_config.loudness_rate` | `audio_config.loudness_rate` | 适用场景调整 | 字段名、类型和取值范围一致。1.5 仅在文生音频和多模态参考生音频中支持此字段。 |
| `audio_config.pitch_rate` | `audio_config.pitch_rate` | 适用场景调整 | 字段名、类型和取值范围一致。1.5 仅在文生音频和多模态参考生音频中支持此字段。 |
| `audio_config.enable_subtitle` | `include` | 类型调整 | 1.0 使用布尔值控制字幕返回。1.5 使用字符串数组指定返回 SRT 或 JSONL 字幕文件。 |
| — | `include` | 新增 | 文生音频、多模态参考生音频和视频翻配可返回 `subtitles.srt`、`subtitles.jsonl`。参考视频生音频和视频翻配可返回 `video_url`。视频翻配还可返回 `subtitles_source.srt`、`subtitles_source.jsonl`。 |
| — | `dubbing_config` | 新增 | `target_language` 指定目标语言，`glossaries` 配置翻译术语或热词，`custom_subtitle` 传入 UTF-8 SRT 目标语言字幕，`dialogue_enhancement` 配置人声增强档位。`custom_subtitle` 与 `glossaries` 互斥。 |
| `watermark.aigc_watermark` | `watermark` | 类型调整 | 1.0 通过子字段控制显式水印。1.5 使用顶层 `watermark`。 |
| `watermark.aigc_metadata` | — | 移除 | 1.5 的隐式水印由平台统一处理，客户端无法自定义其元数据。 |

#### 响应字段

| Seed Audio 1.0 | Seed Audio 1.5 | 变更类型 | 说明 |
| --- | --- | --- | --- |
| `code`、`message` | `error` | 结构调整 | 1.0 在顶层返回 `code` 和 `message`。1.5 结合 HTTP 状态码与 `error` 对象表示请求结果，成功时省略 `error`。 |
| `audio` | — | 移除 | 1.5 通过 URL 提供生成音频，响应中不再包含 Base64 音频。 |
| `url` | `content.audios[].url` | 结构调整 | 1.0 返回单个顶层音频 URL，有效期 2 小时。1.5 返回音频对象数组，分轨最多返回 6 条音轨。URL 有效期 24 小时，最多下载 100 次。 |
| — | `content.audios[].type` | 新增 | 音频分轨的轨道类型包括 `speaker`（人声）、`sfx`（音效）、`bgm`（背景音乐）和 `composite`（复合轨）。 |
| — | `content.audios[].description` | 新增 | 描述音频分轨的轨道内容。复合轨通过此字段说明合并的音频类别。 |
| — | `content.video_url` | 新增 | 返回视频翻配或参考视频场景生成的视频地址。 |
| `subtitle` | `content.subtitles[]`、`content.subtitles_source[]` | 结构调整 | 1.0 返回含 `text`、`sentences[]`、`sentences[].words[]` 及毫秒级时间戳的内嵌对象。1.5 返回 SRT 或 JSONL 字幕文件数组，生成语言字幕见 `content.subtitles[]`，翻配原文字幕见 `content.subtitles_source[]`。 |
| `duration` | `usage.final_duration_ms` | 类型调整 | 处理后音频时长由秒级浮点数改为毫秒级整数。 |
| `original_duration` | `usage.duration_ms` | 类型调整 | 可用于计费的原始音频时长由秒级浮点数改为毫秒级整数。 |
| — | `id`、`model`、`created` | 新增 | 返回请求 ID、实际模型版本和 Unix 秒级创建时间。 |
| — | `output_format`、`audio_config`、`dubbing_config` | 新增 | 返回实际生效的输出格式、音频配置和视频翻配配置。 |

## 迁移检查清单

1. 在火山方舟开通 Seed Audio 1.5，并确认可用的 `doubao-seed-audio-1-5-261128` Model ID 或 Endpoint ID。[开通管理](https://ark.volcengine.com/region:cn-beijing/openManagement?LLM=%7B%7D&OpenTokenDrawer=false)
2. 准备当前账号可用的 API Key。[API Key 管理](https://ark.volcengine.com/region:cn-beijing/apiKey)
3. 确认目标账号的调用配额、并发、超时和重试策略可以支撑迁移后的业务流量。
4. 完成业务能力映射，更新请求构造、响应解析、结果转存、用量统计、日志监控和异常处理，并为每个媒体素材设置正确的 `content[].role`。[字段映射](#字段映射)
5. 使用真实业务样本完成迁移回归验证，检查主流程、关键输入组合、附加产物、结果下载和异常处理。
6. 确认迁移后的日志、监控、告警和请求追踪均可用。
7. 准备切换和回滚方案，验证异常时能恢复 Seed Audio 1.0 调用链路。
8. 在 Seed Audio 1.5 稳定运行前，保留 Seed Audio 1.0 的调用配置和必要资源。

## 常见问题

### Seed Audio 1.0 何时停止服务？

停止服务时间以官方公告为准。请根据业务需求在停止服务前完成模型迁移。

### Seed Audio 1.0 的资源包余额与配额是否可以迁移到 1.5？

两个版本分属不同付费体系。Seed Audio 1.0 的资源包余额、免费额度和限流配置不会自动迁移到 1.5。
