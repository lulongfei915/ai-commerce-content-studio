# 视频直接生成与公司素材引用 Implementation Plan

**Goal:** 让快捷、画布和批量直接生成视频，同时保留交付校验和历史版本，并简化画布内的参考图选择。

**Architecture:** 复用交付位置和执行快照绑定目标，按实际文件规格和批准结果匹配交付。素材弹窗复用公司素材查询和草稿引用接口。

**Tech Stack:** FastAPI、SQLAlchemy、React、Vitest、Playwright。

## 1. 视频生成与交付

- 在 `apps/server/tests/module06/test_m3_video.py` 覆盖无分镜提交、跨 SKU 拒绝、规格校验、审核返工、采用和导出。新测试初始应因分镜门槛失败。
- 在 `apps/server/app/modules/execution/service.py`、`apps/server/app/modules/delivery/service.py` 和 `apps/server/app/modules/delivery/plan.py` 接通直接生成。目标明确的视频沿用位置预留和唯一候选自动采用，自由生成的视频进入手选候选。历史执行快照继续用于原版本追溯和导出。
- 在快捷、画布和批量编辑器移除分镜控件，从 `DeliveryChecklist.tsx` 复用已有的目标跳转，在快捷编辑器带入该位置的视频规格。
- 运行 `apps/server/.venv/bin/pytest tests/module06/test_m3_video.py`（在 `apps/server` 下）及 `pnpm --dir apps/web test`。

## 2. 公司素材引用

- 为 `CompanyAssetPicker.tsx` 验证按来源任务搜索、过滤不可用素材、区分已添加、提交固定版本及网络错误重试。
- 在 `CanvasComposer.tsx` 保留公司素材菜单，在 `CanvasReferenceMode.tsx` 移除重复入口。素材弹窗使用现有 `Modal`，以缩略图网格显示业务名称、来源任务和版本。
- 运行浏览器验收，检查宽窄屏网格、键盘焦点、空态和添加后的画布引用。

## 3. 文档与回归

- 更新产品需求、开发设计和验收记录，说明直接生成、交付候选和历史快照处理。
- 运行前端生产构建、相关后端回归和 `git diff --check`，记录浏览器场景及验证环境。
