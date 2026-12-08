const icons = {
  list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  zap: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
  nodes: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M6.5 10v7.5H14"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  bag: '<rect x="4" y="7" width="16" height="14" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  gallery: '<rect x="7" y="3" width="14" height="14" rx="2"/><path d="M3 7v12a2 2 0 0 0 2 2h12m-9-7 4-4 3 3 2-2 4 4"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9"/>',
  shield: '<path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  'arrow-left': '<path d="M20 12H5m6 6-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  play: '<path d="m8 5 12 7-12 7V5Z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a6 6 0 0 1-7.9 7.9l-6.2 6.2a2.1 2.1 0 1 1-3-3l6.2-6.2a6 6 0 0 1 7.9-7.9Z"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  text: '<path d="M4 7V4h16v3m-8-3v16m-4 0h8"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6m18 0v6h-6M3 9V3h6"/>',
  crop: '<path d="M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13"/>',
  eraser: '<path d="m7 21-4-4a2 2 0 0 1 0-3l9-10a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-8 8m-6 0h14M7 10l8 8"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5"/>',
};

function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}

for (const element of document.querySelectorAll('[data-icon]')) {
  element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
}

const assets = '../../../prototype/assets/';
const samples = '../../../apps/web/src/features/templates/samples/';
const photos = {
  product: `${assets}sneaker-white.jpg`,
  studio: `${assets}sneaker-studio.jpg`,
  pair: `${assets}sneaker-pair.jpg`,
  floating: `${samples}floating-sneaker.jpg`,
  focus: `${samples}whole-to-detail.jpg`,
};

const cases = [
  { id: 'main', type: 'image', template: '商品主图', name: '奶白跑鞋 · 简洁棚拍', image: photos.studio, ratio: '1:1', text: '以本任务商品实拍为主体，保留鞋型、材质、鞋底纹路和颜色。\n\n采用干净的中性背景与柔和侧光，鞋身以 45° 角完整呈现，突出真实轮廓和表面纹理。保持足够留白，画面内仅展示当前商品。' },
  { id: 'floating', type: 'image', template: '详情卖点图', name: '悬浮构图 · 跑鞋卖点图', image: photos.floating, ratio: '1:1', text: '以当前 SKU 的商品实拍为主体，保持鞋型、配色、鞋面和鞋底纹路与实拍一致。\n\n用斜向悬浮构图表现鞋身轮廓。背景使用中性低饱和色，侧光与落影形成层次。留出干净区域展示一条已确认的卖点，未确认的数据留待补充。' },
  { id: 'evidence', type: 'image', template: '卖点证据图', name: '鞋面纹理 · 细节证据图', image: photos.focus, position: 'center 63%', ratio: '1:1', text: '基于当前商品实拍制作细节证据图。局部放大已确认的织物纹理、走线和结构，并保留一张全貌作为方位参照。\n\n证据文字使用当前 SKU 已确认资料，测试数据、对比依据和认证信息由运营补充。' },
  { id: 'spec', type: 'image', template: '规格说明图', name: '双角度对照 · 规格说明图', image: photos.pair, ratio: '1:1', text: '在干净背景下分别展示商品正面和侧面，统一对齐与比例。\n\n为真实尺寸、材质和规格预留标注区域，使用当前任务确认过的信息。确保阅读顺序清晰，保留足够的文字留白。' },
  { id: 'problem', type: 'video', template: '痛点演示', name: '通勤场景 · 痛点演示', image: photos.studio, ratio: '9:16', text: '使用已确认的商品实拍制作一条通勤场景视频。\n\n0–2 秒呈现出门通勤的场景与需求；2–5 秒展示拿起或穿上商品的动作；5–8 秒给出上脚细节与商品收尾。口播仅使用已确认卖点，保持商品外观一致。' },
  { id: 'scene', type: 'video', template: '场景种草', name: '晨间出门 · 场景种草', image: photos.pair, ratio: '9:16', text: '以轻松自然的生活镜头展示当前商品。开场给出晨间布置，中段用近景展示穿搭与鞋面细节，结尾用完整商品镜头收束。\n\n采用自然光与连贯运镜，文案留给当前任务中已确认的卖点。' },
  { id: 'motion', type: 'video', template: '商品展示', name: '从全貌到细节 · 商品展示', image: photos.studio, ratio: '9:16', text: '使用当前商品实拍，制作 8 秒竖屏商品展示视频。\n\n0–2 秒以商品全貌定场；2–5 秒缓慢推进至鞋面和鞋底细节；5–8 秒回到完整的商品画面。保留真实外观与配色，在结束画面为确认后的商品名称留白。' },
];

