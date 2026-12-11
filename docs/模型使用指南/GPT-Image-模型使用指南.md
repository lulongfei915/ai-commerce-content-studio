# GPT Image 模型使用指南

适用于 Studio 通过 ITAIAPI 调用 `gpt-image-2`、`gpt-image-2.6-sunburst` 和 `gpt-image-2.5-sunburst`。参数依据和网关实测更新于 2026-12-11。

## 官方 API 资料

- 文生图使用 `POST /v1/images/generations`，请求体为 JSON。图生图使用 `POST /v1/images/edits`，上传本地参考图时使用 multipart。两种接口都可显式传入 `model`、`size`、`quality` 和 `output_format`。GPT Image 返回 `data[0].b64_json`，Studio 请求每次一张 PNG。[图像生成开发指南][guide] · [生成接口][generate] · [编辑接口][edit]
- OpenAI 的发布说明和官方 SDK 均确认了三个模型 ID。OpenAI 将 Sunburst 用于细节精度和编辑一致性要求高的场景，2.6 的说明具体提到 `medium` 及以上质量。[Images 2.0][release-20] · [Images 2.5][release-25] · [Images 2.6][release-26] · [官方 SDK 型号][sdk-model]

| 参数 | OpenAI API 口径 |
| --- | --- |
| 比例 | Images API 通过 `size` 的宽高确定比例。例如 `1024x1024` 是 1:1，`1536x1024` 是 3:2，`1024x1536` 是 2:3。官方 SDK 明确列出 GPT Image 2 和 2.5 Sunburst 的自定义比例范围为 1:3 至 3:1。 |
| 清晰度 | `size` 传实际宽高像素。官方 SDK 对 GPT Image 2 和 2.5 Sunburst 写明，宽高均须是 16 的倍数，最高规格为 `3840x2160`，高于 `2560x1440` 属于实验范围，仍受模型像素总量和边长限制。2.6 Sunburst 在型号列表中有列名，它的自定义尺寸上限在该 SDK 的 `size` 注释中未单独列出。 |
| 质量 | `quality` 控制渲染质量。官方 SDK 将 `low`、`medium`、`high` 和 `auto` 列为 GPT Image 的通用选项，默认 `auto`。其中明确列出 2.5 Sunburst 额外支持 `xhigh` 和 `max`。2.6 Sunburst 各高档的逐档说明尚未从 OpenAI 资料核实。 |

[官方 SDK 生成参数][sdk-generate] · [官方 SDK 编辑参数][sdk-edit]

`POST /v1/images/generations` 的请求体示例，要求生成一张 3:4、1K 的 PNG。

```json
{
  "model": "gpt-image-2.6-sunburst",
  "prompt": "一只无标识的米白陶瓷杯，浅灰背景，柔和棚拍光线。",
  "size": "864x1152",
  "quality": "low",
  "output_format": "png",
  "n": 1
}
```

使用 `POST /v1/images/edits` 时，Studio 将相同字段作为表单字段发送，参考图以文件部分上传。单图字段为 `image`，多图重复使用 `image[]`。[Studio 适配器][studio-adapter] · [编辑接口][edit]

## Studio 可选参数

本地在仓库根目录的 `.env` 配置 `ITAIAPI_API_KEY` 和以下名单。重启 API 与图片 Worker 后，在快捷生成、画布或批量制作的公共设置中选择 GPT Image 模型。部署环境如果已有显式名单，需要同步更新相应环境文件。

```env
ITAIAPI_IMAGE_MODELS=gpt-image-2,gpt-image-2.6-sunburst,gpt-image-2.5-sunburst
```

三个模型都提供低 `low`、中 `medium`、高 `high`，默认低。Studio 将所选比例和清晰度换算为 `size`，结果实际像素与请求一致才进入审核。已保存的 1.5K 或以前使用的质量档位仍可提交。批量公共设置应用到未提交且沿用默认值的项，也作为新增项的默认设置。[Studio 能力配置][studio-capabilities] · [图片生成验收][studio-acceptance]

| 比例 | 1K 请求尺寸 | 2K 请求尺寸 |
| --- | --- | --- |
| 1:1 | `1024x1024` | `2048x2048` |
| 3:4 | `864x1152` | `1536x2048` |
| 4:3 | `1152x864` | `2048x1536` |
| 9:16 | `720x1280` | `1440x2560` |
| 16:9 | `1280x720` | `2560x1440` |

## ITAIAPI 验证记录

`GET /v1/models` 列出两款 Sunburst。以下为文生图请求返回 HTTP 200 且 PNG 实际像素与请求一致的组合。

