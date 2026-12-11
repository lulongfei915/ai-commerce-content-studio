# 火山方舟 Responses API 文本生成调用示例

使用 `deepseek-v4-1-flash-261017` 询问当天的热点新闻。请求启用联网搜索，并将生成结果以流式事件返回。

## cURL 请求

运行前，在当前终端设置 `ARK_API_KEY` 环境变量。

```bash
curl --location --no-buffer 'https://ark.cn-beijing.volces.com/api/v3/responses' \
  --header "Authorization: Bearer $ARK_API_KEY" \
  --header 'Content-Type: application/json' \
  --data '{
    "model": "deepseek-v4-1-flash-261017",
    "stream": true,
    "tools": [
      {
        "type": "web_search",
        "max_keyword": 3
      }
    ],
    "input": [
      {
        "role": "user",
        "content": [
          {
            "type": "input_text",
            "text": "今天有什么热点新闻"
          }
        ]
      }
    ]
  }'
```

## 参数说明

| 参数 | 说明 |
| --- | --- |
| `model` | 使用的模型 ID。 |
| `stream` | 设为 `true` 后，接口以流式事件返回结果。`--no-buffer` 让 cURL 及时把收到的事件输出到终端。 |
| `tools[].type` | 设为 `web_search`，为模型提供联网搜索工具。 |
| `tools[].max_keyword` | 限制并行搜索关键词的最大数量，示例中设为 `3`。 |
| `input[].content[].text` | 用户输入。替换这里的文字即可修改问题。 |

## 相关文档

- [创建 Response 接口参考](火山方舟-Responses%20API-创建%20Response.md)
- [火山方舟文本生成使用指南](火山方舟-文本生成使用指南.md)