const labels = { main: '商品主图', detail: '详情素材', video: '带货视频' };
const tools = {
  image: [
    { name: '提示词反推', icon: 'text', detail: '提取构图、光线和背景', writes: 'prompt' },
    { name: '变清晰', icon: 'expand', detail: '提升分辨率，预览前后差异' },
    { name: '去背景', icon: 'crop', detail: '提取商品主体，输出透明图' },
    { name: '消除笔', icon: 'eraser', detail: '涂抹标记要移除的区域' },
  ],
  video: [
    { name: '提示词反推', icon: 'text', detail: '拆解镜头、时序与运镜', writes: 'prompt' },
    { name: '视频复刻', icon: 'copy', detail: '保留镜头节奏，替换商品素材', writes: 'prompt' },
    { name: '变清晰', icon: 'expand', detail: '调整输出清晰度，保存新版本' },
  ],
};

const promptField = document.querySelector('#prompt');
const drawer = document.querySelector('#drawer');
const decision = document.querySelector('#decision');
const toast = document.querySelector('#toast');
const undoButton = document.querySelector('#undo');
const generate = document.querySelector('#generate');
const resultsContent = document.querySelector('#results-content');
const initialDraft = () => ({ text: '', source: '', attachments: [{ id: 'real', image: photos.product, label: '商品实拍 · 正侧面' }], results: [] });
const drafts = { main: initialDraft(), detail: initialDraft(), video: initialDraft() };
let purpose = 'detail';
let galleryType = 'all';
let query = '';
let drawerTrigger;
let timers = 0;
let undoAction;
let activeToolType = 'image';
let chosenResults = new Set();

const draft = () => drafts[purpose];
const media = () => purpose === 'video' ? 'video' : 'image';
const escapeText = (text) => String(text).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function tell(message, revert) {
  window.clearTimeout(timers);
  undoAction = revert;
  document.querySelector('#toast-text').textContent = message;
  undoButton.hidden = !revert;
  toast.hidden = false;
  timers = window.setTimeout(() => { toast.hidden = true; }, revert ? 10000 : 3500);
}

undoButton.addEventListener('click', () => {
  undoAction?.();
  tell('已撤销');
  promptField.focus();
});

function updateEditorState() {
  const source = document.querySelector('#source-name');
  source.hidden = !draft().source;
  source.textContent = draft().source;
  generate.disabled = !draft().text.trim();
  const status = document.querySelector('#draft-state');
  status.toggleAttribute('data-active', !generate.disabled);
  status.innerHTML = `<span></span>${generate.disabled ? '待生成' : '草稿已就绪'}`;
}

promptField.addEventListener('input', () => {
  draft().text = promptField.value;
  updateEditorState();
});

function renderAttachments() {
  document.querySelector('#attachments').innerHTML = draft().attachments.map((item) =>
    `<span class="attachment"><img src="${item.image}" alt=""><span class="attachment-label">${escapeText(item.label)}</span><button type="button" class="icon-button" data-remove="${item.id}" title="移除素材" aria-label="移除${escapeText(item.label)}">${icon('close')}</button></span>`
  ).join('');
}

function caseCard(item) {
  const video = item.type === 'video';
  return `<button type="button" class="case-card" data-case="${item.id}">
    <span class="cover"${item.position ? ` style="--position:${item.position}"` : ''}>
      <img src="${item.image}" alt=""><span class="tag">${icon(video ? 'play' : 'image')}${video ? '视频' : '图片'}</span>
      ${video ? '<span class="duration">00:08</span>' : ''}
    </span>
    <span class="card-info"><span><span class="card-title">${item.name}</span><span class="card-meta">${item.template} · ${item.ratio}</span></span>${icon('chevron')}</span>
  </button>`;
}

