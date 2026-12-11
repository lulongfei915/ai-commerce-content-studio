const main = document.querySelector('#main');
const modal = document.querySelector('#modal');
const navigation = document.querySelector('#navigation');

const icons = {
  list: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  bolt: '<path d="m13 2-8 12h6l-1 8 9-12h-6z"/>',
  expert: '<path d="M3.5 5.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-4.5 3v-3.3a2 2 0 0 1-1-1.7z"/><circle cx="12" cy="8.4" r="2"/><path d="M8.1 14.5a4.25 4.25 0 0 1 7.8 0"/>',
  sparkle: '<path d="M10 2c0 5-3 8-8 8 5 0 8 3 8 8 0-5 3-8 8-8-5 0-8-3-8-8ZM19 14v7m-3.5-3.5h7"/>',
  canvas: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4H6v4m6-4h6v4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  bag: '<path d="M4 8h16l1 13H3L4 8ZM8 8V6a4 4 0 0 1 8 0v2"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 8 5 4-5 4z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 16-5-5L5 21"/>',
  shield: '<path d="M12 22c5-2 8-5 8-11V5l-8-3-8 3v6c0 6 3 9 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  box: '<path d="m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5m-9 5v10"/>',
  sliders: '<path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  scan: '<path d="M8 3H3v5m13-5h5v5m0 8v5h-5m-8 0H3v-5M7 12h10"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  link: '<path d="m10 13 4-4m-1 8-2 2a4 4 0 0 1-6-6l3-3a4 4 0 0 1 6 0m-3-3 2-2a4 4 0 0 1 6 6l-3 3a4 4 0 0 1-6 0"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
};
const icon = (name) => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">' + icons[name] + '</svg>';
const safe = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const no = (index) => String(index + 1).padStart(2, '0');
const btn = (action, label, css = '', symbol = '', attrs = '') =>
  '<button type="button" data-action="' + action + '" class="' + css + '" ' + attrs + '>' +
    (symbol ? icon(symbol) : '') + label + '</button>';
const img = (src, alt = '') => '<img src="' + safe(src) + '" alt="' + safe(alt) + '">';
const chosen = (value, selected) => value === selected ? ' selected' : '';

