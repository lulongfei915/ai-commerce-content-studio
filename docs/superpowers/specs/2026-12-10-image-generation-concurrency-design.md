# 图片生成并发与队列隔离设计

## 目标

让同一租户最多同时执行 8 个图片生成任务，缩短从点击生成到首张结果和全部结果完成的时间。图片任务不应被视频查单、视频归档或音频任务长期占用执行槽。

## 当前链路与问题

生成请求先在 MySQL 写入执行记录与输出项，再通过 Redis 唤醒调度器。调度器使用交付锁投递 Celery，Worker 领取后由数据库租约保护实际步骤。图片提交、结果下载和归档在同一 Worker 池内执行。

当前限制有三层。

1. `scripts/start.sh` 默认 `STUDIO_WORKER_CONCURRENCY=2`，本地只有两个执行槽。
2. 图片执行在 `runner.process` 中受 `image_provider_slots=8` 与 `image_tenant_slots=4` 限制，同一租户最多只有四个图片任务进入生成阶段。
3. 图片、视频、音频共用 Celery Worker。视频查单等待和结果归档会与图片竞争执行槽。

`image_provider_slots` 与 `image_tenant_slots` 还被视频容量模块复用。直接把图片租户上限改成 8 会改变已有视频调度规则，因此需要拆分配置和容量模型。

## 方案

### 配置与容量边界

新增独立的视频容量配置，保留现有图片配置的语义。

- `image_provider_slots` 默认 8
- `image_tenant_slots` 默认 8
- `video_provider_slots` 默认 8，已有环境可回退到旧的 `image_provider_slots`
- `video_tenant_slots` 默认 4，已有环境可回退到显式设置的旧 `image_tenant_slots`
- Worker 默认并发改为 8，仍可通过 `STUDIO_WORKER_CONCURRENCY` 覆盖

图片 `runner.process` 只读取图片配置。视频 `VideoCapacity` 只读取视频配置。视频批量预留交互名额的规则保持不变。

### Celery 队列

调度器根据媒体类型选择队列。

- 图片任务投递到 `studio-image`
- 视频任务投递到 `studio-video`
- 音频任务投递到 `studio-audio`

Worker 任务名称保持 `studio.process_image` 和 `studio.process_audio`，只改变投递队列和部署时的消费关系。默认启动脚本与 Compose 启动三个 Worker 进程。

- 图片 Worker 默认 8 槽
- 视频 Worker 默认 2 槽
- 音频 Worker 默认 2 槽

为兼容现有部署，保留 `STUDIO_WORKER_CONCURRENCY` 作为图片 Worker 并发覆盖，并增加 `STUDIO_VIDEO_WORKER_CONCURRENCY` 与 `STUDIO_AUDIO_WORKER_CONCURRENCY`。未配置新变量时使用上述默认值。

Celery 应用配置声明默认队列和路由。调度器显式传入队列，避免旧消息进入错误队列。部署升级期间，图片 Worker 继续监听默认队列一段时间，清空历史消息后再完全切换到媒体队列。

### 调度与耗时

调度器保留 Redis 交付锁、数据库租约、租户轮转和周期恢复。图片按全局和租户在途空位派发，等待 Worker 领取的输出也占用本轮预计名额。Worker 仍以数据库事务为准。模型返回并进入保存阶段、或生成进入终止状态时，Worker 唤醒调度器补位。

不在 Worker 内等待供应商的长轮询。视频仍按现有租约和冷却时间查单，图片生成与归档继续使用现有短事务边界。

生成耗时日志继续按输出记录，并确保包含以下阶段。

- `queue_wait`
- `provider_call`
- `provider_result_download`
- `image_validation`
- `object_upload`
- `archive`

## 数据流

```text
点击生成
  -> MySQL 原子保存执行记录、输出项和租约初始状态
  -> Redis 唤醒调度器
  -> 调度器按租户轮转领取图片输出
  -> studio-image
  -> 图片 Worker 8 槽并行执行
  -> 外部图片模型调用
  -> 下载、规格校验、对象存储归档
  -> 唤醒调度器补位
  -> 前端轮询获取状态
```

视频和音频沿用相同的状态恢复机制，但分别进入各自队列和 Worker 池。

## 一致性与失败处理

- 交付锁防止同一输出被重复投递，过期后由数据库扫描补发。
- 数据库租约防止重复 Worker 覆盖新领取者的状态。
- 外部调用结果未知时保留 `unknown` 与费用未核实状态，不自动重新发起付费调用。
- 队列不可用时，已接受的执行记录仍保留在 MySQL，Redis 恢复后由扫描补发。
- Worker 重启后，旧消息可由监听对应队列的 Worker 继续处理。
- 图片和视频容量分别计算，新增图片并发不会改变视频在途上限。

## 兼容与部署

需要同步修改本地启动脚本、单机 Compose、release Compose、环境变量示例和开发指南。旧的单 Worker 启动命令仍可通过显式 `STUDIO_WORKER_CONCURRENCY` 运行，但推荐使用媒体队列启动方式。

## 验收指标

在供应商允许 8 个并发、单租户提交至少 12 个图片输出的条件下验证。

- 同一租户同时处于 `generating` 的图片输出峰值达到 8。
- 第 9 个及之后的输出保持 `queued`，不重复调用供应商。
- 8 个输出能被图片 Worker 并行领取，视频任务不会降低图片 Worker 的并发槽位。
- 图片任务完成一个后，调度器能立即补位，不等待完整扫描周期。
- 记录并比较改造前后的首张可用时间、全部完成时间、队列等待时间和模型调用时间。
- 现有视频容量与批量预留测试继续通过。

## 实施范围

本次只改后台并发、容量配置、队列路由、启动部署和相关回归测试。前端状态文案与生成页面交互不改变。

## 本地测量

同一租户提交 12 个图片输出，使用真实 Redis/Celery、SQLite 测试库、0.6 秒模拟模型调用及内存对象存储。从发出批量提交请求计时，到首张和全部结果归档为止。

| 图片槽位 | 实测峰值 | 首张归档 | 全部归档 |
| --- | --- | --- | --- |
| 2 | 2 | 0.938 秒 | 6.914 秒 |
| 8 | 8 | 0.869 秒 | 1.789 秒 |

实际生成耗时还取决于供应商并发配额、推理时间、对象存储及浏览器状态轮询。