function renderResults() {
  const { results } = draft();
  document.querySelector('#count').textContent = results.length;
  document.querySelector('#compare').disabled = chosenResults.size < 2;
  document.querySelector('#download').disabled = chosenResults.size === 0;
  if (results.length) {
    resultsContent.innerHTML = `<div class="cards">${results.map((item, index) =>
      `<article class="case-card result-card"><span class="cover"><img src="${item.image}" alt="${escapeText(item.name)}"><span class="tag">待选版</span></span>
      <div class="card-info"><span><span class="card-title">${escapeText(item.name)}</span><label class="card-meta"><input type="checkbox" data-select="${index}" ${chosenResults.has(index) ? 'checked' : ''}> 选择结果</label></span>
      <button class="icon-button" type="button" data-result-tool="${index}" aria-label="处理${escapeText(item.name)}" title="使用工具">${icon('wrench')}</button></div></article>`
    ).join('')}</div>`;
    return;
  }
  const recommended = purpose === 'video' ? ['motion', 'problem', 'scene'] : ['floating', 'evidence', 'motion'];
  resultsContent.innerHTML = `<div class="recommend-head"><div class="recommend-caption"><h3>精选案例</h3><span>按当前任务推荐</span></div>
    <button type="button" class="button text" data-gallery>查看全部${icon('arrow-right')}</button></div>
    <div class="cards">${recommended.map((id) => caseCard(cases.find((item) => item.id === id))).join('')}</div>`;
}

function renderEditor() {
  promptField.value = draft().text;
  for (const button of document.querySelectorAll('[data-purpose]')) {
    button.setAttribute('aria-pressed', button.dataset.purpose === purpose);
  }
  const video = media() === 'video';
  document.querySelector('#medium').innerHTML = `${icon(video ? 'video' : 'image')}${video ? '视频' : '图片'}生成`;
  document.querySelector('#model').textContent = video ? 'Seedance 2.0' : 'Seedream 5.5';
  document.querySelector('#specs').innerHTML = video ? '9:16 <i></i> 720p <i></i> 8 秒' : '1:1 <i></i> 2K <i></i> 1 张';
  generate.lastElementChild.textContent = video ? '生成视频' : '生成图片';
  document.querySelector('#presets').innerHTML = cases.filter((item) =>
    video ? item.type === 'video' : item.type === 'image' && (purpose === 'main' ? item.id === 'main' : item.id !== 'main')
  ).map((item) => `<button class="preset" type="button" data-preset="${item.id}"><span aria-hidden="true">/</span>${item.template}</button>`).join('');
  renderAttachments();
  updateEditorState();
  renderResults();
}

function setPurpose(value) {
  purpose = value;
  chosenResults.clear();
  renderEditor();
}

function drawerView(title, body, footer = '', back = '', compact = false) {
  drawer.classList.toggle('drawer-compact', compact);
  drawer.innerHTML = `<header class="drawer-head"><div class="drawer-title">
    ${back ? `<button type="button" class="icon-button" data-${back} aria-label="返回" title="返回">${icon('arrow-left')}</button>` : ''}
    <h2 id="drawer-title" tabindex="-1">${title}</h2></div>
    <button type="button" class="icon-button" data-close aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="drawer-body">${body}</div>${footer ? `<footer class="drawer-footer">${footer}</footer>` : ''}`;
  if (!drawer.open) {
    drawerTrigger = document.activeElement;
    drawer.showModal();
  }
  drawer.querySelector('h2').focus();
}

drawer.addEventListener('click', (event) => {
  if (event.target === drawer && event.clientX < drawer.getBoundingClientRect().left) drawer.close();
});
drawer.addEventListener('close', () => {
  if (drawerTrigger?.isConnected) drawerTrigger.focus();
});

