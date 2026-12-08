# 案例灵感素材

这六张图片使用 Seedream 5.5 由纯文本生成，未使用第三方参考原图。它们用于「案例灵感」，使用范围登记为「公司内部 AI 创作参考」。

可由运营主管在「案例灵感 → 新增案例」逐张上传，也可在仓库根目录使用当前环境的数据库和对象存储配置批量导入。把命令中的 `studio` 替换为目标公司的标识。该公司须有启用的运营主管，重复执行会跳过同名、同来源的样例。

```bash
PYTHONPATH=apps/server uv run --project apps/server python scripts/import-starter-cases.py --tenant studio
```

「案例灵感」和「精选案例」读取同一批案例。精选案例按当前用途筛选，同品类优先。

| 图片 | 案例名称 | 品类 | 案例来源 | 授权用途 |
| --- | --- | --- | --- | --- |
| [floating-sneaker.jpg](floating-sneaker.jpg) | 留白之间，自在生长 | 鞋服 | 悬浮构图 · 自然侧光 · Seedream 文生图 | 主图、详情素材、带货视频 |
| [everyday-jacket.jpg](everyday-jacket.jpg) | 把日常，穿成风格 | 鞋服 | 人物中景 · 克制色调 · Seedream 文生图 | 主图、详情素材、带货视频 |
| [botanical-light.jpg](botanical-light.jpg) | 一束光里的自然感 | 美妆个护 | 植物投影 · 暖色侧光 · Seedream 文生图 | 主图、详情素材、带货视频 |
| [soft-color-blocks.jpg](soft-color-blocks.jpg) | 色彩，恰到好处 | 美妆个护 | 色块构成 · 柔和配色 · Seedream 文生图 | 主图、详情素材、带货视频 |
| [whole-to-detail.jpg](whole-to-detail.jpg) | 从全貌，到每处细节 | 鞋服 | 全貌定场 · 细节过渡 · 图片分镜 · Seedream 文生图 | 带货视频 |
| [warm-vintage.jpg](warm-vintage.jpg) | 复古暖调 · 商品质感 | 鞋服 | 斜向构图 · 织物暖调 · Seedream 文生图 | 主图、详情素材、带货视频 |
