/* global process, localStorage, document, URL, console, window, MutationObserver, CustomEvent, Buffer */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

const origin = process.env.STUDIO_CANVAS_URL ?? 'http://127.0.0.1:5178';
const emptyOnly = process.argv.includes('--empty-only');
const modelsOnly = process.argv.includes('--models-only');
const visibilityOnly = process.argv.includes('--visibility-only');
const imageOnly = process.argv.includes('--image-only');
const imagePresetsOnly = process.argv.includes('--image-presets-only');
const materialsOnly = process.argv.includes('--materials-only');
const companyMaterialsOnly = process.argv.includes('--company-materials');
const compactVideo = process.argv.includes('--compact-video');
const audioOnly = process.argv.includes('--canvas-audio');
const videoStatusOnly = process.argv.includes('--video-status');
const videoPreviewFixture = process.env.STUDIO_CANVAS_VIDEO_FIXTURE;
const videoDirectOnly = process.argv.includes('--video-direct') || compactVideo || videoStatusOnly;
const previewLayout = process.argv.includes('--preview-layout');
const previewOnly = previewLayout || process.argv.includes('--preview-only');
const artifacts = resolve(import.meta.dirname, '../../../output/playwright/canvas-image');
const fixturePhoto = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-white.jpg');
const portraitPhoto = resolve(import.meta.dirname, '../../../prototype/assets/jacket.jpg');

