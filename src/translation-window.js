// Static translation window — reads data from storage, sets via textContent only.
// All user/locale strings injected with textContent (no HTML construction from strings).

const SUPPORTED_UI_LANGS = ['en', 'ru', 'tr', 'es', 'de', 'fr', 'it'];

async function resolveUiLang() {
  const { userLang = 'auto' } = await browser.storage.local.get('userLang');
  if (userLang !== 'auto' && SUPPORTED_UI_LANGS.includes(userLang)) return userLang;
  const ui = browser.i18n.getUILanguage().split('-')[0];
  return SUPPORTED_UI_LANGS.includes(ui) ? ui : 'en';
}

async function loadMessages(lang) {
  try {
    const res = await fetch(`/_locales/${lang}/messages.json`);
    if (res.ok) return await res.json();
  } catch (_) { /* ignore */ }
  return {};
}

function translator(messages) {
  return (key, subs = []) => {
    const entry = messages[key];
    let msg = entry && entry.message ? entry.message : browser.i18n.getMessage(key, subs);
    if (entry && entry.message) {
      subs.forEach((s, i) => { msg = msg.split(`$${i + 1}`).join(String(s)); });
    }
    return msg || '';
  };
}

async function init() {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  if (!id) return;

  const storage = await browser.storage.local.get(['pendingTranslations', 'userLang']);
  const pending = (storage.pendingTranslations || {})[id];
  if (!pending) return;

  const { translation, displayTime } = pending;

  const lang = await resolveUiLang();
  const messages = await loadMessages(lang);
  const t = translator(messages);

  // language names come from a fixed map in background; here we trust them as plain text
  const sourceLangName = translation.sourceLangName || translation.sourceLang;
  const targetLangName = translation.targetLangName || translation.targetLang;

  document.documentElement.lang = lang;
  document.title = t('translationResult');
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });

  document.getElementById('sourceLangName').textContent = sourceLangName;
  document.getElementById('targetLangName').textContent = targetLangName;
  document.getElementById('originalLabel').textContent = t('originalText', [sourceLangName]);
  document.getElementById('translatedLabel').textContent = t('translatedText', [targetLangName]);
  document.getElementById('originalText').textContent = translation.original;
  document.getElementById('translatedText').textContent = translation.translated;
  document.getElementById('autoCloseNotice').textContent =
    t('thisWindowWillClose', [String(displayTime)]);
  document.getElementById('translatedAt').textContent =
    t('translatedAt', [new Date(translation.timestamp).toLocaleString()]);

  const copyBtn = document.getElementById('copyBtn');
  const closeBtn = document.getElementById('closeBtn');
  const copyLabel = t('copyTranslation');
  const copiedLabel = t('copiedToClipboard');
  copyBtn.textContent = copyLabel;
  closeBtn.textContent = t('close');

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(translation.translated);
      copyBtn.textContent = copiedLabel;
      copyBtn.style.background = '#6c757d';
      setTimeout(() => {
        copyBtn.textContent = copyLabel;
        copyBtn.style.background = '#28a745';
      }, 2000);
    } catch (err) {
      console.error('Copy failed:', err);
    }
  });

  closeBtn.addEventListener('click', () => {
    browser.runtime.sendMessage({ action: 'closeTranslationWindow', id });
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      browser.runtime.sendMessage({ action: 'closeTranslationWindow', id });
    }
  });

  // Issue #1: cancel the auto-close timer the moment the user interacts,
  // so popup doesn't disappear while they're reading or copying.
  let autoCloseCancelled = false;
  const cancelAutoClose = () => {
    if (autoCloseCancelled) return;
    autoCloseCancelled = true;
    browser.runtime.sendMessage({ action: 'cancelAutoClose', id });
    const notice = document.getElementById('autoCloseNotice');
    if (notice) notice.style.display = 'none';
  };
  ['mouseenter', 'mousemove', 'keydown', 'focus', 'click'].forEach(ev => {
    window.addEventListener(ev, cancelAutoClose, { once: false, passive: true });
  });

  window.focus();
}

init().catch(err => console.error('translation-window init failed:', err));
