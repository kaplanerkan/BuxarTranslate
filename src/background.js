console.log("BuxarTranslate loaded");

const defaultSettings = {
  translateTo: "ru",
  autoDetectLanguage: true,
  windowDisplayTime: 30,
  userLang: "auto"
};

const NOTIFICATION_ICON = "icons/icon-48.png";

const supportedLanguages = {
  'af': 'Afrikaans', 'sq': 'Albanian', 'am': 'Amharic', 'ar': 'Arabic', 'hy': 'Armenian',
  'az': 'Azerbaijani', 'eu': 'Basque', 'be': 'Belarusian', 'bn': 'Bengali', 'bs': 'Bosnian',
  'bg': 'Bulgarian', 'ca': 'Catalan', 'ceb': 'Cebuano', 'zh': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)', 'co': 'Corsican', 'hr': 'Croatian', 'cs': 'Czech',
  'da': 'Danish', 'nl': 'Dutch', 'en': 'English', 'eo': 'Esperanto', 'et': 'Estonian',
  'fi': 'Finnish', 'fr': 'French', 'fy': 'Frisian', 'gl': 'Galician', 'ka': 'Georgian',
  'de': 'German', 'el': 'Greek', 'gu': 'Gujarati', 'ht': 'Haitian Creole', 'ha': 'Hausa',
  'haw': 'Hawaiian', 'he': 'Hebrew', 'hi': 'Hindi', 'hmn': 'Hmong', 'hu': 'Hungarian',
  'is': 'Icelandic', 'ig': 'Igbo', 'id': 'Indonesian', 'ga': 'Irish', 'it': 'Italian',
  'ja': 'Japanese', 'jv': 'Javanese', 'kn': 'Kannada', 'kk': 'Kazakh', 'km': 'Khmer',
  'rw': 'Kinyarwanda', 'ko': 'Korean', 'ku': 'Kurdish', 'ky': 'Kyrgyz', 'lo': 'Lao',
  'lv': 'Latvian', 'lt': 'Lithuanian', 'lb': 'Luxembourgish', 'mk': 'Macedonian',
  'mg': 'Malagasy', 'ms': 'Malay', 'ml': 'Malayalam', 'mt': 'Maltese', 'mi': 'Maori',
  'mr': 'Marathi', 'mn': 'Mongolian', 'my': 'Myanmar (Burmese)', 'ne': 'Nepali',
  'no': 'Norwegian', 'ny': 'Nyanja (Chichewa)', 'or': 'Odia (Oriya)', 'ps': 'Pashto',
  'fa': 'Persian', 'pl': 'Polish', 'pt': 'Portuguese', 'pa': 'Punjabi', 'ro': 'Romanian',
  'ru': 'Russian', 'sm': 'Samoan', 'gd': 'Scots Gaelic', 'sr': 'Serbian', 'st': 'Sesotho',
  'sn': 'Shona', 'sd': 'Sindhi', 'si': 'Sinhala (Sinhalese)', 'sk': 'Slovak', 'sl': 'Slovenian',
  'so': 'Somali', 'es': 'Spanish', 'su': 'Sundanese', 'sw': 'Swahili', 'sv': 'Swedish',
  'tl': 'Tagalog (Filipino)', 'tg': 'Tajik', 'ta': 'Tamil', 'tt': 'Tatar', 'te': 'Telugu',
  'th': 'Thai', 'tr': 'Turkish', 'tk': 'Turkmen', 'uk': 'Ukrainian', 'ur': 'Urdu',
  'ug': 'Uyghur', 'uz': 'Uzbek', 'vi': 'Vietnamese', 'cy': 'Welsh', 'xh': 'Xhosa',
  'yi': 'Yiddish', 'yo': 'Yoruba', 'zu': 'Zulu'
};

// windowId -> timeoutId (for auto-close cleanup)
const activeWindows = new Map();

async function getUserTranslation(messageKey, substitutions = []) {
  const settings = await browser.storage.local.get(defaultSettings);
  const userLang = settings.userLang || 'auto';

  const BG_SUPPORTED = ['en', 'ru', 'tr', 'es', 'de', 'fr', 'it'];
  let currentLang = 'en';
  if (userLang === 'auto') {
    const uiLang = browser.i18n.getUILanguage().split('-')[0];
    currentLang = BG_SUPPORTED.includes(uiLang) ? uiLang : 'en';
  } else {
    currentLang = userLang;
  }

  try {
    const response = await fetch(`/_locales/${currentLang}/messages.json`);
    if (response.ok) {
      const translations = await response.json();
      if (translations[messageKey] && translations[messageKey].message) {
        let message = translations[messageKey].message;
        substitutions.forEach((sub, index) => {
          message = message.split(`$${index + 1}`).join(String(sub));
        });
        return message;
      }
    }
  } catch (error) {
    console.log('Error loading custom translations:', error);
  }

  return browser.i18n.getMessage(messageKey, substitutions);
}

