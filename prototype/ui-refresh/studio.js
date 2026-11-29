const get = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const view = query.get('view') || 'login';
const workspace = get('workspace');
const loginDialog = get('login');
const productDialog = get('product-dialog');
const page = view === 'quick' ? 'quick' : 'tasks';

workspace.hidden = false;
get(page === 'quick' ? 'quick-page' : 'task-page').hidden = false;
document.querySelector(`[data-page="${page}"]`).setAttribute('aria-current', 'page');
if (view === 'product') productDialog.showModal();
if (view === 'login') {
  workspace.inert = true;
  workspace.querySelector('.member').hidden = true;
  loginDialog.addEventListener('cancel', (event) => event.preventDefault());
  loginDialog.showModal();
}

const loginForm = get('login-form');
const loginButton = loginForm.querySelector('button[type="submit"]');
const loginFeedback = loginForm.querySelector('.login-feedback');
const password = get('password');
const visibility = loginForm.querySelector('.password-toggle');
const credentials = [get('account'), password];

function markLoginField(field, invalid) {
  const error = get(`${field.id}-error`);
  error.hidden = !invalid;
  if (invalid) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', error.id);
  } else {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

loginButton.disabled = false;
visibility.addEventListener('click', () => {
  const show = password.type === 'password';
  const label = show ? '隐藏密码' : '显示密码';
  password.type = show ? 'text' : 'password';
  visibility.setAttribute('aria-label', label);
  visibility.title = label;
  visibility.toggleAttribute('data-visible', show);
});
credentials.forEach((field) => {
  field.addEventListener('input', () => {
    markLoginField(field, false);
    loginFeedback.textContent = '';
  });
});
loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (loginButton.disabled) return;
  const missing = credentials.filter((field) => !(field === password ? field.value : field.value.trim()));
  credentials.forEach((field) => markLoginField(field, missing.includes(field)));
  loginFeedback.textContent = '';
  if (missing.length) {
    missing[0].focus();
    return;
  }
  loginButton.disabled = true;
  loginButton.textContent = '登录中…';
  setTimeout(() => {
    loginButton.disabled = false;
    loginButton.textContent = '登录';
    loginFeedback.textContent = '账号或密码不正确，请重试。';
  }, 620);
});

const tasks = [
  ['预设提示词演示', '预设验收样品', 'PRESET-1795768523963', '主图', 0, 0, 2, '1/1'],
  ['新品上架素材', '粉色随行杯', 'CUP-001', '主图、详情', 3, 2, 1, '1/4'],
  ['夏季上新 · 短视频', '轻行低帮运动鞋', 'SHOE-024', '视频', 1, 0, 0, '0/2'],
  ['护肤套装 · 详情更新', '保湿护肤套装', 'SKIN-009', '详情', 0, 1, 3, '3/4'],
];
const sampleTasks = [
  ['示例 · 新品主图制作', '示例商品 A', 'DEMO-001', '主图', 2, 1, 0, '0/3'],
  ['示例 · 商品详情更新', '示例商品 B', 'DEMO-002', '详情', 0, 0, 3, '2/3'],
  ['示例 · 短视频制作', '示例商品 C', 'DEMO-003', '视频', 1, 0, 1, '1/2'],
];
const taskSearch = get('task-search');
const taskRows = get('task-rows');
function renderTasks() {
  const term = taskSearch.value.trim().toLocaleLowerCase();
  const list = view === 'login' ? sampleTasks : tasks;
  const matches = list.filter((task) => task.slice(0, 3).some((value) => value.toLocaleLowerCase().includes(term)));
  taskRows.replaceChildren();
  for (const [name, product, sku, content, progress, pending, approved, delivery] of matches) {
    const row = taskRows.insertRow();
    const title = row.insertCell();
    title.className = 'task-name';
    const taskHeading = document.createElement('div');
    taskHeading.className = 'task-line';
    const titleText = document.createElement('strong');
    titleText.textContent = name;
    taskHeading.append(titleText);
    if (name === tasks[0][0]) {
      const label = document.createElement('span');
      label.className = 'tag draft';
      label.textContent = '草稿';
      taskHeading.append(label);
    }
    const subtitle = document.createElement('small');
    subtitle.textContent = `${product} · ${sku}`;
    title.append(taskHeading, subtitle);
    row.insertCell().textContent = content;
    for (const [label, value] of [['制作中', progress], ['待审核', pending], ['已批准', approved], ['交付', delivery]]) {
      const cell = row.insertCell();
      cell.className = 'task-number';
      cell.dataset.label = label;
      cell.dataset.zero = String(value === 0);
      cell.textContent = value;
    }
    const link = document.createElement('a');
    link.className = 'continue';
    link.href = `?view=quick&task=${encodeURIComponent(name)}`;
    link.setAttribute('aria-label', `继续创作：${name}`);
    link.innerHTML = '继续创作 <svg aria-hidden="true"><use href="#i-arrow"/></svg>';
    row.insertCell().append(link);
  }
  get('task-count').textContent = `${matches.length} 项任务`;
  get('task-empty').hidden = matches.length > 0;
}
taskSearch.addEventListener('input', renderTasks);
renderTasks();