function filters(values, selected, group) {
  return `<div class="filters" aria-label="媒体类型">${values.map(([value, label]) =>
    `<button class="filter" type="button" data-${group}="${value}" aria-pressed="${value === selected}">${label}</button>`
  ).join('')}</div>`;
}

function openGallery(reset = true) {
  if (reset) {
    galleryType = media();
    query = '';
  }
  drawerView('精选案例', `<div class="library-bar">${filters([
    ['all', '全部'], ['image', '图片'], ['video', '视频'],
  ], galleryType, 'gallery-filter')}<label class="search">${icon('search')}<input id="search" type="search" placeholder="搜索名称或用途" aria-label="搜索案例" value="${escapeText(query)}"></label></div>
    <p class="library-caption" id="library-caption"></p><div id="library-results"></div>`);
  renderLibrary();
}

function renderLibrary() {
  const list = cases.filter((item) => (galleryType === 'all' || item.type === galleryType) &&
    `${item.name} ${item.template}`.includes(query.trim()));
  drawer.querySelector('#library-caption').textContent = `当前用途 · ${labels[purpose]}　／　${list.length} 个案例`;
  drawer.querySelector('#library-results').innerHTML = list.length
    ? `<div class="cards">${list.map(caseCard).join('')}</div>`
    : '<div class="empty-library">没有匹配的案例 <button type="button" class="button text" data-clear-search>清除筛选</button></div>';
}

function openCase(item) {
  const video = item.type === 'video';
  const matching = item.type === media();
  const visual = video
    ? `<video class="detail-visual" src="shoe-sample.mp4" poster="${item.image}" controls preload="metadata" playsinline aria-label="${item.name}"></video>`
    : `<img class="detail-visual" src="${item.image}" alt="${item.name}">`;
  drawerView(item.name, `<div class="detail"><div>${visual}</div><div class="detail-copy">
    <div class="meta-row"><span class="meta-pill">${video ? '视频样片' : '图片案例'}</span><span class="meta-pill">${item.ratio}</span>${video ? '<span class="meta-pill">8 秒</span>' : ''}<span class="meta-pill">${item.template}</span></div>
    <h3>模板提示词</h3><div class="prompt-copy">${escapeText(item.text)}</div>
    <p class="detail-note">提示词将写入「${video ? labels.video : matching ? labels[purpose] : labels.detail}」的草稿。</p></div></div>`,
  `<button class="button quiet" type="button" data-reference="${item.id}" ${video && !matching ? 'disabled' : ''}>${icon('plus')}添加为参考</button>
    <button class="button primary" type="button" data-import="${item.id}">${icon('arrow-right')}${matching ? '导入提示词' : `切换到${video ? '带货视频' : '详情素材'}并导入`}</button>`, 'back-gallery');
}

function applyPrompt(text, source, nextPurpose = purpose) {
  const target = drafts[nextPurpose];
  const previous = { text: target.text, source: target.source };
  const finish = (mode) => {
    target.text = mode === 'append' ? `${target.text.trimEnd()}\n\n${text}` : text;
    target.source = source;
    if (decision.open) decision.close();
    if (drawer.open) drawer.close();
    setPurpose(nextPurpose);
    window.requestAnimationFrame(() => promptField.focus());
    tell(`已导入 · ${source}`, () => {
      Object.assign(target, previous);
      if (purpose === nextPurpose) renderEditor();
    });
  };
  if (!target.text.trim()) {
    finish('replace');
    return;
  }
  showDecision('已有提示词', '选择将这段提示词加入正文末尾，或替换当前正文。', [
    ['取消', 'quiet', () => decision.close()],
    ['追加', 'quiet', () => finish('append')],
    ['替换正文', 'primary', () => finish('replace')],
  ]);
}

function showDecision(title, text, actions) {
  decision.innerHTML = `<h2 id="decision-title">${title}</h2><p>${text}</p><div class="decision-actions"></div>`;
  for (const [label, style, action] of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `button ${style}`;
    button.textContent = label;
    button.addEventListener('click', action);
    decision.querySelector('.decision-actions').append(button);
  }
  decision.showModal();
}