browser.runtime.onInstalled.addListener(async (details) => {
  console.log("Extension installed/updated:", details.reason);
  const current = await browser.storage.local.get(defaultSettings);
  // Migrate users with the old 5-second default (issue #1: popup closed too fast).
  if (!Number.isFinite(current.windowDisplayTime) || current.windowDisplayTime < 10) {
    current.windowDisplayTime = 30;
  }
  await browser.storage.local.set(current);
  await browser.storage.local.remove(['pendingTranslations', 'translationWindowId']);
  updateContextMenu();
});

async function updateContextMenu() {
  const settings = await browser.storage.local.get(defaultSettings);
  const { recentLanguages } = await browser.storage.local.get('recentLanguages');
  const recents = recentLanguages || ['ru', 'en', 'es', 'fr', 'de'];

  const currentLang = settings.translateTo;
  const currentName = getLanguageName(currentLang);
  const mainTitle = await getUserTranslation("translateTo", [currentName]);

  try {
    await browser.menus.removeAll();

    // Primary: translate to current default language.
    browser.menus.create({
      id: "translate",
      title: mainTitle,
      contexts: ["selection"]
    });

    // Submenu parent for picking any other language at translate time.
    const chooseTitle = await getUserTranslation("translateToOther", []);
    browser.menus.create({
      id: "translate-choose",
      title: chooseTitle || "Translate to…",
      contexts: ["selection"]
    });

    // Quick picks: recent languages (excluding the current default).
    for (const code of recents) {
      if (code === currentLang || !supportedLanguages[code]) continue;
      browser.menus.create({
        id: `translate-to:${code}`,
        parentId: "translate-choose",
        title: getLanguageName(code),
        contexts: ["selection"]
      });
    }

    browser.menus.create({
      id: "translate-sep",
      parentId: "translate-choose",
      type: "separator",
      contexts: ["selection"]
    });

    // Full alphabetical list, grouped under "A–Z".
    const allCodes = Object.keys(supportedLanguages)
      .sort((a, b) => supportedLanguages[a].localeCompare(supportedLanguages[b]));
    for (const code of allCodes) {
      browser.menus.create({
        id: `translate-all:${code}`,
        parentId: "translate-choose",
        title: `${supportedLanguages[code]} (${code})`,
        contexts: ["selection"]
      });
    }

    console.log(`Context menu updated: ${mainTitle}`);
  } catch (error) {
    console.error("Error creating menu:", error);
  }
}

browser.menus.onClicked.addListener(async (info) => {
  if (!info.selectionText) return;
  const text = info.selectionText.trim();
  if (text.length === 0) return;

  const id = String(info.menuItemId);
  let overrideLang = null;

  if (id === "translate") {
    // use saved default
  } else if (id.startsWith("translate-to:") || id.startsWith("translate-all:")) {
    overrideLang = id.split(":")[1];
    if (!supportedLanguages[overrideLang]) return;
  } else {
    return;
  }

  try {
    const translation = await translateText(text, overrideLang);
    showNotification(translation);
    await openTranslationWindow(translation);
    if (overrideLang) {
      await updateRecentLanguages(overrideLang);
      updateContextMenu().catch(() => {});
    }
  } catch (err) {
    console.error("Translate flow failed:", err);
  }
});

function randomId() {
  return `tw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function openTranslationWindow(translation) {
  try {
    const settings = await browser.storage.local.get(defaultSettings);
    const displayTime = Number.isFinite(settings.windowDisplayTime)
      ? Math.max(5, Math.min(300, settings.windowDisplayTime))
      : 30;

    const id = randomId();

    // Enrich with language names so the window page doesn't need supportedLanguages.
    const enriched = {
      ...translation,
      sourceLangName: getLanguageName(translation.sourceLang),
      targetLangName: getLanguageName(translation.targetLang)
    };

    // Stash payload under its own id to avoid races between concurrent windows.
    const existing = (await browser.storage.local.get('pendingTranslations')).pendingTranslations || {};
    existing[id] = { translation: enriched, displayTime };
    await browser.storage.local.set({ pendingTranslations: existing });

    const url = browser.runtime.getURL(`translation-window.html?id=${encodeURIComponent(id)}`);
    const win = await browser.windows.create({
      url,
      type: 'popup',
      width: 550,
      height: 600,
      left: 100,
      top: 50
    });

    const timeoutId = setTimeout(() => { closeWindow(win.id).catch(() => {}); }, displayTime * 1000);
    activeWindows.set(win.id, { timeoutId, payloadId: id });

    console.log("Translation window opened:", win.id);
  } catch (error) {
    console.error("Error showing translation window:", error);
  }
}

async function closeWindow(windowId) {
  const entry = activeWindows.get(windowId);
  if (entry) {
    clearTimeout(entry.timeoutId);
    activeWindows.delete(windowId);
    const storage = await browser.storage.local.get('pendingTranslations');
    const pending = storage.pendingTranslations || {};
    if (pending[entry.payloadId]) {
      delete pending[entry.payloadId];
      await browser.storage.local.set({ pendingTranslations: pending });
    }
  }
  try { await browser.windows.remove(windowId); } catch (_) { /* already closed */ }
}

browser.windows.onRemoved.addListener((windowId) => {
  const entry = activeWindows.get(windowId);
  if (!entry) return;
  clearTimeout(entry.timeoutId);
  activeWindows.delete(windowId);
  browser.storage.local.get('pendingTranslations').then(({ pendingTranslations }) => {
    const pending = pendingTranslations || {};
    if (pending[entry.payloadId]) {
      delete pending[entry.payloadId];
      browser.storage.local.set({ pendingTranslations: pending });
    }
  });
});

async function translateText(text, targetLang = null) {
  try {
    const settings = await browser.storage.local.get(defaultSettings);
    const finalTargetLang = targetLang || settings.translateTo;

    const sourceLang = await detectLanguage(text);
    const translatedText = await translateWithGoogle(text, sourceLang, finalTargetLang);

    const translation = {
      original: text,
      translated: translatedText,
      sourceLang,
      targetLang: finalTargetLang,
      timestamp: Date.now(),
      translator: "google"
    };

    await browser.storage.local.set({ lastTranslation: translation });
    return translation;
  } catch (error) {
    console.error("Translation error:", error);
    showError("Translation failed: " + error.message);
    throw error;
  }
}

async function detectLanguage(text) {
  if (text.length < 2) return "auto";
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=ld&q=${encodeURIComponent(text)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Language detection failed: ${response.status}`);
    const data = await response.json();
    return data && data[2] ? data[2] : "auto";
  } catch (error) {
    console.error("Language detection error:", error);
    return "auto";
  }
}

