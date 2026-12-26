// Pocket Prep 翻譯：使用 Google 翻譯的非官方網址（不需 API key，但隨時可能失效或限流）
const PP_URL = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t';

const PP_CACHE_LIMIT = 2000;

// 一題合併成一次請求（一段一行），減少被限流的機會
async function ppFetch(texts) {
  // 題目文字放在 POST 內容，不放在網址上
  const response = await fetch(PP_URL, {
    method: 'POST',
    body: new URLSearchParams({ q: texts.join('\n') }),
    credentials: 'omit',
    signal: AbortSignal.timeout(15000)
  });
  if (response.status === 429) throw new Error('Google 翻译限流，请稍后再试');
  if (!response.ok) throw new Error(`Google 翻译失败（${response.status}）`);
  const data = await response.json().catch(() => null);
  const lines = data?.[0]?.map((part) => part?.[0] || '').join('').split('\n');
  if (lines?.length !== texts.length || lines.some((line) => !line)) throw new Error('Google 翻译返回格式不符');
  return lines;
}

// 翻過的段落存在本機，重新整理頁面後不再送出
async function ppTranslate(texts) {
  const { ppTranslations = {} } = await chrome.storage.local.get('ppTranslations');
  const todo = texts.filter((text) => !ppTranslations[text]);
  if (todo.length) {
    const lines = await ppFetch(todo.map((text) => text.replace(/\s+/g, ' ')));
    todo.forEach((text, i) => (ppTranslations[text] = lines[i]));
  }
  const result = texts.map((text) => ppTranslations[text]);
  if (todo.length) {
    const kept = Object.entries(ppTranslations).slice(-PP_CACHE_LIMIT);
    await chrome.storage.local.set({ ppTranslations: Object.fromEntries(kept) });
  }
  return result;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action !== 'PP_TRANSLATE') return false;
  const host = sender.tab?.url ? new URL(sender.tab.url).hostname : '';
  if (host !== 'pocketprep.com' && !host.endsWith('.pocketprep.com')) return false;

  ppTranslate(message.texts).then(
    (translations) => sendResponse({ ok: true, translations }),
    (err) => sendResponse({ ok: false, error: err.message })
  );
  return true;
});