get('menu-toggle').addEventListener('click', (event) => {
  event.currentTarget.setAttribute('aria-expanded', String(get('sidebar').toggleAttribute('data-open')));
});

const preview = get('preview-dialog');
const previewBody = get('preview-body');
function showPreview(title, content) {
  get('preview-title').textContent = title;
  previewBody.replaceChildren(content);
  preview.showModal();
}
const taskPicker = get('quick-task');
const productPicker = get('quick-product');
const linkedTask = tasks.find(([name]) => name === query.get('task'));
if (linkedTask) {
  if (![...taskPicker.options].some(({ value }) => value === linkedTask[0])) {
    taskPicker.add(new Option(linkedTask[0]));
  }
  taskPicker.value = linkedTask[0];
}
function updateProductOptions() {
  const task = tasks.find(([name]) => name === taskPicker.value);
  const purposes = task[3].split('、');
  if (task === tasks[0]) purposes.push('详情');
  productPicker.replaceChildren(...purposes.map((purpose) => new Option(`${task[1]} · ${purpose}`)));
}
taskPicker.addEventListener('change', updateProductOptions);
updateProductOptions();
get('task-more').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = '?view=tasks';
  link.textContent = '查看全部任务';
  showPreview(taskPicker.value, link);
});
const prompt = get('prompt');
const composer = get('composer');
const generate = composer.querySelector('.generate');
prompt.addEventListener('input', () => { generate.disabled = !prompt.value.trim(); });
const examplePrompts = {
  简洁棚拍: '柔和的棚拍光线，使用干净的浅灰背景，完整呈现商品外观与材质。',
  生活场景: '自然光照入室内，商品摆放在浅色木桌上，保留真实的材质与比例。',
  细节特写: '近距离展示商品的材质和边缘细节，背景保持干净，主体清晰。',
};
function usePrompt(text) {
  prompt.value = text;
  generate.disabled = false;
  prompt.focus();
}
document.querySelectorAll('.presets button').forEach((button) => {
  button.addEventListener('click', () => usePrompt(examplePrompts[button.textContent]));
});
get('template').addEventListener('click', () => usePrompt(examplePrompts.简洁棚拍));
composer.addEventListener('submit', (event) => {
  event.preventDefault();
  if (generate.disabled) return;
  const status = document.createElement('p');
  status.textContent = '提示词已就绪。';
  showPreview('生成预览', status);
});
const referenceInput = composer.querySelector('input[type="file"]');
referenceInput.addEventListener('change', () => {
  const file = referenceInput.files[0];
  if (!file) return;
  const oldImage = referenceInput.parentElement.querySelector('img');
  if (oldImage) {
    URL.revokeObjectURL(oldImage.src);
    oldImage.remove();
  }
  const image = new Image();
  image.src = URL.createObjectURL(file);
  image.alt = '已选参考图';
  referenceInput.parentElement.querySelector('svg').hidden = true;
  referenceInput.parentElement.querySelector('span').hidden = true;
  referenceInput.before(image);
});