function openTools(type = media()) {
  activeToolType = type;
  drawerView('快捷工具', `<div class="library-bar">${filters([
    ['image', '图片工具'], ['video', '视频工具'],
  ], type, 'tool-filter')}</div><div class="tools">${tools[type].map((item, index) =>
    `<button type="button" class="tool" data-tool="${index}"><span class="tool-icon">${icon(item.icon)}</span>
    <span><strong>${item.name}</strong><small>${item.detail}</small></span>${icon('chevron')}</button>`
  ).join('')}</div>`, '', '', true);
}

function openTool(index, result) {
  const tool = tools[activeToolType][index];
  const video = activeToolType === 'video';
  const sample = video ? photos.focus : result?.image ?? draft().attachments[0]?.image ?? photos.product;
  const preview = video
    ? `<video class="tool-image" src="shoe-sample.mp4" poster="${sample}" controls preload="metadata" playsinline aria-label="样片"></video>`
    : `<img class="tool-image" src="${sample}" alt="选中素材">`;
  drawerView(tool.name, `<div class="tool-step"><h3>选择素材</h3><div class="tool-selection">${preview}<div>
    <label class="select-material"><input type="radio" name="tool-material" checked>${video ? '商品展示 · 样片' : escapeText(result?.name ?? '商品实拍 · 正侧面')}</label>
    <p class="detail-note">${escapeText(tool.detail)}</p></div></div></div>`,
  `<button type="button" class="button primary" data-tool-preview="${index}">${icon(tool.icon)}${tool.writes ? '查看建议' : '查看处理预览'}</button>`, 'back-tools', true);
}

function showToolPreview(index) {
  const tool = tools[activeToolType][index];
  const video = activeToolType === 'video';
  const suggestion = video ? cases.find((item) => item.id === 'motion').text : cases.find((item) => item.id === 'main').text;
  const preview = tool.writes
    ? `<h3>提示词建议</h3><div class="prompt-copy">${escapeText(suggestion)}</div>`
    : `<div class="tool-selection"><div><p class="library-caption">处理前</p><img class="tool-image" src="${photos.product}" alt="处理前示意"></div><div><p class="library-caption">处理后 · 设计示意</p><img class="tool-image" src="${photos.studio}" alt="处理后示意"></div></div>`;
  drawerView(tool.name, `<div class="tool-step">${preview}</div>`,
    tool.writes ? `<button type="button" class="button primary" data-tool-apply="${index}">${icon('arrow-right')}导入提示词</button>`
      : `<button type="button" class="button primary" data-tool-save="${index}">${icon('check')}保存为新版本</button>`, `tool="${index}"`, true);
}

function addAttachment(image, label, id) {
  if (!draft().attachments.some((item) => item.id === id)) {
    draft().attachments.push({ image, label, id });
    renderAttachments();
  }
  if (drawer.open) drawer.close();
  tell('已添加参考素材');
}

function openAdd() {
  drawerView('添加素材', `<div class="tools">
    <button class="tool" type="button" data-product-reference><span class="tool-icon">${icon('image')}</span><strong>选择商品实拍</strong></button>
    <button class="tool" type="button" data-gallery><span class="tool-icon">${icon('gallery')}</span><strong>添加案例参考</strong></button>
    <label class="tool file-picker"><span class="tool-icon">${icon('upload')}</span><strong>本地上传</strong><input type="file" accept="image/*" id="file-upload"></label></div>`);
}

function showResultOptions(index) {
  activeToolType = media();
  drawerView('处理创作结果', `<div class="tools">${tools[activeToolType].map((item, toolIndex) =>
    `<button type="button" class="tool" data-tool="${toolIndex}" data-result-index="${index}">${icon(item.icon)}<strong>${item.name}</strong></button>`
  ).join('')}</div>`);
}

document.addEventListener('input', (event) => {
  if (event.target.id !== 'search') return;
  query = event.target.value;
  renderLibrary();
});