async function translateWithGoogle(text, sourceLang, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Google API error: ${response.status}`);

  const data = await response.json();
  let translatedText = "";
  if (data && data[0]) {
    data[0].forEach(item => { if (item[0]) translatedText += item[0]; });
  }
  return preserveLineBreaks(translatedText || text, text);
}

function preserveLineBreaks(translatedText, originalText) {
  if (!originalText.includes('\n')) return translatedText;
  const originalLines = originalText.split('\n');
  const translatedLines = translatedText.split('\n');
  if (originalLines.length === translatedLines.length) return translatedLines.join('\n');
  return translatedText;
}

function getLanguageName(langCode) {
  return supportedLanguages[langCode] || langCode;
}

function showNotification(translation) {
  if (!browser.notifications) return;
  const sourceLangName = getLanguageName(translation.sourceLang);
  const targetLangName = getLanguageName(translation.targetLang);
  const truncate = (s, n = 80) => (s.length <= n ? s : s.substring(0, n - 3) + '...');

  browser.notifications.create({
    type: "basic",
    iconUrl: NOTIFICATION_ICON,
    title: `✅ ${sourceLangName} → ${targetLangName}`,
    message: `"${truncate(translation.original)}"\n↓\n"${truncate(translation.translated)}"`
  }).catch(err => console.error("Notification error:", err));
}

function showError(message) {
  if (!browser.notifications) return;
  browser.notifications.create({
    type: "basic",
    iconUrl: NOTIFICATION_ICON,
    title: "❌ Translation Error",
    message
  }).catch(() => {});
}

browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Only accept messages from this extension's own contexts.
  if (sender.id !== browser.runtime.id) return false;

  if (request.action === "getTranslation") {
    browser.storage.local.get("lastTranslation").then(sendResponse);
    return true;
  }

  if (request.action === "getSettings") {
    (async () => {
      const settings = await browser.storage.local.get(defaultSettings);
      const { recentLanguages } = await browser.storage.local.get("recentLanguages");
      sendResponse({
        settings,
        supportedLanguages,
        recentLanguages: recentLanguages || ['ru', 'en', 'es', 'fr', 'de']
      });
    })();
    return true;
  }

  if (request.action === "saveSettings") {
    (async () => {
      try {
        await browser.storage.local.set(request.settings);
        await updateRecentLanguages(request.settings.translateTo);
        await updateContextMenu();
        sendResponse({ success: true });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (request.action === "cancelAutoClose") {
    if (request.id) {
      for (const [wid, entry] of activeWindows) {
        if (entry.payloadId === request.id) {
          clearTimeout(entry.timeoutId);
          activeWindows.set(wid, { ...entry, timeoutId: null });
          break;
        }
      }
    }
    sendResponse({ success: true });
    return true;
  }

  if (request.action === "closeTranslationWindow") {
    let winId = sender.tab && sender.tab.windowId;
    if (winId === undefined && request.id) {
      for (const [wid, entry] of activeWindows) {
        if (entry.payloadId === request.id) { winId = wid; break; }
      }
    }
    if (winId !== undefined) closeWindow(winId).catch(() => {});
    sendResponse({ success: true });
    return true;
  }

  return false;
});

async function updateRecentLanguages(newLang) {
  if (!newLang) return;
  const storage = await browser.storage.local.get("recentLanguages");
  let recentLanguages = storage.recentLanguages || ['ru', 'en', 'es', 'fr', 'de'];
  recentLanguages = recentLanguages.filter(lang => lang !== newLang);
  recentLanguages.unshift(newLang);
  recentLanguages = recentLanguages.slice(0, 5);
  await browser.storage.local.set({ recentLanguages });
}
