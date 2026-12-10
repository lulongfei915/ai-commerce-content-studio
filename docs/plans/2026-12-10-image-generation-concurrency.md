# Image Generation Concurrency Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Isolate media queues and raise same-tenant image generation capacity to eight concurrent tasks while preserving video capacity rules.

**Architecture:** Add explicit image and video slot settings, route image, video, and audio deliveries to dedicated Celery queues, and run separate Worker processes with independent concurrency settings. Keep the existing database lease, Redis delivery lock, round-robin scheduler, and recovery behavior.

**Tech Stack:** Python, FastAPI, SQLAlchemy, Celery, Redis, Pydantic Settings, Docker Compose, pytest.

---

### Task 1: Add failing tests for independent capacity settings

**Files:**
- Modify: `apps/server/tests/module06/test_generation_latency.py`
- Modify: `apps/server/tests/module06/test_m4_scheduler_mysql.py`

**Step 1: Write the failing tests**

Add coverage that `Settings` exposes `video_provider_slots` and `video_tenant_slots`, `VideoCapacity` reads those fields, and image processing still reads the image fields. Add a scheduler assertion that an image delivery carries the image queue and a video delivery carries the video queue.

**Step 2: Run tests to verify they fail**

Run `uv run --project apps/server pytest apps/server/tests/module06/test_generation_latency.py apps/server/tests/module06/test_m4_scheduler_mysql.py -q`.

Expected failure is missing settings fields or missing queue arguments.

### Task 2: Implement capacity separation and queue routing

**Files:**
- Modify: `apps/server/app/shared/config.py`
- Modify: `apps/server/app/modules/execution/video_capacity.py`
- Modify: `apps/server/app/entrypoints/worker.py`
- Modify: `apps/server/app/entrypoints/scheduler.py`

**Step 1: Add independent settings**

Add `video_provider_slots` and `video_tenant_slots` with defaults matching the current video deployment behavior. Change `VideoCapacity` to use these fields. Set the image tenant default to 8.

**Step 2: Add Celery queue constants and routing**

Declare image, video, and audio queue names in the Worker entrypoint. Configure Celery task routes and default queue compatibility. Pass an explicit `queue` to `send_task` based on the output media type, while preserving task names, priorities, expiry, and delivery locking.

**Step 3: Run focused tests**

Run `uv run --project apps/server pytest apps/server/tests/module06/test_generation_latency.py apps/server/tests/module06/test_m4_scheduler_mysql.py -q`.

Expected result is PASS for capacity and queue routing tests.

### Task 3: Add regression coverage for eight image slots

**Files:**
- Modify: `apps/server/tests/module06/test_generation_latency.py`

**Step 1: Write the failing concurrency test**

Submit at least twelve image outputs for one tenant, dispatch them, and assert that eight can enter `generating` while the remainder stay queued. Assert a ninth delivery is not submitted until one of the first eight completes.

**Step 2: Run the test to verify it fails**

Run `uv run --project apps/server pytest apps/server/tests/module06/test_generation_latency.py -k eight_image -q`.

Expected failure is the current four-output tenant limit.

**Step 3: Implement the minimal capacity change**

Use the new image tenant default and retain the existing provider-slot transaction guard.

**Step 4: Run the test to verify it passes**

Run `uv run --project apps/server pytest apps/server/tests/module06/test_generation_latency.py -k eight_image -q`.

Expected result is PASS.

### Task 4: Split local and container Worker processes

**Files:**
- Modify: `scripts/start.sh`
- Modify: `.env.example`
- Modify: `deploy/.env.single.example`
- Modify: `deploy/compose.single.yml`
- Modify: `deploy/compose.release.yml`
- Modify: `docs/开发指南.md`
- Modify: `docs/部署/阿里云单机部署.md`

**Step 1: Update configuration examples**

Document image Worker concurrency at 8, video and audio Worker concurrency at 2, image slots at 8, and independent video slot variables.

**Step 2: Update startup commands**

Start separate Celery processes consuming `studio-image`, `studio-video`, and `studio-audio`. Keep each process under the existing cleanup and exit monitoring logic. Use configurable `STUDIO_WORKER_CONCURRENCY`, `STUDIO_VIDEO_WORKER_CONCURRENCY`, and `STUDIO_AUDIO_WORKER_CONCURRENCY` values.

**Step 3: Validate Compose and shell syntax**

Run `bash -n scripts/start.sh`, `docker compose -f deploy/compose.single.yml config`, and `docker compose -f deploy/compose.release.yml config` with the repository example environment files.

Expected result is no syntax or interpolation errors.

### Task 5: Run regression suites and review the diff

**Files:**
- No new files.

**Step 1: Run backend focused suite**

Run `uv run --project apps/server pytest apps/server/tests/module06/test_generation_latency.py apps/server/tests/module06/test_m4_scheduler_mysql.py apps/server/tests/module06/test_m2_mysql.py -q`.

**Step 2: Run static checks**

Run `uv run --project apps/server ruff check apps/server/app/entrypoints apps/server/app/modules/execution apps/server/app/shared` and `git diff --check`.

**Step 3: Review changes**

Confirm unrelated user changes remain untouched, queue names are consistent across scheduler and deployment, and existing video capacity tests still use video settings.

**Step 4: Commit the implementation**

Run `git add` only for the concurrency implementation files and commit with `feat: isolate media workers and raise image concurrency`.