| 模型 | 比例 | 清晰度 | 请求质量 | 实际像素 |
| --- | --- | --- | --- | --- |
| 两款 Sunburst | 1:1 | 1K | `low`、`auto`、`max` | 1024×1024 |
| 两款 Sunburst | 1:1 | 1.5K | `medium` | 1536×1536 |
| 两款 Sunburst | 1:1 | 2K | `high` | 2048×2048 |
| 两款 Sunburst | 3:4 | 1.5K | `low` | 1152×1536 |
| 两款 Sunburst | 3:4 | 2K | `xhigh` | 1536×2048 |

首轮部分请求返回 502 或 503，网关报告上游生图服务临时停用。上表合并了可用时的补测结果，并记录各档位在对应尺寸下可出图。2026-11-24 已另行验收 `gpt-image-2` 的 `1024x1024 low` 文生图和 `1152x1536 medium` 参考图编辑。[历史验收][studio-acceptance]

本地请求状态、像素和耗时保存在 `.artifacts/gpt-image-sunburst-validation/`。

### 三款模型的比例、清晰度与参考图矩阵

2026-12-11 通过 Studio 适配器验证上表的十种规格。文生图每种规格覆盖低、中、高三档。参考图生图每种规格测试一档，十种规格合计覆盖低、中、高三档。

复测后 120 组全部返回有效 PNG，且实际像素与请求一致。三款各通过 30 组文生图和 10 组参考图生图。请求记录保留了额度不足、限流和无效响应，包含一例 `gpt-image-2.6-sunburst` 的 `9:16 / 2K / high` 文生图在 `n=1` 时收到两项数据，单独补测通过。

参考图生图逐张检查了 30 张输出。三款均完成背景替换，保留蓝色鞋身、深色鞋底和主轮廓。部分图片重新排布小字号标签或改变了鞋身色调。本轮使用一张合成 SKU，精确色号和真实商品标签保留情况需另用实际样本核验。

本地[矩阵报告](../../.artifacts/gpt-image-matrix-2026-12-11/测试报告.md)包含逐项结果、原始 PNG、请求记录和商品保真对照。

## 复测一组参数

在仓库根目录运行，脚本读取项目的 ITAIAPI 配置。每次请求一张图。先用纯文本复测，再提供一张本地 PNG 参考图复测编辑接口。

```bash
PYTHONPATH=apps/server uv run --project apps/server python - <<'PY'
from io import BytesIO

from PIL import Image

from app.adapters.gpt_image import GptImageClient
from app.shared.config import get_settings

model = "gpt-image-2.6-sunburst"
size = "1024x1024"
quality = "low"
prompt = "一只无标识的米白陶瓷杯，浅灰背景，柔和棚拍光线。"
references = []
# 复测编辑时，先导入 Path，再加载一张本地 PNG。
# from pathlib import Path
# references = [("image/png", Path("reference.png").read_bytes())]

result = GptImageClient(get_settings()).generate(model, prompt, size, quality, references)
with Image.open(BytesIO(result.body)) as image:
    image.load()
    actual_size = f"{image.width}x{image.height}"
    print(model, quality, size, actual_size, image.format, result.request_id)
    assert image.format == "PNG" and actual_size == size
PY
```

复测新档位时固定模型和提示词，每次只改 `size` 或 `quality`。记录返回状态、实际像素和请求 ID。核对档位是否影响画质时，固定 `size` 并比较多个输出。确认 ITAIAPI 能稳定返回目标规格后，再扩充 Studio 的比例或清晰度预设。

[guide]: https://developers.openai.com/api/docs/guides/image-generation
[generate]: https://developers.openai.com/api/reference/resources/images/methods/generate
[edit]: https://developers.openai.com/api/reference/resources/images/methods/edit
[release-20]: https://openai.com/index/introducing-chatgpt-images-2-0/
[release-25]: https://openai.com/index/introducing-chatgpt-images-2-5/
[release-26]: https://openai.com/index/introducing-images-2-6/
[sdk-model]: https://github.com/openai/openai-python/blob/cdf455a50c579c4a5ee279d627a138828e1db2b3/src/openai/types/image_model.py
[sdk-generate]: https://github.com/openai/openai-python/blob/cdf455a50c579c4a5ee279d627a138828e1db2b3/src/openai/types/image_generate_params.py
[sdk-edit]: https://github.com/openai/openai-python/blob/cdf455a50c579c4a5ee279d627a138828e1db2b3/src/openai/types/image_edit_params.py
[studio-adapter]: ../../apps/server/app/adapters/gpt_image.py
[studio-capabilities]: ../../apps/server/app/modules/creation/capabilities.py
[studio-acceptance]: ../验收/06-09-图片生产闭环验证.md#2026-11-24-gpt-image-双供应商验收