const resultTabs = [...document.querySelectorAll('.result-tabs button')];
const results = [...document.querySelectorAll('.result')];
function filterResults() {
  const empty = resultTabs[2].getAttribute('aria-pressed') === 'true' || get('result-status').value === '待审核';
  results.forEach((result) => { result.hidden = empty; });
  get('results-empty').hidden = !empty;
}
resultTabs.forEach((button) => {
  button.addEventListener('click', () => {
    resultTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
    filterResults();
  });
});
get('result-status').addEventListener('change', filterResults);
document.querySelectorAll('.result-preview').forEach((button) => {
  button.addEventListener('click', () => {
    const box = document.createElement('div');
    box.className = 'result-details';
    const image = button.querySelector('img').cloneNode();
    const metadata = document.createElement('p');
    metadata.textContent = button.dataset.title === '主图 01'
      ? '41e37277-6d09-4d5b-9784-fafeda4eb62d.png'
      : 'a76ed4d7-10b0-4e77-901e-0983ba09551e.png';
    box.append(image, metadata);
    showPreview(button.dataset.title, box);
  });
});

const productForm = get('product-form');
const photoError = get('photo-error');
const photoInput = get('photo-input');
const photos = get('photos');
const photoTiles = () => photos.querySelectorAll('figure');
const confirmation = productForm.querySelector('input[type="checkbox"]');
function showPhotoError(message) {
  photoError.textContent = message;
  photoError.hidden = !message;
}
function updatePhotos() {
  get('photo-count').textContent = `${photoTiles().length} / 8`;
  photoInput.parentElement.hidden = photoTiles().length >= 8;
  confirmation.checked = false;
  showPhotoError('');
}
document.querySelectorAll('[data-open-product]').forEach((button) => {
  button.addEventListener('click', () => productDialog.showModal());
});
productDialog.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => productDialog.close());
});
photos.addEventListener('click', (event) => {
  const remove = event.target.closest('.remove-photo');
  if (!remove) return;
  const figure = remove.closest('figure');
  const next = figure.nextElementSibling?.querySelector('.remove-photo');
  const source = figure.querySelector('img').src;
  if (source.startsWith('blob:')) URL.revokeObjectURL(source);
  figure.remove();
  updatePhotos();
  (next || photoInput).focus();
});
photoInput.addEventListener('change', () => {
  const files = [...photoInput.files];
  photoInput.value = '';
  if (!files.length) return;
  if (photoTiles().length + files.length > 8 || files.some((file) =>
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 10 * 1024 * 1024)) {
    showPhotoError('最多上传 8 张 JPG、PNG 或 WebP，每张不超过 10 MB。');
    return;
  }
  for (const file of files) {
    const figure = document.createElement('figure');
    figure.title = file.name;
    const img = new Image();
    img.src = URL.createObjectURL(file);
    img.alt = file.name;
    const remove = document.createElement('button');
    remove.className = 'icon-btn remove-photo';
    remove.type = 'button';
    remove.title = '移除实拍';
    remove.setAttribute('aria-label', `移除 ${file.name}`);
    remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
    figure.append(img, remove);
    photoInput.parentElement.before(figure);
  }
  updatePhotos();
});
productForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if ((photoTiles().length || productForm.elements.specifications.value.trim()) && !confirmation.checked) {
    showPhotoError('请核对并确认已填写的规格和实拍。');
    confirmation.focus();
    return;
  }
  productDialog.close();
});