const product = '商用不锈钢蒸笼';
const task = '商用蒸笼上新';
const sku = 'ZL-05';
let selectedTask = false;
const sampleRefs = [
  { src: 'assets/reference-cover.jpg', name: '主视觉.jpg' },
  { src: 'assets/reference-benefit.jpg', name: '卖点展示.jpg' },
  { src: 'assets/reference-detail.jpg', name: '蒸片细节.jpg' },
];
const sampleLong = { src: 'assets/reference-long.jpg', name: '长图示例.jpg', long: true };
const sources = [
  { src: 'assets/whole.jpg', name: '五层整塔', filename: '五层整塔.jpg' },
  { src: 'assets/tray.jpg', name: '蜂窝蒸片', filename: '蜂窝蒸片.jpg' },
];
const singleTypes = ['白底图', '规格图', '卖点图', '场景图', '细节图', '对比图'];
const setTypes = ['1:1 主图套图', '详情页套图'];
const sampleVideo = { src: 'assets/video-reference.mp4', name: '商品棚拍运镜示例.mp4' };
const videoTypes = ['单条视频', '多条视频'];
const mediaLabels = { image: '图片', video: '视频' };
const videoNeed = '用三个镜头展示开盖、叠放和蒸片细节，保留厨房环境音。';
const initialVideo = '使用商品实拍保持真实外观。由整塔全景过渡到把手近景，结尾回到完整商品。';
const original = '生成一张商用不锈钢蒸笼的卖点图，突出五层叠放结构。主体居中，背景简洁。保留蒸笼层数、锅盖形态和深蓝侧把手。';
const defaultSingle = '突出五层叠放和深蓝侧把手，浅暖灰背景，标题留在左上。';
const defaultSet = '保留首屏构图、卖点顺序和特写节奏，统一用暖灰背景。';
const state = {
  media: 'image', mode: 'needs', type: '卖点图', platform: '国内电商', need: defaultSingle,
  refs: [], result: null, editing: 0, loading: false, error: '',
  quick: { image: original, video: initialVideo }, quickBindings: { image: [], video: [] },
  work: {},
  batchAspect: '3:4', batchSnapshot: null, batchScope: '详情素材',
  dialog: '', modalTrigger: null,
};
let generationId = 0;
function destination() {
  if (state.result?.from.media === 'video') return '带货视频';
  if (state.result?.from.type === '1:1 主图套图' || !isSet(state.result?.from.type ?? state.type)) return '主图';
  return '详情素材';
}
function isSet(type = state.type) { return setTypes.includes(type) || type === '多条视频'; }
function formatToken(number) { return '@图' + number; }
function referencesFor(prompt) {
  return [...new Set(Array.from(prompt.matchAll(/@图(\d+)/g), ([, number]) => Number(number)))];
}
function singlePrompt(type, need, platform, fact) {
  const start = {
    白底图: '商品直立居中，四周留白，纯白无缝背景，保留淡接触阴影。画面只呈现商品本身。',
    规格图: '整塔置于右侧，左侧留出规格排版区。规格区仅显示已确认的数据「' + fact + '」。',
    卖点图: '用轻微侧偏的正面机位完整呈现整塔，突出层间叠合、银灰笼身与深蓝侧把手。背景使用浅暖灰，左前方柔光保留自然金属高光。',
    场景图: '置于干净的厨房金属台面，以自然柔光拍摄，环境保持整洁，货品清晰。',
    细节图: '中近景对准把手和相邻卷边，保留真实的金属纹理、接缝和安装片。',
    对比图: '左右同尺度展示已确认的对比项「' + fact + '」，光线和视角一致，只排版有依据的差异。',
  }[type];
  let output = '生成一张 1:1 商用不锈钢蒸笼' + type + '。以 @图1 为商品外观参考，保持五层带盖结构、真实金属比例与深蓝侧把手。\n\n' + start;
  if (type === '卖点图') output += '\n\n画面左上仅放标题「' + (platform === '跨境电商' ? 'Five-Tier Steamer' : '五层叠放') + '」，留足边距。';
  if (need.trim()) output += '\n\n补充要求：' + need.trim();
  return output + '\n\n避免加入未确认的数值、认证、促销文案或其他品牌标识。';
}
function makeResult() {
  const from = {
    media: state.media, mode: state.mode, type: state.type, platform: state.platform,
    need: state.need, fact: state.fact ?? '',
    refs: state.mode === 'reference' ? state.refs.map((ref) => ref.src).join('|') : '',
  };
  if (state.media === 'video') {
    const directions = [
      ['产品演示', '0–2 秒，镜头从整塔正面缓慢推近。2–6 秒，手握提手平稳开盖，近景呈现笼口与蒸片。6–10 秒，切到侧前方展示五层叠合，镜头停在完整商品。'],
      ['使用场景', '0–3 秒，在干净厨房台面上展示整塔。3–7 秒，双手握侧把手将单层轻放在整塔上。7–10 秒，回到稳定的中景，完整呈现商品。'],
      ['结构细节', '0–3 秒，低角度扫过深蓝把手和相邻卷边。3–7 秒，从俯视角度展示蜂窝蒸片。7–10 秒，缓慢拉远，保留完整商品。'],
    ];
    const adapted = state.mode === 'reference';
    const items = directions.slice(0, isSet() ? directions.length : 1).map(([title, shots]) => ({
      title, source: '竖版 9:16 · 10 秒', text: '生成一条 9:16、10 秒的商用蒸笼视频。以 @图1 为商品外观参考，保留五层结构和深蓝把手。\n\n' +
        (adapted ? '沿用参考的运镜节奏：先以全景交代主体，再推进到结构特写，最后停在完整商品。画面主体、道具和文字使用当前商品的资料。\n\n' : '') +
        shots + '\n\n使用柔和自然光和真实厨房环境音，保留金属接触声，省略品牌标识和未经确认的性能承诺。' +
        (state.need.trim() ? '\n\n' + (adapted ? '适配要求：' : '补充要求：') + state.need.trim() : ''),
    }));
    return { from, items };
  }
  if (!isSet()) {
    const prompt = singlePrompt(state.type, state.need, state.platform, state.fact ?? '');
    const layout = state.mode === 'reference' ? '构图参考已选样图的主次关系，文案与商品特征使用当前商品资料。\n\n' : '';
    return { from, items: [{ title: state.type, text: layout + prompt }] };
  }
  const count = state.mode === 'reference' && !state.refs.some((ref) => ref.long) ? state.refs.length : 3;
  const ratio = state.type === setTypes[0] ? '1:1' : '3:4';
  const titles = ['首屏主视觉', '五层叠放卖点', '蜂窝蒸片细节', '把手结构细节'];
  const bodies = [
    '带盖整塔置于画面中部偏左，单层蒸片斜靠右前方，底部保留接触阴影。近正面的低机位交代层数和深蓝侧把手。左前上方柔光勾亮金属轮廓，背景为低反光暖灰。左上留出标题区，仅排版「商用不锈钢蒸笼」。',
    '使用 @图1 锁定带盖整塔造型。采用略高机位交代五层结构，完整呈现深蓝把手和圆润卷边。留出单行标题区，仅排版「五层叠放」。',
    '使用 @图2 锁定蜂窝蒸片的原始分区、开孔与卷边。以俯视近景拍摄，重点呈现孔洞、银灰金属和真实细节，仅排版「蜂窝蒸片」。',
    '使用 @图1 核对深蓝把手和金属安装片。侧前方近拍把手及上下层接缝，灯光以轮廓清晰为准，仅排版「深蓝侧把手」。',
  ];
  const items = Array.from({ length: count }, (_, i) => {
    const index = Math.min(i, titles.length - 1);
    const sourceLabel = state.refs.some((ref) => ref.long) ? '长图区块 ' + (i + 1) : '参考 ' + (i + 1);
    const text = '生成一张 ' + ratio + (ratio === '1:1' ? ' 方形' : ' 竖版') +
      '商用蒸笼商品图。' + (index === 0 ? '以 @图1 的五层整塔与 @图2 的蜂窝蒸片为主体。' : '') +
      '\n\n' + bodies[index] +
      (state.need.trim() ? '\n\n补充要求：' + state.need.trim() : '') +
      '\n\n保留商品真实结构与材质，省略未经确认的参数、原参考品牌标识和促销承诺。';
    return { title: i < titles.length ? titles[index] : '细节补充 ' + (i + 1), source: state.mode === 'reference' ? sourceLabel : '', text };
  });
  return { from, items };
}
function configField(label, id, content) {
  return '<div class="field"><label for="' + id + '">' + label + '</label>' + content + '</div>';
}
function inputSelect(id, values, selected) {
  return '<select id="' + id + '">' + values.map((item) => '<option' + chosen(item, selected) + '>' + item + '</option>').join('') + '</select>';
}
function artwork(tile, index) {
  const button = (action, label, symbol, disabled = false) =>
    btn(action, '', 'tiny ghost', symbol, 'data-index="' + index + '" aria-label="' + label + '"' + (disabled ? ' disabled' : ''));
  return '<div class="tile">' +
    btn('preview-ref', img(tile.src, tile.name), 'thumb', '', 'data-index="' + index + '" aria-label="预览' + safe(tile.name) + '"') +
    '<b>' + no(index) + '</b><span class="tile-label">' + safe(tile.name) + '</span><div class="ref-tools">' +
    button('ref-up', '第 ' + (index + 1) + ' 张参考提前', 'left', index === 0) +
    button('ref-down', '第 ' + (index + 1) + ' 张参考延后', 'right', index === state.refs.length - 1) +
    button('remove-ref', '移除第 ' + (index + 1) + ' 张参考', 'close') + '</div></div>';
}
function videoReferenceField() {
  const [ref] = state.refs;
  return '<div class="field video-reference"><div class="section-label"><strong class="label">参考视频 <span>必填</span></strong></div>' +
    (ref ? '<div class="video-file">' + icon('video') + '<span>' + safe(ref.name) + '</span>' +
      btn('preview-ref', '预览', 'ghost', '', 'data-index="0"') +
      btn('remove-ref', '', 'tiny ghost', 'close', 'data-index="0" aria-label="移除参考视频"') + '</div>' : '') +
    '<div class="ref-actions">' + btn('upload', ref ? '替换视频' : '上传参考视频', '', 'plus') +
    btn('demo-refs', '使用示例') + '</div><input type="file" id="files" accept="video/*,.mp4,.mov,.webm" hidden>' +
    '<p class="field-help">参考镜头顺序、运镜和节奏，商品外观以当前 SKU 为准。</p></div>';
}
function referenceFields() {
  if (state.media === 'video') return videoReferenceField();
  return '<div class="field"><div class="section-label"><strong class="label">拆解参考 <span>必填</span></strong><span class="mini">' + state.refs.length + ' 张</span></div>' +
    (state.refs.length ? '<div class="refs">' + state.refs.map(artwork).join('') + '</div>' : '') +
    '<div class="ref-actions">' + btn('upload', '上传参考图', '', 'plus') +
    btn('demo-refs', '使用示例') + (isSet() ? btn('demo-long', '长图示例') : '') +
    '</div><input type="file" id="files" accept="image/*"' + (isSet() ? ' multiple' : '') + ' hidden>' +
    '<p class="field-help">' + (isSet() ? '上传有序分图，或上传一张清晰的详情页长截图。' : '上传一张参考图。') + '</p></div>';
}
function switchMedia(next) {
  if (next === state.media || state.loading) return;
  const keys = ['mode', 'type', 'platform', 'need', 'refs', 'fact', 'result', 'editing', 'error'];
  state.work[state.media] = Object.fromEntries(keys.map((key) => [key, state[key]]));
  state.media = next;
  Object.assign(state, state.work[next] ?? {
    mode: 'needs', type: next === 'image' ? '卖点图' : '单条视频', platform: '国内电商',
    need: '', refs: [], fact: '', result: null, editing: 0, error: '',
  });
  render();
  main.querySelector('[data-action="media-' + next + '"]').focus();
}
function taskField() {
  const content = selectedTask
    ? img(sources[0].src) + '<span class="task-summary"><strong>' + safe(task) + '</strong><small>' +
      safe(product) + ' · ' + safe(sku) + '</small></span>'
    : '<span class="task-symbol">' + icon('list') + '</span><span class="task-summary"><strong>选择任务</strong></span>';
  return '<div class="field"><div class="section-label"><span class="label">任务与商品</span>' +
    (selectedTask ? btn('facts', '查看商品资料', 'link task-facts') : '') + '</div>' +
    btn('task-picker', content + icon('down'), 'workspace-task', '',
      'aria-haspopup="dialog" ' + (selectedTask ? 'aria-label="切换任务，当前为 ' + safe(task) + ' · ' + safe(sku) + '"' : '')) +
    '</div>';
}
function config() {
  const video = state.media === 'video';
  const types = video
    ? inputSelect('type', videoTypes, state.type)
    : '<select id="type"><optgroup label="单图">' +
      singleTypes.map((item) => '<option' + chosen(item, state.type) + '>' + item + '</option>').join('') +
      '</optgroup><optgroup label="套图">' + setTypes.map((item) => '<option' + chosen(item, state.type) + '>' + item + '</option>').join('') + '</optgroup></select>';
  let fact = '';
  if (state.type === '规格图' || state.type === '对比图') {
    const compare = state.type === '对比图';
    fact = configField(compare ? '已确认的对比对象与依据' : '已确认的规格数据', 'fact',
      '<input id="fact" type="text" placeholder="' + (compare ? '例如：同款三层与五层的层数差异' : '例如：整塔共 5 层') + '" value="' + safe(state.fact ?? '') + '">');
  }
  return '<section class="panel config" aria-labelledby="config-title"><header class="panel-head"><div>' +
    '<h2 id="config-title">创作输入</h2></div></header><div class="config-body">' + taskField() +
    '<div class="switch" role="group" aria-label="生成方式">' +
    btn('mode-needs', '按需求生成', '', 'sparkle', 'aria-pressed="' + (state.mode === 'needs') + '"') +
    btn('mode-reference', '按参考适配', '', 'scan', 'aria-pressed="' + (state.mode === 'reference') + '"') +
    '</div>' +
    '<div class="field-row">' + configField('平台分类', 'platform', inputSelect('platform', ['国内电商', '跨境电商'], state.platform)) +
    configField(video ? '生成范围' : '素材类型', 'type', types) + '</div>' +
    (state.mode === 'reference' ? referenceFields() : '') + fact +
    configField((state.mode === 'reference' ? '希望保留' : '创作要求') + ' <span>选填</span>', 'need',
      '<textarea id="need" rows="' + (state.mode === 'reference' ? 2 : 3) + '" placeholder="' +
      (video ? (state.mode === 'reference' ? '例如：保留开场推进和特写节奏' : '例如：镜头重点、节奏、字幕或声音') : '例如：要突出的卖点、场景、风格或文案') + '">' + safe(state.need) + '</textarea>') +
    (video ? '<p class="field-help">示例规格为 9:16 · 10 秒，导入时按目标设置校验。</p>' : '') +
    (state.error ? '<p class="issue" role="alert">' + safe(state.error) + '</p>' : '') + '</div>' +
    '<footer class="config-footer">' + btn('generate', state.loading ? '处理中…' : state.mode === 'needs' ? '生成提示词' : video ? '适配参考视频' : '一键拆解', 'primary',
      state.mode === 'needs' ? 'sparkle' : 'scan', state.loading || !selectedTask ? 'disabled' : '') + '</footer></section>';
}
function bindings(items, heading = '素材引用') {
  const numbers = [...new Set(items.flatMap(({ text: prompt }) => referencesFor(prompt)))];
  if (!numbers.length) return '';
  return '<section class="bindings"><h3>' + heading + '</h3><div class="binding-list">' + numbers.map((number) => {
    const source = sources[number - 1];
    return '<span class="binding">' + (source ? img(source.src) : '') + '<strong>' + formatToken(number) + '</strong> ' +
      (source ? source.name + ' · 商品实拍' : '待绑定') + '</span>';
  }).join('') + '</div></section>';
}
function textEditor(item, i, id = 'prompt') {
  return '<textarea id="' + id + '" class="prompt" data-prompt="' + i + '" rows="7" maxlength="6000" aria-label="' + safe(item.title) + '提示词">' +
    safe(item.text) + '</textarea><div class="counter" data-counter="' + i + '">' + Array.from(item.text).length + ' / 6000</div>';
}
function updateResultStatus() {
  const badge = document.querySelector('#stale-result');
  const from = state.result?.from;
  if (!badge || !from) return;
  const refs = state.mode === 'reference' ? state.refs.map((ref) => ref.src).join('|') : '';
  badge.hidden = from.mode === state.mode && from.type === state.type &&
    from.platform === state.platform && from.need === state.need &&
    from.fact === (state.fact ?? '') && from.refs === refs;
}
function resultArea() {
  const result = state.result;
  const set = result && isSet(result.from.type);
  const count = result?.items.length ?? 0;
  const canContinue = Boolean(count && result.items.every((item) => item.text.trim()));
  const status = state.loading
    ? '<div class="result-status" role="status">正在' + (state.mode === 'needs' ? '生成提示词' : '拆解参考并适配商品') + '…</div>'
    : count ? '<div class="result-status" role="status">' + icon('check') + '已生成 ' + count + ' 条</div>' : '';
  const heading = '<header class="panel-head"><h2 id="result-title">提示词结果</h2>' + status + '</header>';
  const video = state.media === 'video';
  const sampleText = video
    ? '0–2 秒：从商品全景缓慢推进。\n2–6 秒：近景展示关键操作。\n6–10 秒：停在商品完整画面。'
    : '以商品实拍为外观参考，柔光表现材质。正面构图，主体完整，左上预留卖点文案。';
  let body = '<div class="stage-empty"><div class="empty-sheet"><h3>' + (state.loading ? '正在生成提示词…' : '提示词将在这里显示') + '</h3><p>' +
    (selectedTask ? '生成后可编辑、下载或导入草稿。' : '选定任务后即可生成。') + '</p>' +
    '<details class="sample-prompt"><summary>查看' + mediaLabels[state.media] + '提示词示例</summary><p>' +
    safe(sampleText) + '</p></details></div></div>';
  if (result) {
    const items = result.items;
    const list = items.map((item, i) => {
      const active = i === state.editing;
      return '<article class="prompt-entry' + (active ? ' selected' : '') + '"><div class="prompt-row">' +
        btn('edit-item', '<span class="order">' + no(i) + '</span><span><strong>' + safe(item.title) + '</strong>' +
          (item.source ? '<small>' + safe(item.source) + '</small>' : '') + '</span>', '', '',
          'data-index="' + i + '" aria-expanded="' + active + '" aria-controls="edit-area-' + i + '"') +
        '<div class="icon-buttons">' + btn('item-up', '', 'tiny ghost', 'up', 'data-index="' + i + '" aria-label="上移' + safe(item.title) + '"' + (i === 0 ? ' disabled' : '')) +
        btn('item-down', '', 'tiny ghost', 'down', 'data-index="' + i + '" aria-label="下移' + safe(item.title) + '"' + (i === count - 1 ? ' disabled' : '')) +
        '</div></div><div class="edit-area" id="edit-area-' + i + '"' + (active ? '' : ' hidden') + '>' +
          (active ? textEditor(item, i) : '') + '</div></article>';
    }).join('');
    body = '<div class="result-body"><div class="result-meta"><span class="chip">' + result.from.platform +
      '</span><span class="chip">' + result.from.type + '</span><span class="chip">' + product + '</span><span class="chip stale" id="stale-result" hidden>生成条件已变更</span></div>' +
      (set ? '<div class="prompt-list">' + list + '</div>' : '<div class="single-editor"><label for="prompt">提示词正文</label>' + textEditor(items[0], 0) + '</div>') +
      bindings(set && state.editing >= 0 ? [items[state.editing]] : items) + '</div>';
  }
  const footer = '<footer class="result-footer"><div class="menu-anchor">' +
    btn('download-menu', '下载 ' + icon('down'), '', 'download', 'aria-expanded="false"' + (canContinue ? '' : ' disabled')) +
    '<div id="download-menu" class="menu up" hidden>' + btn('md', '下载 Markdown（.md）') +
    btn('docx', '下载 Word（.docx）') + '</div></div>' +
    '<div class="actions">' +
    btn('confirm-batch', '导入批量制作' + (set ? ' ' + icon('arrow') : ''), set ? 'primary' : '', '', canContinue ? '' : 'disabled') +
    (set ? '' : btn('confirm-quick', '导入快捷生成 ' + icon('arrow'), 'primary', '', canContinue ? '' : 'disabled')) +
    '</div></footer>';
  return '<section class="panel result" aria-labelledby="result-title">' + heading + body + (result ? footer : '') + '</section>';
}
function expertToolbar() {
  return '<header class="expert-toolbar"><h1>提示词专家</h1><div class="expert-tabs" role="group" aria-label="提示词类型">' +
    btn('media-image', '图片提示词', 'ghost', 'image', 'aria-pressed="' + (state.media === 'image') + '"') +
    btn('media-video', '视频提示词', 'ghost', 'video', 'aria-pressed="' + (state.media === 'video') + '"') + '</div></header>';
}
function render() {
  const links = [
    ['list', '全部任务'], ['bolt', '快捷生成'], ['expert', '提示词专家'],
    ['canvas', '画布'], ['grid', '批量制作'], null,
    ['bag', '商品资料'], ['image', '案例灵感'], ['shield', '审核中心'], ['box', '资产与交付'], ['sliders', '公司管理'],
  ];
  navigation.innerHTML = links.map((item) => {
    if (!item) return '<hr>';
    const [symbol, label] = item;
    const content = icon(symbol) + '<span class="nav-label">' + label + '</span>';
    return symbol === 'expert'
      ? '<a href="#setup" aria-label="' + label + '" aria-current="page">' + content + '</a>'
      : '<span>' + content + '</span>';
  }).join('');
  main.innerHTML = '<div class="container expert-container">' + expertToolbar() +
    '<div class="workspace expert-workspace">' + config() + resultArea() + '</div></div>';
  updateResultStatus();
}
function displayDialog(title, subtitle, body, footer = '') {
  modal.innerHTML = '<header class="dialog-head"><div><h2 id="dialog-title">' + title + '</h2><p class="sub">' + subtitle +
    '</p></div>' + btn('close', '', 'ghost tiny', 'close', 'aria-label="关闭"') +
    '</header><div class="dialog-body">' + body + '</div>' + (footer ? '<footer class="dialog-footer">' + footer + '</footer>' : '');
  if (!modal.open) modal.showModal();
}
function showTaskPicker() {
  state.dialog = 'task-picker';
  displayDialog('选择任务', '选择本次创作使用的任务与商品。', '<div class="task-choice-list">' +
    btn('pick-task', '<span class="task-choice-copy"><strong>' + safe(task) + '</strong><small>' +
      safe(product) + ' · ' + safe(sku) + '</small></span>' + icon('right'), 'task-choice') + '</div>',
    btn('close', '取消', 'ghost'));
}
function closeDialog() {
  state.dialog = '';
  modal.querySelector('video')?.pause();
  if (modal.open) modal.close();
  if (state.modalTrigger instanceof HTMLElement && state.modalTrigger.isConnected) state.modalTrigger.focus();
}
function showQuickConfirmation() {
  const item = state.result.items[0];
  state.dialog = 'quick';
  const kind = state.result.from.media;
  displayDialog('导入快捷生成', task + ' · ' + product + ' / ' + sku + ' · ' + mediaLabels[kind] + '草稿',
    '<div class="compare"><section><h3>当前正文</h3><p>' + safe(state.quick[kind]) + '</p></section>' +
    '<section class="incoming"><h3>待写入内容</h3><p>' + safe(item.text) + '</p></section></div>' +
    bindings([item], '待带入的素材引用') +
    '<p class="sub">目标规格 · ' + (kind === 'video' ? '9:16 · 10 秒' : '1:1 · 1K') + '</p><p id="apply-issue" class="issue" role="alert" hidden></p>',
    btn('close', '取消', 'ghost') + '<div class="actions">' + btn('replace', '替换正文') + btn('append', '追加到末尾', 'primary', 'plus') + '</div>');
}
function showBatchConfirmation() {
  const items = state.batchSnapshot;
  const ledger = items.map((item, i) =>
    '<li><div class="ledger-row"><span class="order">' + no(i) + '</span><strong>' +
    safe(item.title) + '</strong><span class="' + (item.missing ? 'issue' : 'ready') + '">' +
    (item.missing ? '待补 ' + formatToken(item.missing) : '素材可用') + '</span>' +
    btn('read-import', '查看正文', 'link', '', 'data-index="' + i + '" aria-expanded="false" aria-controls="import-preview-' + i + '"') +
    '</div><p id="import-preview-' + i + '" class="preview-prompt" hidden>' + safe(item.text) + '</p></li>').join('');
  const totalMissing = items.filter((item) => item.missing).length;
  state.dialog = 'batch';
  const video = state.result.from.media === 'video';
  const medium = mediaLabels[state.result.from.media];
  displayDialog('导入批量制作', task + ' · 批量' + medium,
    '<div class="specs"><div class="spec"><span class="mini">商品 / SKU</span><strong>' + product + ' · ' + sku +
    '</strong></div><div class="spec"><span class="mini">用途</span><strong>' + state.batchScope + '</strong></div>' +
    '<div class="spec"><label class="mini" for="batch-aspect">画幅</label>' +
    inputSelect('batch-aspect', video ? ['9:16', '16:9'] : state.batchScope === '主图' ? ['1:1'] : ['3:4', '9:16', '1:1'], state.batchAspect) + '</div></div>' +
    (video ? '<p class="sub">当前批量设置 · 10 秒 / 条</p>' : '') +
    '<ul class="ledger" aria-label="待添加提示词">' + ledger + '</ul>' +
    (totalMissing ? '<div class="warning">第 ' + items.map((item, i) => item.missing ? (i + 1) : '').filter(Boolean).join('、') +
      ' 项有素材与当前模型不兼容，可先追加草稿，再到清单补齐。</div>' : '') +
    '<p class="sub">将按当前顺序追加到已有清单。添加后可继续编辑。</p>',
    '<span class="sub">本次追加 ' + items.length + ' 项' + (totalMissing ? ' · ' + totalMissing + ' 项待补素材' : '') + '</span>' +
    '<div class="actions">' + btn('close', '取消', 'ghost') + btn('commit-batch', '添加 ' + items.length + ' 个' + medium + '项', 'primary', 'plus') + '</div>');
}
function prepareBatch() {
  state.batchScope = destination();
  state.batchAspect = state.result.from.media === 'video' ? '9:16' : state.batchScope === '主图' ? '1:1' : '3:4';
  state.batchSnapshot = state.result.items.map((item, i) => ({
    ...item,
    missing: referencesFor(item.text).find((number) => !sources[number - 1]) ??
      (i === state.result.items.length - 1 && referencesFor(item.text).includes(2) ? 2 : undefined),
  }));
  showBatchConfirmation();
}
function applyQuick(method) {
  const item = state.result.items[0];
  const kind = state.result.from.media;
  const existing = state.quick[kind];
  const taken = referencesFor(existing);
  const sameSource = taken.includes(1) && state.quickBindings[kind].includes(1);
  let incoming = item.text;
  if (method === 'append' && taken.includes(1) && !sameSource) {
    const available = Array.from({ length: 6 }, (_, i) => i + 2).find((number) => !taken.includes(number));
    incoming = incoming.replace(/@图1(?!\d)/g, formatToken(available ?? 1));
  }
  const text = method === 'append' && existing.trim() ? existing.trimEnd() + '\n\n' + incoming : incoming;
  if (Array.from(text).length > 6000) {
    const error = modal.querySelector('#apply-issue');
    error.textContent = '写入后超过 6000 字，请缩短正文后重试。';
    error.hidden = false;
    return;
  }
  state.quick[kind] = text;
  state.quickBindings[kind] = referencesFor(incoming);
  showHandoff('快捷生成', mediaLabels[kind] + '草稿', destination());
}
function showHandoff(page, draft, scope) {
  displayDialog('导入后的跳转目标', '正式流程将在目标页打开对应草稿。', '<div class="handoff-target">' +
    icon(page === '快捷生成' ? 'bolt' : 'grid') + '<div><strong>' + page + ' · ' + draft + '</strong><small>' +
    safe(task) + ' · ' + safe(sku) + ' · ' + scope + '</small></div></div>',
    btn('close', '返回提示词专家', 'primary'));
  modal.querySelector('.dialog-footer button').focus();
}
function loadScene(scene) {
  closeDialog();
  ++generationId;
  state.loading = false;
  selectedTask = scene !== 'setup';
  state.media = scene.startsWith('video') ? 'video' : 'image';
  state.work = {};
  state.mode = ['reference', 'batch-confirm', 'video-reference'].includes(scene) ? 'reference' : 'needs';
  state.type = state.media === 'video' ? (scene === 'video-confirm' ? '多条视频' : '单条视频')
    : state.mode === 'reference' ? '详情页套图' : '卖点图';
  state.platform = '国内电商';
  state.need = state.media === 'video' ? videoNeed : state.mode === 'reference' ? defaultSet :
    ['setup', 'task-steamer'].includes(scene) ? '' : defaultSingle;
  state.refs = state.mode === 'reference' ? (state.media === 'video' ? [sampleVideo] : [...sampleRefs]) : [];
  state.error = '';
  state.editing = 0;
  state.fact = '';
  state.result = ['setup', 'task-steamer'].includes(scene) ? null : makeResult();
  render();
  if (scene === 'quick-confirm') showQuickConfirmation();
  if (scene === 'batch-confirm' || scene === 'video-confirm') prepareBatch();
}
function move(list, i, next) {
  if (next < 0 || next >= list.length) return;
  [list[i], list[next]] = [list[next], list[i]];
}
function startGeneration(confirmed = false) {
  if (!selectedTask || state.loading) return;
  state.error = '';
  if (state.mode === 'reference' && !state.refs.length) state.error = state.media === 'video' ? '请先上传参考视频或使用示例。' : '请先上传参考图。';
  else if (state.media === 'image' && state.mode === 'reference' && !isSet() && state.refs.length !== 1) state.error = '单图只需一张拆解参考，请保留其中一张。';
  else if ((state.type === '规格图' || state.type === '对比图') && !state.fact?.trim()) state.error = '请补充已确认的数据后再生成。';
  if (state.error) { render(); return; }
  if (state.result && !confirmed) {
    displayDialog('重新生成提示词', '生成成功后将替换当前结果。', '<p class="sub">当前编辑内容会保留到新结果就绪。</p>',
      btn('close', '取消', 'ghost') + btn('regenerate', '重新生成', 'primary'));
    return;
  }
  const requestId = ++generationId;
  const pending = makeResult();
  state.loading = true;
  render();
  setTimeout(() => {
    if (requestId !== generationId) return;
    state.loading = false;
    state.result = pending;
    state.editing = 0;
    render();
  }, 650);
}
function downloadPreview(format) {
  const items = state.result.items;
  const body = format === 'Markdown'
    ? items.map((item) => '## ' + item.title + '\n\n```text\n' + item.text + '\n```').join('\n\n')
    : items.map((item, i) => (i + 1) + '. ' + item.title + '\n' + item.text).join('\n\n');
  state.dialog = 'export';
  displayDialog('下载 ' + format, items.length + ' 条提示词 · 按当前编辑顺序',
    '<textarea rows="12" readonly aria-label="文档正文预览">' + safe(body) + '</textarea>' +
    '<p class="sub">' + (format === 'Word' ? 'Word 正式文件使用顶层自动编号，保留项内换行。原型展示文档内容。' :
      '按标题和 text 代码块保存全文。') + '</p>',
    '<span class="sub">保留正文中的 @图N 编号</span><div class="actions">' + btn('close', '关闭', 'ghost') +
    (format === 'Markdown' ? btn('save-md', '下载 .md', 'primary', 'download') : '') + '</div>');
  state.markdown = format === 'Markdown' ? '# ' + product + ' · 提示词专家\n\n' + body + '\n' : '';
}
function downloadMarkdown() {
  const url = URL.createObjectURL(new Blob([state.markdown], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = product + '-提示词专家.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function toggleMenu(button, id) {
  const menu = document.getElementById(id);
  menu.hidden = !menu.hidden;
  button.setAttribute('aria-expanded', !menu.hidden);
  if (!menu.hidden) menu.querySelector('button').focus();
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  for (const menu of document.querySelectorAll('.menu:not([hidden])')) {
    if (!menu.parentElement.contains(event.target)) {
      menu.hidden = true;
      menu.previousElementSibling.setAttribute('aria-expanded', 'false');
    }
  }
  if (!button) return;
  const action = button.dataset.action;
  const index = Number(button.dataset.index);
  if (action === 'task-picker') {
    state.modalTrigger = button;
    showTaskPicker();
    return;
  }
  if (action === 'pick-task') {
    closeDialog();
    if (!selectedTask) {
      selectedTask = true;
      render();
      main.querySelector('[data-action="task-picker"]').focus();
    }
    return;
  }
  if (['confirm-quick', 'confirm-batch', 'facts', 'preview-ref', 'md', 'docx', 'generate'].includes(action)) state.modalTrigger = button;
  if (action === 'media-image' || action === 'media-video') switchMedia(action.slice(6));
  else if (action === 'mode-needs' || action === 'mode-reference') {
    if (state.loading) return;
    state.mode = action === 'mode-needs' ? 'needs' : 'reference';
    state.error = '';
    render();
  } else if (action === 'generate') startGeneration();
  else if (action === 'regenerate') { closeDialog(); startGeneration(true); }
  else if (action === 'facts') displayDialog('商品资料', product + ' · ' + sku,
    '<div class="notice">已确认商品事实：五层带盖、不锈钢笼身、深蓝侧把手、蜂窝蒸片。</div>' +
    bindings([{ text: '@图1 @图2' }], '主商品实拍'), btn('close', '关闭', 'ghost'));
  else if (action === 'upload') main.querySelector('#files').click();
  else if (action === 'demo-refs' || action === 'demo-long') {
    for (const ref of state.refs) {
      if (ref.src.startsWith('blob:')) URL.revokeObjectURL(ref.src);
    }
    state.refs = state.media === 'video' ? [sampleVideo] : action === 'demo-long' ? [sampleLong] : isSet() ? [...sampleRefs] : [sampleRefs[0]];
    state.error = '';
    render();
  } else if (action === 'preview-ref') {
    const ref = state.refs[index];
    displayDialog(safe(ref.name), '拆解参考 · ' + no(index),
      (state.media === 'video'
        ? '<video class="reference-player" controls playsinline preload="metadata" src="' + safe(ref.src) + '"></video>'
        : '<img class="product-preview" src="' + safe(ref.src) + '" alt="' + safe(ref.name) + '">'),
      btn('close', '关闭', 'ghost'));
  } else if (action === 'remove-ref' || action === 'ref-up' || action === 'ref-down') {
    if (action === 'remove-ref') {
      const [removed] = state.refs.splice(index, 1);
      if (removed.src.startsWith('blob:')) URL.revokeObjectURL(removed.src);
    }
    else move(state.refs, index, index + (action === 'ref-up' ? -1 : 1));
    render();
  } else if (action === 'edit-item') {
    state.editing = state.editing === index ? -1 : index;
    render();
    main.querySelector(state.editing === -1 ? '[data-action="edit-item"][data-index="' + index + '"]' : '#prompt')?.focus();
  } else if (action === 'item-up' || action === 'item-down') {
    const next = index + (action === 'item-up' ? -1 : 1);
    move(state.result.items, index, next);
    if (state.editing === index) state.editing = next;
    else if (state.editing === next) state.editing = index;
    render();
    const moved = main.querySelector('[data-action="' + action + '"][data-index="' + next + '"]');
    if (moved?.disabled) main.querySelector('[data-action="edit-item"][data-index="' + next + '"]')?.focus();
    else moved?.focus();
  } else if (action === 'download-menu') toggleMenu(button, action);
  else if (action === 'md' || action === 'docx') {
    const menu = button.parentElement;
    state.modalTrigger = menu.previousElementSibling;
    menu.hidden = true;
    state.modalTrigger.setAttribute('aria-expanded', 'false');
    downloadPreview(action === 'md' ? 'Markdown' : 'Word');
  } else if (action === 'save-md') downloadMarkdown();
  else if (action === 'confirm-quick') {
    if (state.quick[state.result.from.media].trim()) showQuickConfirmation();
    else applyQuick('replace');
  } else if (action === 'append' || action === 'replace') applyQuick(action);
  else if (action === 'confirm-batch') prepareBatch();
  else if (action === 'read-import') {
    const preview = modal.querySelector('#import-preview-' + index);
    preview.hidden = !preview.hidden;
    button.setAttribute('aria-expanded', !preview.hidden);
  } else if (action === 'commit-batch') {
    if (!state.batchSnapshot) return;
    const kind = state.result.from.media;
    const added = state.batchSnapshot.length;
    state.batchSnapshot = null;
    showHandoff('批量制作', added + ' 个' + mediaLabels[kind] + '草稿', state.batchScope + ' · ' + state.batchAspect);
  } else if (action === 'close') closeDialog();
});
document.addEventListener('change', (event) => {
  const { id, value, files } = event.target;
  if (id === 'platform') { state.platform = value; updateResultStatus(); }
  else if (id === 'type') {
    state.error = '';
    state.type = value;
    render();
    main.querySelector('#type').focus();
  } else if (id === 'batch-aspect') state.batchAspect = value;
  else if (id === 'files' && files.length) {
    const video = state.media === 'video';
    const picked = Array.from(files).filter((file) => video
      ? file.type.startsWith('video/') || (!file.type && /\.(mp4|mov|webm)$/i.test(file.name))
      : file.type.startsWith('image/'));
    if (picked.length) {
      const append = !video && isSet();
      const incoming = (append ? picked : picked.slice(0, 1))
        .map((file) => ({ src: URL.createObjectURL(file), name: file.name }));
      if (!append) {
        for (const ref of state.refs) {
          if (ref.src.startsWith('blob:')) URL.revokeObjectURL(ref.src);
        }
      }
      state.refs = append ? [...state.refs, ...incoming] : incoming;
    }
    state.error = picked.length ? '' : video ? '请选择视频文件。' : '请选择图片文件。';
    render();
  }
});
document.addEventListener('input', (event) => {
  const { id, value, dataset } = event.target;
  if (id === 'need') state.need = value;
  else if (id === 'fact') state.fact = value;
  else if (dataset.prompt !== undefined) {
    state.result.items[Number(dataset.prompt)].text = value;
    main.querySelector('[data-counter="' + dataset.prompt + '"]').textContent = Array.from(value).length + ' / 6000';
    const disabled = state.result.items.some((item) => !item.text.trim());
    main.querySelector('[data-action="download-menu"]').disabled = disabled;
    for (const button of main.querySelectorAll('[data-action^="confirm-"]')) button.disabled = disabled;
    const section = main.querySelector('.result-body .bindings');
    const updated = bindings([state.result.items[Number(dataset.prompt)]]);
    if (section) section.outerHTML = updated;
    else if (updated) main.querySelector('.result-body').insertAdjacentHTML('beforeend', updated);
  }
  updateResultStatus();
});
modal.addEventListener('cancel', (event) => { event.preventDefault(); closeDialog(); });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || modal.open) return;
  const menu = document.querySelector('.menu:not([hidden])');
  if (!menu) return;
  menu.hidden = true;
  menu.previousElementSibling.setAttribute('aria-expanded', 'false');
  menu.previousElementSibling.focus();
});
function readScene() {
  const candidate = location.hash.slice(1);
  const valid = ['setup', 'task-steamer', 'single', 'quick-confirm', 'reference', 'batch-confirm', 'video', 'video-reference', 'video-confirm'];
  loadScene(valid.includes(candidate) ? candidate : 'setup');
}
window.addEventListener('hashchange', readScene);
readScene();