async function placeCaret(prompt, offset) {
  await prompt.focus();
  await prompt.evaluate((field, index) => {
    const line = field.firstElementChild;
    const selection = document.getSelection();
    if (index !== null) {
      selection.collapse(line.firstChild, index);
    } else {
      const end = line.lastChild?.nodeName === 'BR' ? line.childNodes.length - 1 : line.childNodes.length;
      selection.collapse(line, end);
    }
  }, offset ?? null);
}
const product = {
  id: 'p',
  sku: 'SHOE-01',
  name: '浅色帆布鞋',
  category: 'apparel',
  version: 1,
  facts: {},
  readiness: {},
  photos: [{ file_id: 'photo', version: 1 }],
};
const task = {
  id: 't',
  name: '浅色帆布鞋 · 春季主图',
  products: [product],
  version: 1,
  status: 'draft',
  positions: [{ id: 'position', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
const size = { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 };
const sizes = [
  size,
  { ratio: '1:1', resolution: '1.5K', width: 1536, height: 1536 },
  { ratio: '1:1', resolution: '2K', width: 2048, height: 2048 },
  { ratio: '9:16', resolution: '2K', width: 1440, height: 2560 },
  { ratio: '16:9', resolution: '2K', width: 2560, height: 1440 },
  { ratio: '3:4', resolution: '2K', width: 1728, height: 2304 },
  { ratio: '4:3', resolution: '2K', width: 2304, height: 1728 },
];
const parameters = {
  provider: 'ark',
  model: 'seedream-5.5',
  ratio: '1:1',
  resolution: '1K',
  count: 1,
};
const defaultVideo = {
  model: 'seedance-2.0',
  ratio: '16:9',
  resolution: '720p',
  duration: 5,
  count: 1,
};
const initialDraft = {
  id: 'd',
  task_id: 't',
  product_id: 'p',
  entry: 'canvas',
  purpose: 'main',
  slot: 'primary',
  version: 1,
  prompt: '',
  parameters,
  references: [],
};
const creation = {
  id: 'creation:d',
  kind: 'creation',
  source_id: 'd',
  media: 'image',
  label: '图片生成',
  product_id: 'p',
  status: 'draft',
};
const source = {
  id: 'upload:photo',
  kind: 'upload',
  source_id: 'photo',
  file_id: 'photo',
  file_version: 1,
  source_version: 1,
  media: 'image',
  label: '帆布鞋实拍',
  product_id: 'p',
  referenceable: true,
  previewable: true,
  status: 'ready',
};
const sidePhoto = { file_id: 'side-photo', version: 2 };
const inspiration = {
  id: 'case-one', name: '侧光构图案例', source: '工作室', category: product.category,
  media: 'image', file_id: 'case-file', file_version: 1, version: 1,
  usage_scope: '内部使用', usage_purposes: ['main'],
};
const positions = [
  { id: creation.id, x: 300, y: 220 },
  { id: source.id, x: 78, y: 220 },
];
const secondDraft = { ...initialDraft, id: 'd2', prompt: '保留商品颜色。' };
const secondCreation = { ...creation, id: 'creation:d2', source_id: secondDraft.id };
const initialCamera = { x: 300, y: 70, zoom: 0.45, version: 1 };
const writes = [];
const errors = [];
await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const viewports = compactVideo ? [[1280, 600, 87], [1280, 400, 101], [390, 700, 87]]
    : (visibilityOnly || previewOnly ? [1280, 390] : [1280, 390, 320])
      .map((width) => [width, width === 320 ? 568 : 800]);
  for (const [width, height, compactZoom] of viewports) {
    const touch = previewOnly && width === 390;
    let empty = !previewOnly && !companyMaterialsOnly && !videoDirectOnly && !imagePresetsOnly;
    let video = videoDirectOnly || companyMaterialsOnly;
    let quick = false;
    let videoReady = false;
    let canvasVideoOutput;
    let imageStatus = previewOnly ? 'pending_review' : undefined;
    let failReference = width === 1280 && !companyMaterialsOnly;
    let canvasRefresh;
    let photoReads = 0;
    let failDraftSave = width === 1280 && !videoDirectOnly;
    let failSidePhoto = materialsOnly && width === 1280;
    let audio;
    let audioRunCount = 0;
    let draft = { ...initialDraft, prompt: visibilityOnly ? '保留商品纹理。' : '',
      ...(video ? { purpose: 'video', video_parameters: defaultVideo } : {}) };
    const personal = [];
    const recent = [];
    const cards = [
      { id: 'lighting', version: 1, title: '棚拍柔光', prompt: '使用柔和侧光。', media: 'image' },
      { id: 'motion', version: 1, title: '稳定运镜', prompt: '镜头缓慢推进。', media: 'video' },
      ...['白底主图', '材质特写', '低机位', '自然窗光', '阴影控制', '构图留白',
        '正面平视', '边缘轮廓光', '包装细节', '桌面场景'].map((title, index) => ({
        id: `image-${index}`, version: 1, title, prompt: `以${title}呈现商品，保留实拍的颜色和结构。`, media: 'image',
      })),
    ];
    writes.length = 0;
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
    });
    let previewCanvasLayout = {
      positions: [positions[1], positions[0], { id: 'upload:legacy', x: 78, y: 400 }],
      version: 1,
    };
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e);
    });
    await page.addInitScript((restoreTask) => {
      const key = 'zaowu-studio-entry:studio:user';
      if (!localStorage.getItem(key)) localStorage.setItem(key, 'canvas');
      if (restoreTask) localStorage.setItem('zaowu-studio-task:studio:user', 't');
    }, previewOnly);
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace('/api/v1', '');
      const method = req.method();
      const ok = (json) => route.fulfill({ json });
      if (path === '/me')
        return ok({
          tenant: { id: 'studio', slug: 'studio', name: '造物' },
          user_id: 'user',
          email: 'test@example.test',
          csrf_token: 'test',
          role: 'admin',
          permissions: ['view', 'create', 'download'],
        });
      if (path === '/tasks') return ok({ items: [task], next_cursor: null });
      if (previewOnly && path === '/tasks/t/review-submission') return ok(null);
      if (previewOnly && path === '/delivery-positions/position/adoption') {
        return ok({ version_id: 'o', download: '/src/features/tasks/sneaker-white.jpg' });
      }
      if (path === '/tasks/t')
        return ok(materialsOnly ? {
          ...task, products: [{ ...product, photos: [...product.photos, sidePhoto] }],
        } : quick ? {
          ...task,
          positions: [{ ...task.positions[0], purpose: 'video' }],
        } : previewOnly ? {
          ...task, positions: [{ ...task.positions[0], status: 'adopted' }],
        } : task);
      if (path === '/tasks/t/creations') return ok(quick ? [draft] : []);
      if (audioOnly && path === '/tasks/t/canvas/audio' && method === 'POST') {
        assert.equal(req.postDataJSON().product_id, product.id);
        audio = { id: 'audio', product_id: product.id, version: 1, prompt: '', runs: [],
          parameters: { output_format: 'wav', sample_rate: 44100, speech_rate: 0,
            loudness_rate: 0, pitch_rate: 0, watermark: false } };
        return ok(audio);
      }
      if (audioOnly && path === '/tasks/t/canvas/audio/audio/runs' && method === 'POST') {
        const input = req.postDataJSON();
        assert.equal(input.expected_version, audio.version);
        assert.equal(input.parameters.model, audioRunCount === 0 ? 'seed-audio-1.0' : 'doubao-seed-audio-1-5-261128');
        assert.equal(input.parameters.sample_rate, audioRunCount === 0 ? 40000 : 44100);
        assert.ok(input.idempotency_key);
        const run = { id: `audio-run-${++audioRunCount}`, status: 'saved', playable: true,
          error: null, updated_at: new Date().toISOString(), submitted_by: 'user' };
        audio = { ...audio, prompt: input.prompt, parameters: input.parameters,
          version: audio.version + 1, runs: [run, ...audio.runs] };
        return ok(run);
      }
      if (audioOnly && path === '/tasks/t/canvas/audio/audio' && method === 'PUT') {
        const input = req.postDataJSON();
        assert.equal(input.expected_version, audio.version);
        audio = { ...audio, prompt: input.prompt, parameters: input.parameters, version: audio.version + 1 };
        return ok(audio);
      }
      if (audioOnly && path.endsWith('/content')) {
        const wav = Buffer.alloc(44 + 48000 * 2);
        wav.write('RIFF');
        wav.writeUInt32LE(wav.length - 8, 4);
        wav.write('WAVEfmt ', 8);
        wav.writeUInt32LE(16, 16);
        wav.writeUInt16LE(1, 20);
        wav.writeUInt16LE(1, 22);
        wav.writeUInt32LE(48000, 24);
        wav.writeUInt32LE(96000, 28);
        wav.writeUInt16LE(2, 32);
        wav.writeUInt16LE(16, 34);
        wav.write('data', 36);
        wav.writeUInt32LE(wav.length - 44, 40);
        return route.fulfill({ body: wav, contentType: 'audio/wav' });
      }
      if (path === '/assets' && companyMaterialsOnly) {
        assert.equal(url.searchParams.get('product_id'), product.id);
        assert.equal(url.searchParams.get('status'), 'approved');
        return ok(Array.from({ length: 8 }, (_, index) => ({
          sku: product.sku, product_id: product.id, task_id: 'prior-task',
          task_name: index ? '春季素材制作' : '上次上新任务',
          creation_id: 'prior-draft', execution_id: 'prior-job',
          asset_id: `asset-${index}`, version_id: `version-${index}`, version: 2,
          file_id: `company-image-${index}`, file_version: 3,
          purpose: index ? 'detail' : 'main', media: 'image',
          status: 'approved', previewable: true, referenceable: true,
          label: '2b09cd70-a7ca-450c-a9a6-8527460fad9f.png',
        })));
      }
      if (path === '/executions/job') {
        if (canvasVideoOutput)
          return ok({ id: 'job', media: 'video', submitted_by: 'user', outputs: [canvasVideoOutput] });
        const status = videoReady ? 'pending_review' : quick ? 'generating' : video ? 'queued' : imageStatus;
        return ok({ id: 'job', media: video ? 'video' : 'image', outputs: [{ id: 'o', status }] });
      }
      if (method === 'GET' && path === '/creations/d/executions')
        return ok(!video && imageStatus
          ? [{ id: 'job', media: 'image', outputs: [{ id: 'o', status: imageStatus }] }] : []);
      if (path === '/tasks/t/results') {
        if (materialsOnly && new URL(req.url()).searchParams.has('history_creation')) {
          assert.equal(new URL(req.url()).searchParams.get('history_creation'), 'd');
          return ok([{
            version_id: 'history-image', version: 1, file_id: 'history-file', file_version: 1,
            label: '历史参考图', media: 'image', previewable: true,
          }]);
        }
        return ok(videoReady ? [{
          asset_id: 'asset', version_id: 'o', version: 1, file_version: 1,
          label: '验证视频.mp4', media: 'video', status: 'pending_review', previewable: true,
        }] : []);
      }
      if (materialsOnly && path === '/tasks/t/results/history-image/preview')
        return route.fulfill({ path: fixturePhoto, contentType: 'image/jpeg' });
      if (path === '/cases') {
        if (!materialsOnly) return ok({ items: [], next_cursor: null });
        const search = new URL(req.url()).searchParams;
        assert.equal(search.get('category'), product.category);
        assert.equal(search.get('media'), video ? null : 'image');
        if (search.get('q')) return ok({ items: [], next_cursor: null });
        return ok({ items: [inspiration, {
          ...inspiration, id: 'restricted', name: '待授权案例', usage_scope: null,
        }, ...Array.from({ length: 12 }, (_, index) => ({
          ...inspiration, id: `extra-case-${index}`, name: `案例 ${index + 1}`, usage_scope: null,
        }))], next_cursor: null });
      }
      if (method === 'GET' && path === '/prompt-cards') return ok(cards);
      if (method === 'GET' && path === '/prompt-presets') return ok(personal);
      if (method === 'GET' && path === '/prompt-presets/recent') return ok(recent);
      if (method === 'POST' && path === '/prompt-presets') {
        const preset = { ...req.postDataJSON(), id: 'mine', version: 1, source: 'personal', media: null };
        personal.push(preset);
        return route.fulfill({ status: 201, json: preset });
      }
      if (method === 'PATCH' && path === '/prompt-presets/mine') {
        const { title, prompt } = req.postDataJSON();
        const preset = { ...personal[0], title, prompt, version: 2 };
        personal[0] = preset;
        return ok(preset);
      }
      if (method === 'DELETE' && path === '/prompt-presets/mine') {
        personal.length = 0;
        return route.fulfill({ status: 204 });
      }
      if (method === 'POST' && path === '/prompt-presets/recent') {
        const { source, id } = req.postDataJSON();
        const items = source === 'official' ? cards : personal;
        recent.unshift({ ...items.find((item) => item.id === id), source });
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith('/canvas/preview/result%3Asquare')) return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="384"><rect width="384" height="384" fill="#888"/></svg>',
      });
      if (previewOnly && path.endsWith('/canvas/preview/result%3Aportrait') && url.searchParams.has('detailed'))
        return route.fulfill({ status: 503 });
      if (path.endsWith('/canvas/preview/upload%3Aphoto') && url.searchParams.has('original')) photoReads++;
      if (videoStatusOnly && videoPreviewFixture && path.endsWith('/canvas/preview/result%3Ao'))
        return route.fulfill({ path: videoPreviewFixture, contentType: 'video/mp4' });
      if (path.includes('/preview'))
        return route.fulfill({
          path: path.endsWith('/canvas/preview/result%3Aportrait') ? portraitPhoto : fixturePhoto,
          contentType: 'image/jpeg',
          headers: { 'Cache-Control': 'private, no-store' },
        });
      if (path === '/tasks/t/canvas' && canvasRefresh) await canvasRefresh;
      if (audioOnly && path === '/tasks/t/canvas') return ok({
        nodes: audio ? [{ id: 'creation:audio', kind: 'creation', source_id: audio.id,
          label: '音频生成', media: 'audio', product_id: product.id, status: 'draft' }] : [],
        audio_nodes: audio ? [audio] : [],
        creations: [], edges: [], viewport: initialCamera,
        layout: { positions: audio ? [{ id: 'creation:audio', x: 0, y: 0 }] : [], version: 1 },
      });
      if (audioOnly && path === '/tasks/t/canvas/layout') return ok({ ...req.postDataJSON(), version: 2 });
      if (previewLayout && path === '/tasks/t/canvas/layout' && method === 'PUT') {
        previewCanvasLayout = { positions: req.postDataJSON().positions, version: previewCanvasLayout.version + 1 };
        return ok(previewCanvasLayout);
      }
      if (path === '/tasks/t/canvas')
        return ok({
          nodes: empty ? [] : [
            video ? { ...creation, label: '视频生成', media: 'video',
              status: canvasVideoOutput ? 'generating' : creation.status } : {
              ...creation, status: imageStatus === 'queued' || imageStatus === 'generating' ? imageStatus : 'draft',
            },
            previewOnly ? { ...source, width: 1100, height: 880 } : source,
            ...(companyMaterialsOnly ? draft.references.map((ref) => ({
              id: `result:${ref.source_id}`, kind: 'result', source_id: ref.source_id,
              label: ref.label, media: ref.media, product_id: product.id,
              status: 'approved', previewable: true, referenceable: true,
              file_id: ref.file_id, file_version: ref.file_version, source_version: ref.source_version,
            })) : []),
            ...(visibilityOnly ? [secondCreation] : []),
            ...(canvasVideoOutput ? [{
              id: 'result:o', kind: 'result', source_id: 'o', source_creation_id: draft.id,
              execution_id: 'job', media: 'video', label: '视频结果', product_id: product.id,
              status: canvasVideoOutput.status, previewable: videoReady, referenceable: videoReady,
              ...(videoReady ? { file_id: 'video-file', file_version: 1, source_version: 1 } : {}),
            }] : []),
            ...(!video && imageStatus ? [{
              id: 'result:o', kind: 'result', source_id: 'o', source_creation_id: draft.id,
              execution_id: 'job', media: 'image', label: '图片结果', product_id: product.id,
              status: previewOnly ? 'approved' : imageStatus, previewable: imageStatus === 'pending_review',
              file_id: imageStatus === 'pending_review' ? 'generated-image' : null,
              file_version: imageStatus === 'pending_review' ? 1 : null,
              ...(previewOnly ? { width: 1100, height: 880 } : {}),
            }] : []),
            ...(previewOnly ? [{
              id: 'result:portrait', kind: 'result', source_id: 'portrait', source_creation_id: draft.id,
              execution_id: 'job', media: 'image', label: '竖版作品', product_id: product.id,
              status: 'pending_review', previewable: true, file_id: 'portrait',
              file_version: 1, width: 1100, height: 1650,
            }] : []),
            ...(previewLayout ? [
              ...previewCanvasLayout.positions.some(({ id }) => id === 'upload:legacy')
                ? [{ ...source, id: 'upload:legacy', source_id: 'legacy', file_id: 'legacy' }] : [],
              {
                id: 'result:square', kind: 'result', source_id: 'square', source_creation_id: draft.id,
                execution_id: 'job', media: 'image', label: '方形作品', product_id: product.id,
                status: 'pending_review', previewable: true, file_id: 'square',
                file_version: 1, width: 2048, height: 2048,
              },
            ] : []),
          ],
          creations: empty ? [] : visibilityOnly ? [draft, secondDraft] : [draft],
          layout: previewLayout ? previewCanvasLayout : { positions: empty ? [] : visibilityOnly
            ? [...positions, { id: secondCreation.id, x: 560, y: 220 }]
            : positions, version: 1 },
          viewport: previewOnly
            ? { ...initialCamera, x: touch ? 8 : 300, zoom: touch ? 0.75 : 1 }
            : width === 1280 ? initialCamera : { ...initialCamera, x: 15 },
          edges: previewOnly ? [{
            id: 'reference-preview', source: source.id, target: creation.id, usage: 'product',
          }] : visibilityOnly && !empty ? [creation, secondCreation].map(({ id }) => ({
            id: `reference-${id}`, source: source.id, target: id, usage: 'product',
          })) : draft.references.map((ref) => ({
            id: ref.id,
            source: companyMaterialsOnly ? `result:${ref.source_id}` : source.id,
            target: creation.id,
            usage: ref.usage,
          })),
        });
      if (path === '/creation-capabilities')
        return ok({
          max_outputs: 6,
          ...(videoDirectOnly && { video_models: ['seedance-2.0', 'seedance-2.5'],
            video_resolutions: { 'seedance-2.0': ['480p', '720p', '1080p', '4k'],
              'seedance-2.5': ['480p', '720p', '1080p', '4k'] } }),
          sizes,
          models: [
            { provider: 'ark', model: parameters.model, label: 'Seedream 5.5', qualities: [], default_quality: null, sizes },
            { provider: 'gpt-image', model: 'gpt-image-2', label: 'gpt-image-2',
              qualities: ['low', 'high'], default_quality: 'low', sizes: [size] },
          ],
        });
      if (path === '/creations/d/input-snapshot')
        return ok({
          draft,
          product_fact_version: 1,
          product_photos: product.photos.filter((photo) =>
            draft.references.some(
              (ref) => ref.file_id === photo.file_id && ref.usage === 'product',
            ),
          ),
          references: draft.references,
        });
      if (path === '/tasks/t/canvas/viewport' && method === 'PUT') {
        const { x, y, zoom, expected_version } = req.postDataJSON();
        return ok({ x, y, zoom, version: expected_version + 1 });
      }
      if (method === 'GET') return ok([]);
      if (materialsOnly) {
        if (path === '/files/uploads') {
          const body = req.postDataJSON();
          assert.equal(body.content_type, video ? 'video/mp4' : 'image/jpeg');
          assert(body.size_bytes > 0);
          return ok({ id: 'local-file', upload_path: '/api/v1/files/local-file/content' });
        }
        if (path === '/files/local-file/content' && method === 'PUT') {
          assert(req.postDataBuffer()?.length > 0);
          return route.fulfill({ status: 204 });
        }
        if (path === '/files/local-file/complete') return ok({ id: 'local-file' });
        if (path === '/creations/d/references') {
          const body = req.postDataJSON();
          const { kind, source_id, file_version } = body;
          assert.equal(body.expected_version, draft.version);
          writes.push(body);
          if (source_id === sidePhoto.file_id && failSidePhoto) {
            failSidePhoto = false;
            return route.fulfill({ status: 503, json: { detail: 'unavailable' } });
          }
          const ref = {
            id: `ref-${source_id}`, kind, source_id, file_version: file_version ?? 1,
            file_id: kind === 'case' ? inspiration.file_id : source_id,
            label: kind === 'case' ? inspiration.name : source_id, origin: 'independent',
            media: video && source_id === 'local-file' ? 'video' : 'image',
            usage: body.usage ?? 'expression',
          };
          draft = { ...draft, version: draft.version + 1, references: [...draft.references, ref] };
          return ok(draft);
        }
      }
      if (path === '/creations/d/references' && failReference) {
        failReference = false;
        return route.fulfill({ status: 503, json: { detail: 'unavailable' } });
      }
      if (path === '/creations/d' && method === 'PATCH' && failDraftSave) {
        failDraftSave = false;
        return route.fulfill({ status: 503, json: { detail: 'unavailable' } });
      }
      const body = req.postDataJSON();
      writes.push({ method, path, body });
      if (path === '/creations/d/references' && companyMaterialsOnly) {
        assert.deepEqual(body, {
          expected_version: draft.version, kind: 'result', source_id: 'version-0',
          source_version: 2, file_version: 3, company_library: true,
        });
        draft = { ...draft, version: draft.version + 1, references: [{
          id: 'company-reference', kind: 'result', source_id: 'version-0',
          source_version: 2, file_id: 'company-image-0', file_version: 3,
          usage: 'expression', origin: 'independent', label: '商品主图', media: 'image',
        }] };
        return ok(draft);
      }
      if (path === '/creations/d/references') {
        assert.equal(body.usage, 'product');
        assert.equal(body.source_id, source.source_id);
        assert.equal(body.file_version, source.file_version);
        draft = {
          ...draft,
          version: draft.version + 1,
          references: [{ ...source, id: 'ref-photo', usage: body.usage, origin: 'independent' }],
        };
        return ok(draft);
      }
      if (path === '/creations/d/references/ref-photo' && method === 'DELETE') {
        assert.equal(new URL(req.url()).searchParams.get('expected_version'), String(draft.version));
        draft = { ...draft, version: draft.version + 1, references: [] };
        return ok(draft);
      }
      if (path === '/creations/d' && method === 'PATCH') {
        assert.equal(body.expected_version, draft.version);
        draft = {
          ...draft,
          version: draft.version + 1,
          prompt: body.prompt,
          ...(video
            ? { video_parameters: body.video_parameters }
            : { parameters: body.parameters }),
        };
        return ok(draft);
      }
      if (path === '/creations/d/executions') {
        if (!video && writes.filter((item) => item.path === path).length === 1)
          return route.fulfill({ status: 503, json: { detail: 'paid_calls_paused' } });
        if (!video) imageStatus = 'queued';
        if (videoStatusOnly) {
          canvasVideoOutput = { id: 'o', status: 'generating', provider_status: 'queued',
            actual_cents: null, reserved_cents: 10, fee_state: 'reserved',
            provider_id: 'provider-job', error: null, updated_at: '2026-12-03T05:36:20Z' };
          return ok({ id: 'job', media: 'video', submitted_by: 'user', outputs: [canvasVideoOutput] });
        }
        return ok({ id: 'job', media: video ? 'video' : 'image', outputs: [{ id: 'o', status: 'queued' }] });
      }
      if (videoStatusOnly && path === '/outputs/o/retry') {
        canvasVideoOutput = { ...canvasVideoOutput, status: 'saving', error: null };
        return ok({ id: 'job', media: 'video', submitted_by: 'user', outputs: [canvasVideoOutput] });
      }
      if (path === '/executions/job/cancel' && !video) {
        assert.equal(imageStatus, 'queued');
        imageStatus = 'cancelled';
        return ok({ id: 'job', media: 'image', outputs: [{ id: 'o', status: imageStatus }] });
      }
      throw new Error(`Unexpected write ${method} ${path}`);
    });

    const openTask = () => page
      .getByRole('button', { name: `继续制作：${task.name}` }).click();
    const reloadTask = async () => {
      await page.reload();
      await openTask();
    };
    await page.goto(origin);
    await openTask();
    if (imagePresetsOnly) {
      await page.locator('.react-flow__node[data-id="creation:d"]').click();
      const composer = page.getByRole('dialog', { name: '图片生成', exact: true });
      const trigger = composer.getByRole('button', { name: /^画面规格/ });
      await trigger.click();
      const settings = composer.getByRole('group', { name: '画面规格', exact: true });
      const resolutions = settings.getByRole('group', { name: '清晰度' });
      await expect(resolutions.getByRole('button')).toHaveText(['1K', '2K']);
      const countButtons = settings.getByRole('group', { name: '生成张数' }).getByRole('button');
      await expect(countButtons).toHaveText(['1 张', '2 张', '4 张', '6 张']);
      const countBoxes = await Promise.all((await countButtons.all()).map((button) => button.boundingBox()));
      const [firstRow, , secondRow] = countBoxes.map(({ y }) => y);
      expect(countBoxes.map(({ y }) => y)).toEqual([firstRow, firstRow, secondRow, secondRow]);
      expect(secondRow).toBeGreaterThan(firstRow);
      await expect(settings).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `image-presets-${width}.png`) });
      await countButtons.filter({ hasText: '4 张' }).click();
      await expect(trigger).toContainText('4 张');
      await page.close();
      console.log(`${width}px: canvas image presets passed`);
      continue;
    }
    if (audioOnly) {
      await page.getByRole('button', { name: '音频生成', exact: true }).click();
      const composer = page.getByRole('dialog', { name: '音频生成', exact: true });
      const prompt = composer.getByRole('textbox', { name: '提示词' });
      await expect(prompt).toHaveAttribute('data-placeholder', /完整台词/);
      const settings = composer.getByRole('group', { name: '生成设置' });
      const model = settings.getByRole('combobox', { name: '音频模型' });
      await expect(model).toHaveValue('doubao-seed-audio-1-5-261128');
      await expect(settings.getByRole('combobox').first()).toHaveAccessibleName('音频模型');
      await expect(composer.getByText('高级参数', { exact: true })).toHaveCount(0);
      await expect(composer.getByRole('button', { name: '保存草稿' })).toHaveCount(0);
      const format = composer.getByRole('combobox', { name: '音频格式' });
      await format.selectOption('ogg_opus');
      const sampling = composer.getByRole('combobox', { name: '采样率' });
      await expect(sampling).toHaveValue('48000');
      await expect(sampling).toBeDisabled();
      await format.selectOption('wav');
      const generate = composer.getByRole('button', { name: '生成音频' });
      await expect(generate).toBeDisabled();
      const longPrompt = '台'.repeat(3001);
      await prompt.fill(longPrompt);
      await model.selectOption('seed-audio-1.0');
      await expect(prompt).toHaveText(longPrompt);
      await expect(composer.getByRole('alert')).toContainText('3,000');
      await expect(generate).toBeDisabled();
      await sampling.selectOption('40000');
      await format.selectOption('mp3');
      await expect(sampling).toHaveValue('44100');
      await format.selectOption('wav');
      await sampling.selectOption('40000');
      await prompt.fill('旁白说：欢迎体验这款新品。');
      await page.keyboard.press('Escape');
      await expect(composer).toHaveCount(0);
      await page.locator('.react-flow__node[data-id="creation:audio"]').click();
      await expect(model).toHaveValue('seed-audio-1.0');
      await expect(prompt).toHaveText('旁白说：欢迎体验这款新品。');
      await expect(model).toBeInViewport({ ratio: 1 });
      await expect(generate).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `audio-composer-${width}.png`) });
      await generate.click();
      const audioNode = page.locator('.react-flow__node[data-id="creation:audio"]');
      const player = audioNode.locator('audio');
      await expect(player).toHaveAttribute('src', /audio-run-1/);
      await expect(audioNode.getByRole('link', { name: '下载音频' })).toHaveAttribute('href', /audio-run-1\/content\?download=true/);
      await model.selectOption('doubao-seed-audio-1-5-261128');
      await expect(sampling).toHaveValue('44100');
      await prompt.fill('旁白说：今天介绍第二款。');
      await generate.click();
      await expect(player).toHaveAttribute('src', /audio-run-2/);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: '上一条音频' }).click();
      await expect(player).toHaveAttribute('src', /audio-run-1/);
      await audioNode.getByRole('button', { name: '播放', exact: true }).click();
      await expect.poll(() => player.evaluate((element) => element.currentTime)).toBeGreaterThan(0);
      await reloadTask();
      await expect(player).toHaveAttribute('src', /audio-run-2/);
      await page.screenshot({ path: resolve(artifacts, `audio-results-${width}.png`) });
      await page.close();
      continue;
    }
    if (videoStatusOnly) {
      await page.waitForLoadState('networkidle');
      const videoNode = page.locator('.react-flow__node[data-id="creation:d"]');
      await videoNode.click();
      const composer = page.getByRole('dialog', { name: '视频生成', exact: true });
      const footer = composer.getByRole('group', { name: '生成设置' });
      await composer.getByRole('textbox', { name: '提示词' }).fill('镜头平稳推进，展示商品纹理。');
      await footer.getByRole('button', { name: '生成视频', exact: true }).click();
      await expect(footer.getByRole('button', { name: '排队中' })).toBeDisabled();
      const nodeStatus = videoNode.locator('.canvas-node-meta').getByRole('status');
      await expect(nodeStatus).toHaveText('排队中');
      await expect(videoNode.getByText('排队中', { exact: true })).toHaveCount(1);
      for (const panel of [videoNode, composer])
        await expect(panel.getByText(/最近更新|执行详情|复制执行编号/)).toHaveCount(0);
      await page.screenshot({ path: resolve(artifacts, `video-queued-${width}.png`) });

      await page.keyboard.press('Escape');
      await expect(composer).toHaveCount(0);
      await expect(page.getByRole('button', { name: '编辑节点', exact: true })).toHaveCount(0);
      await videoNode.click({ button: 'right' });
      await page.getByRole('menuitem', { name: '视频详情' }).click();
      const preview = page.getByRole('dialog', { name: '视频结果预览' });
      await preview.getByText('素材信息', { exact: true }).click();
      await expect(preview.getByText('执行编号', { exact: true })).toBeVisible();
      await expect(preview.getByText('最近更新', { exact: true })).toBeVisible();
      await expect(preview.getByRole('button', { name: '复制执行编号' })).toBeVisible();
      await page.keyboard.press('Escape');

      canvasVideoOutput = { ...canvasVideoOutput, provider_status: 'running' };
      await expect(nodeStatus).toHaveText('生成中');
      canvasVideoOutput = { ...canvasVideoOutput, status: 'saving', provider_status: 'succeeded' };
      await expect(nodeStatus).toHaveText('保存中');
      canvasVideoOutput = { ...canvasVideoOutput, status: 'save_failed', error: 'result_download_failed' };
      await expect(nodeStatus).toHaveText('保存失败');
      const toast = page.getByRole('alert').filter({ hasText: '视频保存失败' });
      await expect(toast).toContainText('视频取回失败，可重试保存');
      await expect(videoNode.getByText('视频取回失败，可重试保存')).toHaveCount(0);
      const retry = videoNode.getByRole('button', { name: '重试保存' });
      await expect(retry).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, `video-save-failed-${width}.png`) });
      await retry.click();
      await expect(nodeStatus).toHaveText('保存中');
      assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
        ['PATCH', '/creations/d'], ['POST', '/creations/d/executions'], ['POST', '/outputs/o/retry'],
      ]);
      await videoNode.click();
      await expect(composer).toBeVisible();
      canvasVideoOutput = { ...canvasVideoOutput, status: 'generation_failed', provider_status: 'failed',
        error: 'video_output_copyright_restricted' };
      const failure = page.getByRole('alert').filter({ hasText: '视频生成失败' });
      await expect(failure).toContainText('版权限制');
      await expect(failure).toBeInViewport({ ratio: 1 });
      await expect(videoNode.getByText(/版权限制/)).toHaveCount(0);
      await expect(composer.getByText(/版权限制/)).toHaveCount(0);
      await page.screenshot({ path: resolve(artifacts, `video-failure-notice-${width}.png`) });
      await expect(failure).toHaveCount(0, { timeout: 8000 });
      await expect(nodeStatus).toHaveText('生成失败');
      await page.keyboard.press('Escape');
      const mediaTools = videoNode.getByRole('group', { name: '视频操作' });
      await expect(mediaTools.getByRole('button', { name: '从画布隐藏' })).toBeAttached();
      await expect(mediaTools.getByRole('button', { name: '预览' })).toHaveCount(0);

      if (videoPreviewFixture) {
        videoReady = true;
        canvasVideoOutput = { ...canvasVideoOutput, status: 'pending_review',
          provider_status: 'succeeded', error: null };
        await reloadTask();
        const trigger = mediaTools.getByRole('button', { name: '预览' });
        const inlinePlayer = videoNode.locator('.canvas-node-media > video');
        const frame = videoNode.locator('.canvas-node-media');
        await expect.poll(() => inlinePlayer.evaluate((media) => media.videoWidth)).toBeGreaterThan(0);
        const ratio = await inlinePlayer.evaluate((media) => media.videoWidth / media.videoHeight);
        await expect.poll(() => frame.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return box.width / box.height;
        })).toBeCloseTo(ratio, 2);
        const mountedPlayer = await inlinePlayer.elementHandle();
        const grab = page.getByRole('button', { name: '抓手工具', exact: true });
        await grab.click();
        await expect(grab).toHaveAttribute('aria-pressed', 'true');
        await expect(inlinePlayer).toBeVisible();
        assert(await mountedPlayer.evaluate((media) => media.isConnected));
        await expect(inlinePlayer).toHaveJSProperty('paused', true);
        await frame.hover();
        await expect.poll(() => inlinePlayer.evaluate((media) => media.currentTime)).toBeGreaterThan(0);
        await page.getByRole('button', { name: '选择工具', exact: true }).click();
        await expect(grab).toHaveAttribute('aria-pressed', 'false');
        assert(await mountedPlayer.evaluate((media) => media.isConnected));
        await mountedPlayer.dispose();
        await expect(inlinePlayer).toHaveJSProperty('paused', true);
        const pausedAt = await inlinePlayer.evaluate((media) => media.currentTime);
        await frame.hover();
        await expect(inlinePlayer).toHaveJSProperty('muted', true);
        await expect.poll(() => inlinePlayer.evaluate((media) => media.currentTime)).toBeGreaterThan(pausedAt);
        await page.mouse.move(0, 0);
        await expect(inlinePlayer).toHaveJSProperty('paused', true);
        await videoNode.hover();
        await expect(trigger).toBeInViewport();
        const toolbarBox = await mediaTools.boundingBox();
        const nodeBox = await videoNode.boundingBox();
        assert(toolbarBox && nodeBox && toolbarBox.y + toolbarBox.height < nodeBox.y);
        await expect(videoNode.locator('video[controls]')).toHaveCount(0);
        await trigger.click();
        const lightbox = page.getByRole('dialog', { name: '视频预览', exact: true });
        const player = lightbox.locator('video[controls]');
        await expect(player).toBeInViewport({ ratio: 1 });
        await expect.poll(() => player.evaluate((media) => media.readyState)).toBeGreaterThan(0);
        await expect.poll(async () => (await player.boundingBox())?.width ?? 0)
          .toBeGreaterThan(Math.min(width - 48, 960, (height - 84) * ratio) - 1);
        assert(await player.evaluate((media) => media.paused));
        await player.press('Space');
        await expect.poll(() => player.evaluate((media) => media.currentTime)).toBeGreaterThan(0);
        await page.screenshot({ path: resolve(artifacts, `video-lightbox-${width}.png`) });
        await lightbox.getByRole('button', { name: '关闭' }).click();
        await expect(trigger).toBeFocused();
      }
      console.log(`${width}px: video status, execution details, and retry passed.`);
      await page.close();
      continue;
    }
    if (videoDirectOnly) {
      await page.waitForLoadState('networkidle');
      await page.locator('.react-flow__node[data-id="creation:d"]').click();
      const composer = page.getByRole('dialog', { name: '视频生成', exact: true });
      const footer = composer.getByRole('group', { name: '生成设置' });
      const generate = footer.getByRole('button', { name: '生成视频', exact: true });
      await expect(footer.getByRole('button', { name: /成片分镜|已确认分镜/ })).toHaveCount(0);
      await expect(generate).toBeDisabled();
      const canvasReference = composer.getByRole('button', { name: '画布参考' });
      await canvasReference.click();
      const referenceMode = page.getByRole('group', { name: '画布参考' });
      await expect(referenceMode).toBeVisible();
      await expect(referenceMode.getByRole('button', { name: '公司素材' })).toHaveCount(0);
      await referenceMode.getByRole('button', { name: '返回节点' }).click();
      await composer.getByRole('textbox', { name: '提示词' }).fill('镜头平稳推进，展示商品纹理。');
      await canvasReference.click();
      await expect(referenceMode).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `canvas-reference-mode-${width}.png`) });
      const photoNode = page.locator('.react-flow__node[data-id="upload:photo"]');
      const photo = photoNode.locator('img');
      await expect.poll(() => photo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      const readsBeforePick = photoReads;
      let releaseCanvas;
      canvasRefresh = new Promise((resolve) => { releaseCanvas = resolve; });
      try {
        await photoNode.click();
        if (width === 1280) {
          await expect(referenceMode.getByRole('alert')).toBeVisible();
          await photoNode.click();
        }
        await expect(referenceMode).toHaveCount(0);
        const thumbnail = composer.getByRole('button', { name: '插入参考 1 标签' });
        await expect(thumbnail).toBeVisible();
        const original = await photo.getAttribute('src');
        assert(original.endsWith('&original=true'));
        await expect(thumbnail.locator('img')).toHaveAttribute('src', original.replace('&original=true', ''));
        await expect.poll(() => thumbnail.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
        await expect(page.locator('.react-flow__edge')).toHaveCount(1);
        assert.equal(photoReads, readsBeforePick);
      } finally {
        canvasRefresh = undefined;
        releaseCanvas();
      }
      await expect(composer.getByRole('textbox', { name: '提示词' })).toHaveText('镜头平稳推进，展示商品纹理。');
      await expect(generate).toBeEnabled();
      if (compactVideo) {
        await composer.getByRole('textbox', { name: '提示词' }).fill('镜头平稳推进，保持商品原色与纹理。\n'.repeat(70));
        const transform = page.locator('.react-flow__viewport');
        await transform.evaluate((view, scale) => {
          view.style.transform = view.style.transform.replace(/scale\([^)]+\)/, `scale(${scale / 100})`);
        }, compactZoom);
        await expect(generate).toBeInViewport({ ratio: 1 });
        await generate.focus();
        await expect(generate).toBeFocused();
        await generate.click({ trial: true });
        await page.screenshot({ path: resolve(artifacts, `video-compact-${width}x${height}.png`) });
        await page.close();
        continue;
      }
      const model = footer.getByRole('button', { name: /^生成模型，/ });
      const modelMenu = footer.getByRole('group', { name: '生成模型' });
      const specs = footer.getByRole('button', { name: /^画面规格，/ });
      await expect(model).toContainText('Seedance 2.0');
      await model.click();
      await expect(modelMenu.getByRole('button', { name: 'Seedance 2.0' })).toHaveAttribute('aria-pressed', 'true');
      await expect(modelMenu).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `video-model-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(model).toBeFocused();
      await specs.click();
      const settings = footer.getByRole('group', { name: '画面规格' });
      const ratios = settings.getByRole('group', { name: '画面比例' });
      await expect(ratios.getByRole('button', { name: '16:9' })).toHaveAttribute('aria-pressed', 'true');
      await expect(settings).toBeInViewport({ ratio: 1 });
      assert(await settings.evaluate((element) => element.scrollWidth <= element.clientWidth));
      await page.screenshot({ path: resolve(artifacts, `video-settings-${width}.png`) });
      await ratios.getByRole('button', { name: '9:16' }).click();
      await settings.getByRole('button', { name: '1080p' }).click();
      await settings.getByLabel('时长').selectOption('10');
      await settings.getByRole('button', { name: '2 条' }).click();
      await page.keyboard.press('Escape');
      await expect(specs).toBeFocused();
      await expect(specs).toContainText('9:16 · 1080p · 10s · 2 条');
      await model.click();
      await modelMenu.getByRole('button', { name: 'Seedance 2.5' }).click();
      await expect(model).toHaveText('Seedance 2.5');
      await specs.click();
      await expect(ratios.getByRole('button', { name: '9:16' })).toHaveAttribute('aria-pressed', 'true');
      await ratios.getByRole('button', { name: '自适应' }).click();
      await settings.getByLabel('时长').selectOption('30');
      await expect(specs).toContainText('自适应 · 1080p · 30s · 2 条');
      await settings.getByRole('button', { name: '恢复默认参数' }).click();
      await expect(ratios.getByRole('button', { name: '16:9' })).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(specs).toBeFocused();
      await expect(model).toHaveText('Seedance 2.0');
      await expect(specs).toContainText('16:9 · 720p · 5s · 1 条');
      await page.screenshot({ path: resolve(artifacts, `video-direct-${width}.png`) });
      await generate.click();
      await expect(footer.getByRole('button', { name: '排队中' })).toBeVisible();
      assert.deepEqual(writes.map(({ method, path }) => [method, path]), [
        ['POST', '/creations/d/references'], ['PATCH', '/creations/d'], ['POST', '/creations/d/executions'],
      ]);
      assert.equal(draft.prompt, '镜头平稳推进，展示商品纹理。');
      await page.close();
      continue;
    }
    if (companyMaterialsOnly) {
      await page.waitForLoadState('networkidle');
      await page.locator('.react-flow__node[data-id="creation:d"]').click();
      const composer = page.getByRole('dialog', { name: '视频生成', exact: true });
      const sourceMenu = composer.getByRole('button', { name: '添加参考', exact: true });
      await sourceMenu.click();
      await page.getByRole('menuitem', { name: '公司素材', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '引用公司素材' });
      const search = dialog.getByRole('searchbox');
      await expect(search).toBeFocused();
      await expect(dialog.getByText(product.sku)).toBeVisible();
      await expect(dialog.getByRole('listitem')).toHaveCount(8);
      assert.equal(await dialog.locator('ul').evaluate((grid) =>
        window.getComputedStyle(grid).gridTemplateColumns.split(' ').length), width >= 560 ? 3 : 2);
      await expect.poll(() => dialog.locator('img').first().evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await expect(dialog).toBeInViewport({ ratio: 1 });
      assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
      const fullHeight = await dialog.evaluate((element) => element.getBoundingClientRect().height);
      assert(await dialog.locator('.company-asset-results').evaluate((element) =>
        element.scrollHeight > element.clientHeight));
      await page.screenshot({ path: resolve(artifacts, `company-materials-${width}.png`) });
      await search.fill('没有这项');
      await expect(dialog.getByText('没有匹配的素材')).toBeVisible();
      assert.equal(await dialog.evaluate((element) => element.getBoundingClientRect().height), fullHeight);
      await page.screenshot({ path: resolve(artifacts, `company-materials-empty-${width}.png`) });
      await search.fill('上次上新任务');
      await expect(dialog.getByRole('listitem')).toHaveCount(1);
      assert.equal(await dialog.evaluate((element) => element.getBoundingClientRect().height), fullHeight);
      await dialog.getByRole('button', { name: '添加参考' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(sourceMenu).toBeFocused();
      const thumbnail = composer.getByRole('list', { name: '参考素材' }).locator('img');
      const canvasImage = page.locator('.react-flow__node[data-id="result:version-0"] img');
      const previewPath = /\/tasks\/t\/canvas\/preview\/result%3Aversion-0\?file_version=3&source_version=2$/;
      for (const image of [thumbnail, canvasImage]) {
        await expect(image).toHaveAttribute('src', previewPath);
        await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
      }
      await sourceMenu.click();
      await page.getByRole('menuitem', { name: '公司素材', exact: true }).click();
      await expect(dialog.getByRole('button', { name: '已添加' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(sourceMenu).toBeFocused();
      await page.close();
      continue;
    }
    if (previewOnly) {
      await page.waitForLoadState('networkidle');
      const target = page.locator('.react-flow__node[data-id="creation:d"]');
      const frame = target.locator('.canvas-node-media');
      const picture = frame.getByRole('img', { name: '生成图片' });
      const actions = target.getByRole('group', { name: '图片操作' });
      const button = actions.getByRole('button', { name: '预览' });
      const download = actions.getByRole('link', { name: '下载采用版本' });
      const preview = page.getByRole('dialog', { name: '图片结果预览' });
      await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      const aspect = (element) => element.evaluate((el) => el.clientWidth / el.clientHeight);
      if (previewLayout) {
        const upload = page.locator('.react-flow__node[data-id="upload:photo"]');
        const legacy = page.locator('.react-flow__node[data-id="upload:legacy"]');
        await expect(upload.locator('.canvas-node-heading')).toHaveText('图片11100 × 880');
        await expect(target.locator('.canvas-node-heading')).toHaveText('图片21100 × 880');
        await expect(legacy.locator('.canvas-node-heading')).toHaveText('图片3');
        await expect.poll(() => aspect(legacy.locator('.canvas-node-media'))).toBeCloseTo(1100 / 880, 1);
        await expect.poll(() => aspect(upload.locator('.canvas-node-media'))).toBeCloseTo(1100 / 880, 1);
        await expect.poll(() => aspect(frame)).toBeCloseTo(1100 / 880, 1);
      }
      await expect(frame).toBeInViewport({ ratio: 0.99 });
      if (touch) {
        await expect(actions).toHaveCSS('opacity', '1');
        await expect(button).toHaveCSS('min-height', '44px');
      } else {
        await expect(actions).toHaveCSS('opacity', '0');
        await expect(actions).toHaveCSS('pointer-events', 'none');
        await frame.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        await expect(button).toHaveCSS('width', '34px');
        await button.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        await page.mouse.move(width - 1, 120);
        await expect(actions).toHaveCSS('opacity', '0');
        await frame.hover();
        await button.hover();
      }
      const [headingBox, actionBox] = await Promise.all([
        target.locator('.canvas-node-heading').boundingBox(), actions.boundingBox(),
      ]);
      assert(actionBox.y + actionBox.height <= headingBox.y, 'Actions must stay above the node title');
      await expect(actions).toBeInViewport({ ratio: 1 });
      await expect(download).toHaveAttribute('href', '/src/features/tasks/sneaker-white.jpg');
      const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
      assert.equal(saved.suggestedFilename(), 'sneaker-white.jpg');
      await page.screenshot({ path: resolve(artifacts, `image-preview-${width}.png`) });
      const camera = page.locator('.react-flow__viewport');
      const transform = await camera.evaluate((element) => element.style.transform);
      if (touch) {
        await button.tap();
      } else {
        await button.click();
        await expect(preview).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(preview).toBeHidden();
        await expect(button).toBeFocused();
        await expect(actions).toHaveCSS('opacity', '1');
        await page.keyboard.press('Enter');
      }
      await expect(preview).toBeVisible();
      const previewImage = preview.getByRole('img', { name: '生成图片' });
      await expect(previewImage).toHaveAttribute('src', `${await picture.getAttribute('src')}&detailed=true`);
      await expect(previewImage).toBeVisible();
      await expect.poll(() => previewImage.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await expect(previewImage).toBeInViewport({ ratio: 1 });
      await expect(preview.getByRole('link')).toHaveCount(0);
      await page.screenshot({ path: resolve(artifacts, `image-lightbox-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect.poll(() => camera.evaluate((element) => element.style.transform)).toBe(transform);
      const edge = page.locator('.react-flow__edge-path');
      const initialEdge = await edge.getAttribute('d');
      const name = await target.locator('.canvas-node-heading b').textContent();
      if (!touch) await frame.hover();
      await target.getByRole('button', { name: '下一张' }).click();
      await expect(target.locator('.canvas-node-heading b')).toHaveText(name);
      await expect.poll(() => picture.evaluate((img) => img.naturalHeight)).toBe(1650);
      await expect(download).toHaveCount(0);
      await button.click();
      await expect(previewImage).toHaveAttribute('src', await picture.getAttribute('src'));
      await expect(previewImage).toBeVisible();
      await preview.getByRole('button', { name: '关闭' }).click();
      if (previewLayout) {
        await expect(target.locator('.canvas-node-heading')).toContainText('1100 × 1650');
        await expect.poll(() => aspect(frame)).toBeCloseTo(1100 / 1650, 1);
        // The right port must follow the narrower portrait frame.
        const portraitFrame = await frame.boundingBox();
        const portraitPort = await target.locator('[data-handleid="output"]').boundingBox();
        assert(portraitPort.x - portraitFrame.x - portraitFrame.width < 16);
        await expect(edge).not.toHaveAttribute('d', initialEdge);
        await page.mouse.move(width - 1, 120);
        await target.getByRole('button', { name: '下一张' }).blur();
        await page.screenshot({ path: resolve(artifacts, `image-proportions-${width}.png`) });
        if (!touch) await frame.hover();
        await target.getByRole('button', { name: '下一张' }).click();
        await expect(target.locator('.canvas-node-heading')).toContainText('2048 × 2048');
        await expect.poll(() => aspect(frame)).toBeCloseTo(1, 2);
        if (!touch) await frame.hover();
        await target.getByRole('button', { name: '上一张' }).click();
      }
      if (!touch) await frame.hover();
      await target.getByRole('button', { name: '上一张' }).click();
      if (previewLayout) await expect(target.locator('.canvas-node-heading')).toContainText('1100 × 880');
      await expect(edge).toHaveAttribute('d', initialEdge);

      if (previewLayout) {
        const upload = page.locator('.react-flow__node[data-id="upload:legacy"]');
        const uploadFrame = upload.locator('.canvas-node-media');
        const imageTools = upload.getByRole('group', { name: '图片操作' });
        const expand = imageTools.getByRole('button', { name: '预览' });
        const remove = imageTools.getByRole('button', { name: '移除素材节点' });
        if (!touch) {
          await expect(imageTools).toHaveCSS('opacity', '0');
          await uploadFrame.hover();
          await expect(imageTools).toHaveCSS('opacity', '1');
        }
        await expect(expand).toBeVisible();
        await expect(remove).toBeVisible();
        await expect(imageTools).toBeInViewport({ ratio: 1 });
        const [heading, expandBox, removeBox] = await Promise.all([
          upload.locator('.canvas-node-heading').boundingBox(), expand.boundingBox(), remove.boundingBox(),
        ]);
        assert.equal(expandBox.y, removeBox.y, 'Preview and removal must share a row');
        assert(expandBox.y + expandBox.height <= heading.y, 'Image actions must be above the title');
        if (!touch) {
          await uploadFrame.click();
          await expect(upload).toHaveClass(/canvas-focused/);
          await expect(imageTools).toHaveCSS('opacity', '0');
          await expect(imageTools).toHaveCSS('pointer-events', 'none');
          await page.mouse.move(width - 1, 120);
          await expect(imageTools).toHaveCSS('opacity', '0');
          await uploadFrame.hover();
          await expect(imageTools).toHaveCSS('opacity', '1');
        }
        const dialogs = [];
        page.once('dialog', async (dialog) => {
          dialogs.push(dialog.message());
          await dialog.dismiss();
        });
        if (touch) await remove.tap();
        else await remove.click();
        assert.deepEqual(dialogs, []);
        await expect(upload).toHaveCount(0);
      }

      const moveCanvas = page.getByRole('button', { name: '抓手工具', exact: true });
      await moveCanvas.click();
      await expect(moveCanvas).toHaveAttribute('aria-pressed', 'true');
      if (touch) {
        await button.tap();
      } else {
        await frame.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        await button.click();
      }
      await expect(preview).toBeVisible();
      await expect(previewImage).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(preview).toBeHidden();
      await expect(moveCanvas).toHaveAttribute('aria-pressed', 'true');

      await page.close();
      console.log(`${width}px: inline image preview passed`);
      continue;
    }
    const start = page.getByRole('group', { name: '开始创作' });
    const hint = start.getByText('双击画布，添加节点');
    const entries = start.locator('.canvas-start-choices').getByRole('button');
    if (!materialsOnly) await expect(entries).toHaveCount(4, { timeout: 15000 }).catch(async (error) => {
      console.error(await page.locator('body').innerText());
      throw error;
    });
    if (materialsOnly) {
      empty = false;
      await reloadTask();
      const target = page.locator('.react-flow__node[data-id="creation:d"]');
      await target.click();
      const editor = page.getByRole('dialog', { name: '图片生成', exact: true });
      const upload = editor.getByRole('button', { name: '添加参考', exact: true });
      const menu = page.getByRole('menu', { name: '添加素材' });
      const prompt = editor.getByRole('textbox', { name: '提示词' });
      await prompt.fill('保留手写提示词。');
      await upload.click();
      await expect(menu.getByRole('menuitem')).toHaveText(['选择商品实拍', '从案例灵感选取', '本地上传', '资产库', '公司素材']);
      await expect(menu).toHaveCSS('background-color', 'rgb(36, 36, 36)');
      await expect(menu).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `materials-${width}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(upload).toBeFocused();
      await expect(editor).toBeVisible();

      await upload.click();
      await prompt.click({ position: { x: 220, y: 12 } });
      await expect(menu).toBeHidden();
      await expect(editor).toBeVisible();

      await upload.click();
      await menu.getByRole('menuitem', { name: '选择商品实拍' }).click();
      const photos = page.getByRole('dialog', { name: '选择商品实拍' });
      await photos.getByRole('button', { name: '实拍 1', exact: true }).click();
      await photos.getByRole('button', { name: '实拍 2', exact: true }).click();
      await photos.getByRole('button', { name: '添加 2 张' }).click();
      if (width === 1280) {
        await expect(photos.getByRole('alert')).toBeVisible();
        await expect(photos.getByRole('button', { name: /实拍 1.*已添加/ })).toBeDisabled();
        await photos.getByRole('button', { name: '添加 1 张' }).click();
      }
      await expect(photos).toBeHidden();
      assert.deepEqual(writes.map(({ source_id, expected_version }) => [source_id, expected_version]),
        width === 1280 ? [['photo', 1], ['side-photo', 2], ['side-photo', 2]] : [['photo', 1], ['side-photo', 2]]);

      await upload.click();
      await menu.getByRole('menuitem', { name: '从案例灵感选取' }).click();
      const cases = page.getByRole('dialog', { name: '添加案例参考' });
      await expect(cases.getByRole('button', { name: '暂不可引用' }).first()).toBeDisabled();
      const caseBounds = await cases.boundingBox();
      const caseSearch = cases.getByRole('searchbox', { name: '搜索案例名称或来源' });
      const searchBounds = await caseSearch.boundingBox();
      await cases.getByRole('heading', { name: '案例 12', exact: true }).scrollIntoViewIfNeeded();
      assert.deepEqual(await caseSearch.boundingBox(), searchBounds, 'case search stays fixed while scrolling results');
      await caseSearch.fill('无匹配的案例');
      await caseSearch.press('Enter');
      await expect(cases.getByText('暂无符合条件的案例。')).toBeVisible();
      assert.deepEqual(await cases.boundingBox(), caseBounds, 'case dialog dimensions stay fixed with no results');
      await expect(cases).toBeInViewport({ ratio: 1 });
      await caseSearch.clear();
      await caseSearch.press('Enter');
      await cases.getByRole('button', { name: '添加为参考' }).click();
      await expect(cases).toBeHidden();
      assert.equal(writes.at(-1).source_id, inspiration.id);
      assert.equal(writes.at(-1).kind, 'case');

      await upload.click();
      const file = page.waitForEvent('filechooser');
      await menu.getByRole('menuitem', { name: '本地上传' }).click();
      const chooser = await file;
      assert.equal(await chooser.element().getAttribute('accept'), 'image/jpeg,image/png,image/webp');
      await chooser.setFiles(fixturePhoto);
      await expect(editor.getByRole('list', { name: '参考素材' }).getByRole('listitem')).toHaveCount(4);
      await expect(prompt).toHaveText('保留手写提示词。');
      assert.equal(writes.at(-1).source_id, 'local-file');

      video = true;
      draft = { ...initialDraft, purpose: 'video', video_parameters: defaultVideo };
      await reloadTask();
      await target.click();
      const videoEditor = page.getByRole('dialog', { name: '视频生成', exact: true });
      await videoEditor.getByRole('button', { name: '添加参考', exact: true }).click();
      await expect(menu.getByRole('menuitem')).toHaveCount(5);
      const videoFile = page.waitForEvent('filechooser');
      await menu.getByRole('menuitem', { name: '本地上传' }).click();
      const videoChooser = await videoFile;
      assert.match(await videoChooser.element().getAttribute('accept'), /video\/mp4/);
      await videoChooser.setFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fixture') });
      await expect(videoEditor.getByRole('button', { name: '插入参考 1 标签' })).toBeVisible();
      await videoEditor.getByRole('button', { name: '添加参考', exact: true }).click();
      await menu.getByRole('menuitem', { name: '资产库' }).click();
      const library = page.getByRole('dialog', { name: '资产库' });
      await expect(library).toBeInViewport({ ratio: 1 });
      await library.getByRole('button', { name: '我上传的' }).click();
      await expect(library.getByRole('status')).toHaveText('暂无可引用的上传素材');
      await library.getByRole('button', { name: '历史生成' }).click();
      await library.getByRole('button', { name: '历史参考图' }).click();
      await library.getByRole('button', { name: '添加为参考' }).click();
      await expect(library).toBeHidden();
      assert.equal(writes.at(-1).source_id, 'history-image');
      await page.close();
      console.log(`${width}px: canvas photo, case and local upload sources passed`);
      continue;
    }
    if (visibilityOnly) {
      empty = false;
      await reloadTask();
      const drafts = page.locator('.react-flow__node[data-id^="creation:"]');
      const edges = page.locator('.react-flow__edge');
      const composer = page.getByRole('dialog', { name: '图片生成', exact: true });
      await expect(edges).toHaveCount(2);
      await page.evaluate(() => {
        window.hiddenDrafts = [];
        window.removedEdges = [];
        const observer = new MutationObserver((records) => {
          for (const { target, oldValue } of records) {
            if (target.style.visibility === 'hidden' || oldValue?.includes('visibility: hidden')) {
              window.hiddenDrafts.push(target.dataset.id);
            }
          }
        });
        document.querySelectorAll('.react-flow__node[data-id^="creation:"]').forEach((element) => {
          observer.observe(element, { attributes: true, attributeOldValue: true, attributeFilter: ['style'] });
        });
        new MutationObserver((records) => {
          for (const { removedNodes } of records) {
            for (const node of removedNodes) {
              if (node.nodeName.toLowerCase() === 'svg') window.removedEdges.push(node.nodeName);
            }
          }
        }).observe(document.querySelector('.react-flow__edges'), { childList: true });
      });
      for (const [index, saved] of [draft, secondDraft].entries()) {
        await drafts.nth(index).dblclick();
        await expect(composer.getByRole('textbox', { name: '提示词' })).toHaveText(saved.prompt);
        await page.keyboard.press('Escape');
        await expect(composer).toBeHidden();
        const refresh = page.waitForResponse((response) => response.url().endsWith('/tasks/t/canvas'));
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('studio-results', { detail: 't' })));
        await refresh;
        await expect(drafts.nth(index)).toBeVisible();
        await expect(edges).toHaveCount(2);
      }
      const priorRefresh = page.waitForResponse((response) => response.url().endsWith('/tasks/t/canvas'));
      imageStatus = 'pending_review';
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('studio-results', { detail: 't' })));
      await priorRefresh;
      const first = drafts.first();
      await expect(first.getByRole('img', { name: '生成图片' })).toBeVisible();
      await expect(page.locator('.react-flow__node[data-id="result:o"]')).toHaveCount(0);
      await expect(page.locator('.react-flow__node')).toHaveCount(3);
      await expect(edges).toHaveCount(2);
      assert.deepEqual(await page.evaluate(() => window.hiddenDrafts), [], 'Saved drafts must stay visible during refresh');
      assert.deepEqual(await page.evaluate(() => window.removedEdges), [], 'Saved edges must stay mounted during refresh');
      await reloadTask();
      await expect(first.getByRole('img', { name: '生成图片' })).toBeVisible();
      await expect(edges).toHaveCount(2);
      await expect.poll(() => first.getByRole('img', { name: '生成图片' })
        .evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await page.screenshot({ path: resolve(artifacts, `image-inline-${width}.png`) });
      assert.deepEqual(writes, [], 'Opening and closing saved drafts must not modify them');
      await page.close();
      console.log(`${width}px: saved canvas drafts, prompts and edges remain visible`);
      continue;
    }
    const hintBox = await hint.boundingBox();
    await expect(entries).toHaveText(['生成文本', '图片生成', '视频生成', '音频生成']);
    await expect(entries.first()).toBeDisabled();
    const firstEntry = await entries.first().boundingBox();
    for (const entry of await entries.all()) {
      const bounds = await entry.boundingBox();
      assert(bounds.y > hintBox.y + hintBox.height, 'The hint must sit above the entry buttons');
      assert.equal(bounds.y, firstEntry.y, 'The entries must fit in one row');
      assert(Math.abs(bounds.width - firstEntry.width) < 1, 'The entries must have equal widths');
      await expect(entry).toBeInViewport({ ratio: 1 });
      await expect(entry).toHaveCSS('flex-direction', 'column');
    }
    await expect(page.getByRole('button', { name: '选择工具', exact: true }))
      .toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.screenshot({ path: resolve(artifacts, `empty-${width}.png`) });
    const addNode = page.getByRole('button', { name: '添加节点', exact: true });
    await addNode.hover();
    const addTip = page.getByRole('tooltip', { name: '添加节点', exact: true });
    await expect(addTip).toBeVisible();
    const tipBox = await addTip.boundingBox();
    const addBox = await addNode.boundingBox();
    assert(tipBox.y + tipBox.height <= addBox.y, 'The tooltip must sit above the toolbar');
    await expect(addTip).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: resolve(artifacts, `tools-${width}.png`) });
    const focusNode = page.getByRole('button', { name: '定位选中节点' });
    await expect(focusNode).toBeDisabled();
    await focusNode.locator('..').hover();
    const focusTip = page.getByRole('tooltip', { name: '定位选中节点', exact: true });
    await expect(focusTip).toBeInViewport({ ratio: 1 });
    await hint.hover();
    await expect(addTip).toBeHidden();
    await expect(focusTip).toBeHidden();
    await addNode.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tooltip', { name: '选择工具', exact: true })).toBeVisible();
    await addNode.click();
    await page.getByRole('group', { name: '添加节点' }).getByRole('button', { name: '选择商品实拍' }).click();
    await expect(page.getByRole('dialog', { name: '选择商品实拍' })).toBeVisible();
    await page.keyboard.press('Escape');
    if (emptyOnly) {
      await page.close();
      console.log(`${width}px: empty canvas entries passed`);
      continue;
    }
    empty = false;
    await reloadTask();
    const target = page.locator('.react-flow__node[data-id="creation:d"]');
    const composer = page.getByRole('dialog', { name: '图片生成', exact: true });
    const zoom = page.getByRole('button', { name: '缩放', exact: true });
    await expect(target.locator('.canvas-node-media')).toBeVisible();
    await expect(target.locator('.canvas-node-heading')).toContainText('草稿');
    await expect(target.locator('.canvas-node-meta')).toHaveCount(0);
    await target.click();
    await expect(zoom).not.toHaveText('45%');
    await expect(composer.getByRole('button', { name: '生成 1 张' })).toBeDisabled();
    await expect(composer.getByRole('alert')).toHaveCount(0);
    await composer
      .getByRole('textbox', { name: '提示词' })
      .fill('自然侧光，保留鞋面纹理，背景简洁。');
    const generateOne = composer.getByRole('button', { name: '生成 1 张' });
    await expect(generateOne).toBeInViewport({ ratio: 1 });
    await expect(generateOne).toBeEnabled();
    await generateOne.hover();
    await expect(generateOne).toHaveCSS('background-color', 'rgb(229, 229, 229)');
    await expect(generateOne).toHaveCSS('color', 'rgb(18, 18, 18)');
    const toolbar = composer.getByRole('group', { name: '编辑工具' });
    const sources = toolbar.getByRole('button', { name: '添加参考', exact: true });
    const presets = toolbar.getByRole('button', { name: '预设提示词' });
    await expect(sources).toBeVisible();
    await expect(presets).toBeVisible();
    await expect(toolbar.getByRole('button', { name: '提示词工具' })).toHaveCount(0);
    const footer = composer.getByRole('group', { name: '生成设置' });
    const modelTrigger = footer.getByRole('button', { name: /生成模型/ });
    const specTrigger = footer.getByRole('button', { name: /画面规格/ });
    await expect(modelTrigger).toContainText('Seedream 5.5');
    await expect.poll(() => modelTrigger.evaluate((button) =>
      [button, ...button.querySelectorAll('*')].map((element) => window.getComputedStyle(element).color),
    )).not.toContain('rgb(169, 155, 255)');
    await modelTrigger.click();
    const models = composer.getByRole('group', { name: '生成模型' });
    const selectedModel = models.getByRole('button', { name: 'Seedream 5.5', exact: true, pressed: true });
    await expect(selectedModel).toHaveCSS('height', '36px');
    await expect(selectedModel).toHaveCSS('border-top-width', '0px');
    await expect(models).toHaveCSS('width', '160px');
    await expect(models).toBeInViewport({ ratio: 1 });
    const [modelBounds, triggerBounds] = await Promise.all([models.boundingBox(), modelTrigger.boundingBox()]);
    const fitsBelow = page.viewportSize().height - triggerBounds.y - triggerBounds.height - 16 >= modelBounds.height;
    await expect(models).toHaveAttribute('data-above', String(!fitsBelow));
    if (width === 1280) await page.screenshot({ path: resolve(artifacts, 'image-models.png') });
    await page.keyboard.press('Escape');
    await expect(modelTrigger).toBeFocused();
    await expect(composer).toBeVisible();
    await modelTrigger.click();
    await models.getByRole('button', { name: 'GPT Image 2', exact: true }).click();
    await expect(modelTrigger).toContainText('GPT Image 2');
    await expect(models).toHaveCount(0);
    await expect(modelTrigger).toBeFocused();
    if (modelsOnly) {
      await page.close();
      console.log(`${width}px: canvas model menu passed`);
      continue;
    }
    await specTrigger.click();
    const settings = composer.getByRole('group', { name: '画面规格', exact: true });
    await expect(settings.getByRole('button', { name: '低', pressed: true })).toBeVisible();
    await expect(settings.getByRole('button', { name: '16:9', exact: true })).toHaveCount(0);
    await settings.getByRole('button', { name: '恢复默认参数' }).click();
    await expect(modelTrigger).toContainText('Seedream 5.5');
    await page.keyboard.press('Escape');
    await expect(footer.getByRole('button', { name: '保存草稿' })).toHaveCount(0);
    await expect(composer.getByRole('button', { name: '展开输入框' })).toHaveCount(0);
    await composer.getByRole('textbox', { name: '提示词' }).focus();
    await page.screenshot({
      path: resolve(artifacts, width === 1280 ? 'desktop.png' : `mobile-${width}.png`),
    });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
      true,
    );
    const preview = await target.boundingBox();
    const panel = await composer.boundingBox();
    const [input, output, tools, writing, parametersRow, close] = await Promise.all([
      target.locator('.react-flow__handle[data-handleid="input"]').boundingBox(),
      target.locator('.react-flow__handle[data-handleid="output"]').boundingBox(),
      toolbar.boundingBox(),
      composer.getByRole('textbox', { name: '提示词' }).boundingBox(),
      modelTrigger.boundingBox(),
      composer.getByRole('button', { name: '关闭画布浮层' }).boundingBox(),
    ]);
    assert(input.x + input.width < preview.x, 'Reference port should sit outside the left edge');
    assert(output.x > preview.x + preview.width, 'Output port should sit outside the right edge');
    await expect(target.locator('.canvas-image-node')).toHaveCSS('outline-style', 'none');
    assert.equal(Math.round(tools.x), Math.round(writing.x), 'Tools and prompt should align');
    assert.equal(Math.round(tools.x), Math.round(parametersRow.x), 'Tools and parameters should align');
    assert(close.y >= panel.y && close.x + close.width < panel.x + panel.width, 'Close should sit inside the composer');
    assert(close.x >= tools.x + tools.width - 1, 'Close should not overlap the tools');
    assert.equal(Math.round((await sources.boundingBox()).y), Math.round(tools.y), 'Material controls should fit on one row');
    assert(
      preview.y + preview.height < panel.y,
      'Editor should leave the selected preview visible',
    );
    await expect(footer.getByRole('button', { name: '创作设置' })).toHaveCount(0);
    await sources.click();
    await page.getByRole('menuitem', { name: '公司素材', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '引用公司素材', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sources).toBeFocused();
    const prompt = composer.getByRole('textbox', { name: '提示词' });
    const mentionList = page.getByRole('listbox', { name: '画布素材' });
    await prompt.fill('保留前文 @找不到');
    await expect(page.getByText('没有匹配的画布素材')).toBeVisible();
    await prompt.press('Escape');
    await expect(mentionList).toHaveCount(0);
    await expect(prompt).toBeFocused();
    await prompt.fill('保留前文，保留后文。');
    await placeCaret(prompt, 4);
    await page.keyboard.insertText('@');
    if (width === 1280) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition', { text: 'fanbu', selectionStart: 5, selectionEnd: 5 });
      await expect(mentionList).toHaveCount(0);
      await cdp.send('Input.insertText', { text: '帆布' });
      await cdp.detach();
    } else {
      await page.keyboard.insertText('帆布');
    }
    await expect(mentionList).toBeInViewport({ ratio: 1 });
    const option = mentionList.getByRole('option', { name: '帆布鞋实拍' });
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.screenshot({ path: resolve(artifacts, `reference-mention-${width}.png`) });
    await prompt.press('Enter');
    if (width === 1280) {
      await expect(page.locator('.canvas-mention-popup').getByRole('alert')).toBeVisible();
      await expect(prompt).toHaveText('保留前文@帆布，保留后文。');
      await prompt.press('Enter');
    }
    await expect(prompt.locator('.canvas-prompt-reference')).toHaveText('图片 1');
    await expect(prompt.locator('.canvas-prompt-reference img')).toBeVisible();
    await expect(prompt).toHaveText('保留前文图片 1，保留后文。');
    await expect(prompt).toBeFocused();
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);
    const assetNode = page.locator('.react-flow__node[data-id="upload:photo"]');
    const assetFrame = assetNode.locator('.canvas-node-media');
    const assetImage = assetFrame.locator('img');
    await expect(assetNode.locator('.canvas-node-meta')).toHaveCount(0);
    await expect(assetImage).toHaveCSS('object-fit', 'contain');
    await expect.poll(() => assetFrame.evaluate((frame) =>
      frame.clientHeight === frame.querySelector('img').clientHeight && frame.clientHeight >= 80,
    )).toBe(true);
    if (width === 1280) await expect(assetFrame).toBeInViewport({ ratio: 0.999 });
    const link = page.locator('.react-flow__edge.canvas-reference-edge');
    await expect(link).toHaveAttribute('aria-label', '参考素材连线');
    await expect(link.locator('.react-flow__edge-text')).toBeHidden();
    await expect(link.locator('.react-flow__edge-path')).toHaveCSS('stroke-width', '1.5px');
    const thumb = composer.getByRole('button', { name: '插入参考 1 标签' });
    const locate = composer.getByRole('button', { name: '定位参考 1' });
    const remove = composer.getByRole('button', { name: '移除参考 1' });
    await page.mouse.move(width - 1, 120);
    await expect(locate).toHaveCSS('opacity', '0');
    await thumb.hover();
    await expect(locate).toHaveCSS('opacity', '1');
    await expect(remove).toHaveCSS('opacity', '1');
    const [thumbBox, locateBox, removeBox] = await Promise.all(
      [thumb, locate, remove].map((item) => item.boundingBox()),
    );
    assert(locateBox.x > thumbBox.x + thumbBox.width / 2);
    assert.equal(locateBox.x, removeBox.x);
    assert(locateBox.y < thumbBox.y + thumbBox.height / 2);
    assert(removeBox.y > thumbBox.y + thumbBox.height / 2);
    await locate.hover();
    await expect(page.getByRole('tooltip', { name: '定位来源' })).toBeVisible();
    if (width === 1280) await page.screenshot({ path: resolve(artifacts, 'reference-actions.png') });
    await prompt.fill('@');
    await expect(mentionList.getByText('已引用', { exact: true })).toBeVisible();
    await mentionList.getByRole('option', { name: /帆布鞋实拍/ }).click();
    await expect(prompt).toHaveText('图片 1');
    assert.equal(writes.filter((item) => item.path === '/creations/d/references').length, 1);
    await page.mouse.move(width - 1, 120);
    await expect(page.getByRole('tooltip', { name: '定位来源' })).toBeHidden();
    await page.screenshot({ path: resolve(artifacts, `reference-${width}.png`) });
    await placeCaret(prompt);
    await page.keyboard.insertText(' 保留主体');
    await expect(prompt).toHaveText('图片 1 保留主体');
    await placeCaret(prompt);
    await thumb.click();
    await expect(prompt).toHaveText('图片 1 保留主体图片 1');
    await prompt.press('Backspace');
    const draftPrompt = '图片 1 保留主体';
    const storedPrompt = '[[ref:ref-photo]] 保留主体';
    await expect(prompt).toHaveText(draftPrompt);
    const closeComposer = composer.getByRole('button', { name: '关闭画布浮层' });
    await closeComposer.click();
    if (width === 1280) {
      await expect(page.getByRole('alert').filter({ hasText: '草稿保存失败' })).toBeVisible();
      await expect(prompt).toHaveText(draftPrompt);
      await closeComposer.click();
    }
    await expect(composer).toHaveCount(0);
    assert.equal(draft.prompt, storedPrompt);
    await reloadTask();
    await target.click();
    await expect(prompt).toHaveText(draftPrompt);
    await specTrigger.click();
    await expect(settings.getByRole('button', { name: '核对生成输入' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await specTrigger.click();
    await settings.getByRole('button', { name: '16:9', exact: true }).click();
    await expect(specTrigger).toContainText('16:9 · 2K');
    await expect(settings).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: resolve(artifacts, `image-specs-${width}.png`) });
    const count = settings.getByRole('group', { name: '生成张数' });
    await count.getByRole('button', { name: '2 张', exact: true }).click();
    await settings.getByRole('button', { name: '恢复默认参数' }).click();
    await expect(count.getByRole('button', { name: '1 张', pressed: true })).toBeVisible();
    await count.getByRole('button', { name: '2 张', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(specTrigger).toBeFocused();
    const generate = composer.getByRole('button', { name: '生成 2 张' });
    await generate.click();
    await expect(composer.getByRole('alert')).toHaveText('当前环境已暂停付费模型调用，请联系管理员恢复生成。');
    await expect(prompt).toHaveText(draftPrompt);
    await generate.click();
    const activity = target.locator('.canvas-node-media').getByRole('status');
    const cancel = target.getByRole('button', { name: '取消任务' });
    const imageResult = page.locator('.react-flow__node[data-id="result:o"]');
    await expect(activity).toHaveText('生成中');
    await expect(generate).toBeDisabled();
    await expect(cancel).toBeVisible();
    await expect(composer.getByText(/排队中|生成中/)).toHaveCount(0);
    await expect(imageResult).toHaveCount(0);
    await page.screenshot({ path: resolve(artifacts, `image-generating-${width}.png`) });
    assert.deepEqual(
      writes.map((w) => w.method),
      ['POST', 'PATCH', 'PATCH', 'POST', 'POST'],
    );
    assert.equal(writes[3].body.expected_version, draft.version);
    assert.equal(draft.parameters.count, 2);
    assert.deepEqual(writes[3], writes[4]);
    await page.keyboard.press('Escape');
    await expect(composer).toHaveCount(0);
    await expect(target).toBeFocused();
    await expect(zoom).toHaveText('45%');
    await reloadTask();
    await expect(activity).toHaveText('生成中');
    await cancel.click();
    await expect(activity).toHaveText('已取消');
    await expect(composer).toHaveCount(0);
    await target.click();
    await generate.click();
    imageStatus = 'generating';
    await expect(activity).toHaveText('生成中');
    await expect(cancel).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(composer).toHaveCount(0);
    imageStatus = 'pending_review';
    await expect(target.getByRole('img', { name: '生成图片' })).toBeVisible();
    await expect(imageResult).toHaveCount(0);
    await expect(activity).toHaveCount(0);
    await target.click();
    await prompt.focus();
    await prompt.evaluate((field) => {
      const last = field.firstElementChild.lastChild;
      document.getSelection().collapse(last, last.textContent.length - 1);
    });
    await presets.click();
    const library = page.getByRole('dialog', { name: '预设提示词' });
    await expect(library.getByText('暂无我的提示词预设')).toBeVisible();
    await expect(library).toBeInViewport({ ratio: 1 });
    const tabs = library.getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await tabs.nth(1).click();
    const search = library.getByRole('searchbox');
    await search.fill('不存在');
    await expect(library.getByText('没有匹配的提示词预设')).toBeVisible();
    await search.fill('柔和侧光');
    await expect(library.getByRole('button', { name: '棚拍柔光', exact: true })).toBeVisible();
    await expect(library.getByRole('button', { name: '稳定运镜', exact: true })).toHaveCount(0);
    await search.clear();
    const results = library.getByRole('tabpanel');
    await expect.poll(() => results.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await results.getByRole('button', { name: '桌面场景' }).scrollIntoViewIfNeeded();
    await expect.poll(() => results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(search).toBeInViewport({ ratio: 1 });
    await results.evaluate((element) => { element.scrollTop = 0; });
    await page.screenshot({ path: resolve(artifacts, `prompt-presets-${width}.png`) });
    await library.getByRole('button', { name: '棚拍柔光', exact: true }).click();
    let detail = page.getByRole('dialog', { name: '棚拍柔光' });
    await expect(detail.getByText('使用柔和侧光。')).toBeVisible();
    assert.equal(recent.length, 0);
    const beforeApply = writes.length;
    await detail.getByRole('button', { name: '使用提示词' }).click();
    const appliedPrompt = '图片 1 保留主 使用柔和侧光。 体';
    await expect(prompt).toHaveText(appliedPrompt);
    await expect(prompt).toBeFocused();
    await expect(prompt.locator('[data-prompt-reference]')).toHaveCount(1);
    assert.equal(writes.length, beforeApply);
    await presets.click();
    await tabs.nth(2).click();
    await expect(library.getByRole('button', { name: '棚拍柔光', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(presets).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(composer).toHaveCount(0);
    assert.equal(draft.prompt, '[[ref:ref-photo]] 保留主 使用柔和侧光。 体');
    if (width === 1280) {
      await target.click();
      await presets.click();
      await library.getByRole('button', { name: '创建提示词预设' }).first().click();
      const form = page.getByRole('dialog', { name: '创建提示词预设' });
      const title = form.getByRole('textbox', { name: '提示词预设名称' });
      const content = form.getByRole('textbox', { name: '提示词内容' });
      await expect(title).toBeFocused();
      await expect(form.getByRole('button', { name: '保存' })).toBeDisabled();
      await title.fill('我的特写');
      await content.fill('自然光下观察鞋面材质。');
      await form.getByRole('button', { name: '保存' }).click();
      await library.getByRole('button', { name: '编辑我的特写' }).click();
      const edit = page.getByRole('dialog', { name: '编辑提示词预设' });
      await edit.getByRole('textbox', { name: '提示词预设名称' }).fill('我的细节');
      await edit.getByRole('button', { name: '保存' }).click();
      await library.getByRole('button', { name: '删除我的细节' }).click();
      await page.getByRole('dialog', { name: '删除提示词预设' })
        .getByRole('button', { name: '删除' }).click();
      await expect(library.getByText('暂无我的提示词预设')).toBeVisible();
      await page.keyboard.press('Escape');
      await prompt.fill('甲'.repeat(6000));
      await presets.click();
      await tabs.nth(1).click();
      await library.getByRole('button', { name: '棚拍柔光', exact: true }).click();
      detail = page.getByRole('dialog', { name: '棚拍柔光' });
      await detail.getByRole('button', { name: '使用提示词' }).click();
      await expect(detail.getByRole('alert')).toContainText('提示词空间不足');
      assert.equal(recent.length, 1);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(prompt).toHaveText('甲'.repeat(6000));
      await prompt.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
      await expect(prompt).toHaveText(appliedPrompt);
      await thumb.hover();
      await locate.click();
      await expect(composer).toHaveCount(0);
      await expect(assetNode).toHaveClass(/canvas-focused/);
      await target.click();
      await thumb.hover();
      await remove.hover();
      await expect(page.getByRole('tooltip', { name: '移除参考' })).toBeVisible();
      await remove.click();
      await expect(thumb).toHaveCount(0);
      await expect(link).toHaveCount(0);
      await expect(composer.getByText('提示词含已移除的引用标签。')).toBeVisible();
      await expect(prompt).toHaveText('已移除的参考 保留主 使用柔和侧光。 体');
    }
    console.log(`${width}px: image node, parameter popovers, save and generation passed.`);
    if (imageOnly) {
      await page.close();
      continue;
    }

    video = true;
    writes.length = 0;
    draft = {
      ...draft,
      purpose: 'video',
      version: 1,
      prompt: '',
      references: [],
      video_parameters: defaultVideo,
    };
    await reloadTask();
    await target.click();
    const videoComposer = page.getByRole('dialog', { name: '视频生成', exact: true });
    await expect(zoom).not.toHaveText('45%');
    const videoToolbar = videoComposer.getByRole('group', { name: '编辑工具' });
    await expect(videoToolbar.getByRole('button', { name: '添加参考', exact: true })).toBeVisible();
    await videoToolbar.getByRole('button', { name: '预设提示词' }).click();
    await tabs.nth(1).click();
    await expect(library.getByRole('button', { name: '稳定运镜', exact: true })).toBeVisible();
    await expect(library.getByRole('button', { name: '棚拍柔光', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    const videoFooter = videoComposer.getByRole('group', { name: '生成设置' });
    const videoSpec = videoFooter.getByRole('button', { name: /^画面规格，/ });
    await expect(videoFooter.getByRole('button', { name: /^生成模型，/ })).toContainText('Seedance 2.0');
    await expect(videoSpec).toContainText('16:9 · 720p · 5s · 1 条');
    await expect(videoFooter.getByRole('button', { name: '生成视频' })).toBeDisabled();
    await expect(videoFooter.getByRole('button', { name: '成片分镜' })).toHaveCount(0);
    await expect(videoFooter.getByRole('button', { name: '保存草稿' })).toHaveCount(0);
    const videoPrompt = videoComposer.getByRole('textbox', { name: '提示词' });
    await videoPrompt.fill('镜头缓慢推进，展示鞋面纹理。');
    const pick = page.getByRole('group', { name: '画布参考' });
    const pickTrigger = videoToolbar.getByRole('button', { name: '画布参考' });
    await pickTrigger.click();
    await expect(pick).toBeInViewport({ ratio: 1 });
    await expect(videoComposer).toBeHidden();
    await expect(assetNode).toHaveClass(/canvas-reference-source/);
    await expect(pick.getByRole('button', { name: '公司素材' })).toHaveCount(0);
    await page.screenshot({ path: resolve(artifacts, `canvas-reference-mode-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(videoPrompt).toHaveText('镜头缓慢推进，展示鞋面纹理。');
    assert.equal(writes.length, 0);
    await pickTrigger.click();
    await assetNode.click();
    await expect(pick).toHaveCount(0);
    await expect(videoComposer.getByRole('button', { name: '插入参考 1 标签' })).toBeVisible();
    await expect(page.locator('.react-flow__edge')).toHaveCount(1);
    await expect(videoPrompt).toHaveText('镜头缓慢推进，展示鞋面纹理。');
    await pickTrigger.click();
    await expect(assetNode.getByText('已引用')).toBeVisible();
    await pick.getByRole('button', { name: '返回节点' }).click();
    assert.equal(writes.filter((item) => item.path === '/creations/d/references').length, 1);
    await videoSpec.click();
    const videoSettings = videoFooter.getByRole('group', { name: '画面规格' });
    await expect(videoSettings.getByRole('button', { name: '核对生成输入' })).toHaveCount(0);
    await videoSettings.getByRole('button', { name: '9:16', exact: true }).click();
    await videoSettings.getByLabel('时长').selectOption('10');
    await page.keyboard.press('Escape');
    await expect(videoSpec).toContainText('9:16 · 720p · 10s · 1 条');
    const generateVideo = videoFooter.getByRole('button', { name: '生成视频' });
    await expect(generateVideo).toBeInViewport({ ratio: 1 });
    const videoPreview = await target.boundingBox();
    const videoPanel = await videoComposer.boundingBox();
    assert(videoPreview.y + videoPreview.height < videoPanel.y);
    if (width !== 320)
      await page.screenshot({
        path: resolve(artifacts, width === 1280 ? 'video-desktop.png' : 'video-mobile.png'),
      });
    await generateVideo.click();
    await expect(videoFooter.getByRole('button', { name: '排队中' })).toBeVisible();
    assert.deepEqual(
      writes.map(({ method, path }) => [method, path]),
      [
        ['POST', '/creations/d/references'],
        ['PATCH', '/creations/d'],
        ['POST', '/creations/d/executions'],
      ],
    );
    assert.equal(writes[1].body.video_parameters.ratio, '9:16');
    assert.equal(writes[1].body.video_parameters.duration, 10);
    assert.equal(writes[2].body.expected_version, draft.version);
    await page.keyboard.press('Escape');
    await expect(zoom).toHaveText('45%');
    await target.click();
    await expect(videoPrompt).toHaveText('镜头缓慢推进，展示鞋面纹理。');
    await videoPrompt.fill('补充商品细节特写。');
    await expect(videoFooter.getByRole('button', { name: '创作设置' })).toHaveCount(0);
    await videoToolbar.getByRole('button', { name: '预设提示词' }).click();
    await tabs.nth(1).click();
    await library.getByRole('button', { name: '稳定运镜', exact: true }).click();
    const beforeVideoPreset = writes.length;
    await page.getByRole('button', { name: '使用提示词' }).click();
    await expect(videoPrompt).toHaveText('补充商品细节特写。 镜头缓慢推进。');
    await expect(videoSpec).toContainText('9:16 · 720p · 10s · 1 条');
    assert.equal(writes.length, beforeVideoPreset);
    await page.keyboard.press('Escape');
    await expect(videoComposer).toHaveCount(0);
    assert.equal(draft.prompt, '补充商品细节特写。 镜头缓慢推进。');
    if (width === 1280) {
      quick = true;
      writes.length = 0;
      draft = {
        ...initialDraft, entry: 'quick', purpose: 'video', video_parameters: defaultVideo,
      };
      await page.evaluate(() => localStorage.setItem('zaowu-studio-entry:studio:user', 'quick'));
      await reloadTask();
      const quickEditor = page.getByRole('region', { name: '快捷创作' });
      await quickEditor.getByRole('textbox', { name: '提示词' }).fill('镜头跟随人物缓慢前进。');
      const quickGenerate = quickEditor.getByRole('button', { name: '生成视频' });
      await expect(quickGenerate).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, 'video-quick.png') });
      await quickGenerate.click();
      const results = page.getByRole('region', { name: '创作结果' });
      await results.getByRole('button', { name: '视频', exact: true }).click();
      await expect(results.getByText('视频 1', { exact: true })).toBeVisible();
      await expect(results.getByText('生成中', { exact: true })).toBeVisible();
      videoReady = true;
      await results.getByRole('button', { name: '查看 验证视频.mp4' }).click();
      const player = page.getByRole('dialog', { name: '验证视频.mp4' }).locator('video');
      await expect(player).toHaveAttribute('controls', '');
      await expect(player).toHaveAttribute('src', /\/results\/o\/preview/);
      assert.deepEqual(writes.map(({ method }) => method), ['PATCH', 'POST']);
      assert.equal(writes[1].body.expected_version, draft.version);
    }
    await page.close();
    console.log(
      `${width}px: canvas image and video generation passed${quick ? ', including quick video playback' : ''}.`,
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
