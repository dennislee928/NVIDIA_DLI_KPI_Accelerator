// Pocket Prep：題目英翻簡中，由 background 呼叫 Google 翻譯。
// React 管理原本的節點，所以不改寫它的內容：只隱藏英文，並在旁邊插入譯文節點。
(() => {
  const ROOTS = [
    '.uikit-question-context__text',
    '.uikit-question__prompt',
    '.uikit-question-choices-container__choice-text',
    '.uikit-question-explanation__explanation-title',
    '.uikit-question-explanation__explanation-text',
    '[class*="uikit-question-dropdown-explanation"]'
  ].join(',');
  const LEAVES = 'p, li, td, th';
  const STEM = '.uikit-question__prompt, .uikit-question-context__text';
  // 原文大寫的限定詞容易被機器翻譯弱化，在題幹譯文後附上英文原詞
  const QUALIFIERS = /\b(NOT|EXCEPT|BEST|MOST|LEAST|FIRST|PRIMARY|MUST|SHOULD|TRUE|FALSE)\b/g;

  const cache = new Map(); // 英文 → 中文
  const failed = new Set();
  let mode = 'en';
  let busy = false;
  let errorText = '';
  let timer = null;

  const style = document.createElement('style');
  style.textContent = `
    [data-pp-hidden] { display: none !important; }
    #pp-toggle { position: fixed; right: 16px; bottom: 72px; z-index: 2147483647; max-width: 260px;
      padding: 10px 14px; border: 0; border-radius: 20px; background: #1d2b3a; color: #fff;
      font: 600 13px/1.4 system-ui, sans-serif; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
  `;
  document.documentElement.appendChild(style);

  const button = document.createElement('button');
  button.id = 'pp-toggle';
  button.type = 'button';
  document.documentElement.appendChild(button);

  function blocks() {
    const found = new Set();
    document.querySelectorAll(ROOTS).forEach((root) => {
      if (root.closest('.pp-zh')) return;
      const leaves = [...root.querySelectorAll(LEAVES)].filter(
        (el) => !el.closest('.pp-zh') && !el.querySelector(LEAVES)
      );
      if (leaves.length) leaves.forEach((el) => found.add(el));
      else if (!root.querySelector('.pp-zh')) found.add(root);
    });
    return [...found];
  }

  const textOf = (el) => el.textContent.trim();

  // 移除過期譯文（換題、切回英文、原節點被 React 移除）
  function prune() {
    document.querySelectorAll('.pp-zh').forEach((node) => {
      const source = node.ppSource;
      if (mode === 'zh' && source && node.previousElementSibling === source && textOf(source) === node.ppText) return;
      source?.removeAttribute('data-pp-hidden');
      node.remove();
    });
  }

  function show(el, text) {
    if (el.nextElementSibling?.ppSource === el) return;
    const node = document.createElement(el.tagName);
    node.className = `${el.className} pp-zh`;
    node.lang = 'zh-CN';
    const words = el.closest(STEM) ? [...new Set(text.match(QUALIFIERS))] : [];
    node.textContent = cache.get(text) + (words.length ? `（原文关键词：${words.join(' / ')}）` : '');
    node.ppSource = el;
    node.ppText = text;
    el.after(node);
    el.setAttribute('data-pp-hidden', '');
  }

  function label() {
    let next = '中文';
    if (mode === 'zh') {
      if (errorText) next = `${errorText}（点此看 English）`;
      else if (busy) next = '翻译中…（点此看 English）';
      else next = 'English';
    }
    if (button.textContent !== next) button.textContent = next;
  }

  // 把快取中的譯文放上頁面，回傳尚未翻譯的文字
  function apply() {
    prune();
    const missing = new Set();
    if (mode !== 'zh') return missing;
    for (const el of blocks()) {
      const text = textOf(el);
      if (!/[A-Za-z]/.test(text)) continue;
      if (cache.has(text)) show(el, text);
      else if (!failed.has(text)) missing.add(text);
    }
    return missing;
  }

  async function render() {
    const missing = apply();
    if (busy || !missing.size) return label();

    busy = true;
    label();
    try {
      const texts = [...missing];
      const reply = await chrome.runtime.sendMessage({ action: 'PP_TRANSLATE', texts });
      if (!reply?.ok) throw new Error(reply?.error || '翻译失败');
      texts.forEach((text, i) => cache.set(text, reply.translations[i]));
    } catch (err) {
      // 多半是限流或斷線：停止送出，切回英文再切中文即可重試
      errorText = err.message;
      missing.forEach((text) => failed.add(text));
    }
    busy = false;
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(render, 300);
  }

  function setMode(next) {
    mode = next === 'zh' ? 'zh' : 'en';
    failed.clear();
    errorText = '';
    render();
  }

  button.addEventListener('click', () => {
    const next = mode === 'zh' ? 'en' : 'zh';
    chrome.storage.local.set({ ppLang: next });
    setMode(next);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.ppLang && changes.ppLang.newValue !== mode) setMode(changes.ppLang.newValue);
  });

  new MutationObserver(schedule).observe(document.body, { childList: true, characterData: true, subtree: true });

  // 清掉舊版（API 翻譯）留下的 key 與快取
  chrome.storage.local.get('ppCacheKeys').then(({ ppCacheKeys = [] }) =>
    chrome.storage.local.remove(['ppApiKey', 'ppModel', 'ppCacheKeys', ...ppCacheKeys])
  );
  chrome.storage.local.get('ppLang').then(({ ppLang }) => setMode(ppLang));
})();