document.addEventListener('change', (event) => {
  const target = event.target;
  if (target.matches('[data-select]')) {
    const index = Number(target.dataset.select);
    if (target.checked) chosenResults.add(index);
    else chosenResults.delete(index);
    renderResults();
  }
  const file = target.id === 'file-upload' ? target.files[0] : undefined;
  if (file) addAttachment(URL.createObjectURL(file), file.name, `upload-${Date.now()}`);
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const d = button.dataset;
  if ('home' in d) { window.scrollTo(0, 0); return; }
  if (d.purpose) { setPurpose(d.purpose); return; }
  if ('gallery' in d) { openGallery(); return; }
  if ('tools' in d) { openTools(); return; }
  if ('backGallery' in d) { openGallery(false); return; }
  if ('backTools' in d) { openTools(activeToolType); return; }
  if ('close' in d) { drawer.close(); return; }
  if ('clearSearch' in d) { galleryType = 'all'; query = ''; openGallery(false); return; }
  if (d.galleryFilter) { galleryType = d.galleryFilter; openGallery(false); return; }
  if (d.toolFilter) { openTools(d.toolFilter); return; }
  if ('add' in d) { openAdd(); return; }
  if ('productReference' in d) { addAttachment(photos.product, '商品实拍 · 正侧面', 'real'); return; }
  if (d.remove) {
    draft().attachments = draft().attachments.filter((item) => item.id !== d.remove);
    renderAttachments();
    return;
  }
  if (d.case || d.preset || d.import || d.reference) {
    const item = cases.find((entry) => entry.id === (d.case || d.preset || d.import || d.reference));
    if (d.case) { openCase(item); return; }
    if (d.reference) { addAttachment(item.image, `案例参考 · ${item.name}`, item.id); return; }
    const destination = item.type === media() ? purpose : item.type === 'video' ? 'video' : 'detail';
    applyPrompt(item.text, d.preset ? item.template : item.name, destination);
    return;
  }
  if (d.resultTool !== undefined) { showResultOptions(Number(d.resultTool)); return; }
  if (d.tool !== undefined) { openTool(Number(d.tool), draft().results[Number(d.resultIndex)]); return; }
  if (d.toolPreview !== undefined) { showToolPreview(Number(d.toolPreview)); return; }
  if (d.toolApply !== undefined) {
    const video = activeToolType === 'video';
    const sample = cases.find((item) => item.id === (video ? 'motion' : 'main'));
    applyPrompt(sample.text, tools[activeToolType][Number(d.toolApply)].name, video ? 'video' : purpose);
    return;
  }
  if (d.toolSave !== undefined) {
    draft().results.unshift({ name: `${tools[activeToolType][Number(d.toolSave)].name} · 设计示意`, image: photos.studio });
    drawer.close();
    chosenResults.clear();
    renderResults();
    tell('已保存新版本');
    return;
  }
  if (button === generate) {
    const sample = cases.find((item) => item.id === (purpose === 'video' ? 'motion' : purpose === 'main' ? 'main' : 'floating'));
    draft().results.unshift({ name: `${labels[purpose]} · 样例 ${draft().results.length + 1}`, image: sample.image, video: sample.type === 'video' });
    chosenResults.clear();
    renderResults();
    tell('已添加样例结果');
    return;
  }
  if ('review' in d) {
    drawerView('交付与送审', `<p class="detail-note">轻量跑鞋 · SHOE-023　／　当前用途共有 ${draft().results.length} 个样例结果。</p>`);
    return;
  }
  if (button.id === 'compare') {
    drawerView('结果对比', `<div class="tool-selection">${[...chosenResults].map((index) => {
      const item = draft().results[index];
      return `<div><img class="tool-image" src="${item.image}" alt="${escapeText(item.name)}"><p class="detail-note">${escapeText(item.name)}</p></div>`;
    }).join('')}</div>`);
  }
  if (button.id === 'download') {
    for (const index of chosenResults) {
      const target = draft().results[index];
      const link = document.createElement('a');
      link.href = target.video ? 'shoe-sample.mp4' : target.image;
      link.download = '';
      link.click();
    }
  }
});

renderEditor();
