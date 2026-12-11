const imageExample = [
  '以商品实拍为外观参考，保持五层带盖结构、不锈钢笼身和深蓝侧把手。',
  '商品置于画面偏右，使用偏正面的机位和左前方柔光。背景为浅暖灰，左上方预留短标题，层与层之间的接缝清晰可见。',
  '标题只写「五层叠放」，画面保留自然金属高光和轻微落地阴影。',
].join('\n\n');

function renderDesktopContext() {
  const result = main.querySelector('.result');
  const waiting = result.querySelector('.empty-sheet');
  const video = state.media === 'video';
  if (waiting && !state.loading) {
    const example = video ? waiting.querySelector('details p').textContent : imageExample;
    waiting.insertAdjacentHTML('beforeend', '<section class="desktop-example">' +
      '<h4>创作示例 · ' + (video ? '商品视频' : '卖点图') + '</h4><p>' + safe(example) + '</p></section>');
  }
  const contextTitle = selectedTask ? '商品实拍' : '示例商品';
  const productName = selectedTask ? product + ' · ' + sku : product;
  result.insertAdjacentHTML('beforeend', '<aside class="desktop-context" aria-label="' + contextTitle + '">' +
    '<h3>' + contextTitle + '</h3><p class="desktop-context-name">' + safe(productName) + '</p>' +
    '<div class="desktop-context-media">' + sources.map((source) => '<figure>' +
      img(source.src, source.name) + '<figcaption>' + safe(source.name) + '</figcaption></figure>').join('') + '</div>' +
    '<dl><div><dt>结构</dt><dd>五层带盖</dd></div><div><dt>主体</dt><dd>不锈钢</dd></div>' +
    '<div><dt>把手</dt><dd>深蓝侧把手</dd></div></dl></aside>');
}

new MutationObserver(renderDesktopContext).observe(main, { childList: true });
renderDesktopContext();
