// Helpers shared by the service worker, popup and options page.

import enMessages from './_locales/en/messages.json' with { type: 'json' };
import viMessages from './_locales/vi/messages.json' with { type: 'json' };

export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'vi']);
const MESSAGES = { en: enMessages, vi: viMessages };

export const DEFAULTS = Object.freeze({
  scope: 'all',            // 'all' = every window, 'window' = current window only
  showThumbnails: true,
  thumbWidth: 480,         // px width of stored thumbnails
  releaseToSwitch: true,   // switch when the shortcut's modifier key is released
  ctrlTab: true,           // take over Ctrl+Tab / Ctrl+Shift+Tab (needs the native helper)
  popupDelay: 150,         // ms Ctrl must be held before the thumbnail popup appears
  language: 'auto',        // 'auto', or a key of SUPPORTED_LANGUAGES
});

/**
 * chrome.i18n.getMessage() only follows the browser's UI display language
 * (chrome://settings/languages), which is often left at English even for
 * Vietnamese users. We pick our own locale instead, entirely locally (no
 * network calls, nothing leaves the device) unless the user picked one
 * explicitly in Options:
 *   1. The "language" setting, if it isn't "auto".
 *   2. The user's language preferences (navigator.languages / .language) -
 *      the actual signal for "can they read English".
 *   3. Time zone, as a last-resort stand-in for location.
 * This only affects our own pages (popup/options/setup); the extension's
 * name and command descriptions in chrome://extensions still follow
 * Chrome's own UI language, which extensions can't override.
 */
function detectLocale() {
  const prefs = [
    ...(typeof navigator !== 'undefined' && navigator.languages ? navigator.languages : []),
    typeof navigator !== 'undefined' ? navigator.language : '',
    chrome.i18n.getUILanguage(),
  ];
  for (const p of prefs) {
    const short = (p || '').toLowerCase().slice(0, 2);
    if (MESSAGES[short]) return short;
  }
  try {
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Ho_Chi_Minh') return 'vi';
  } catch {
    // Intl unavailable or timezone lookup failed: fall through to English.
  }
  return 'en';
}

let LOCALE = 'en';

async function resolveLocale() {
  const { language } = await chrome.storage.sync.get({ language: DEFAULTS.language });
  return MESSAGES[language] ? language : detectLocale();
}

/** Resolves once the correct locale (setting or auto-detected) is known; await before the first render. */
export const localeReady = resolveLocale().then((l) => { LOCALE = l; });

/** Re-reads the language setting, e.g. after the user changes it in Options. */
export async function refreshLocale() {
  LOCALE = await resolveLocale();
  return LOCALE;
}

export function getMessage(key, substitutions = []) {
  const entry = MESSAGES[LOCALE]?.[key] || MESSAGES.en[key];
  if (!entry) return '';
  const subs = Array.isArray(substitutions) ? substitutions : substitutions != null ? [substitutions] : [];
  let text = entry.message;
  if (entry.placeholders) {
    for (const [name, def] of Object.entries(entry.placeholders)) {
      const idx = Number(String(def.content).replace('$', '')) - 1;
      text = text.split(`$${name.toUpperCase()}$`).join(subs[idx] ?? '');
    }
  }
  return text;
}

export const NATIVE_HOST = 'com.recenttabs.switcher';

// Address of the GitHub Pages site in docs/ (download page for the Windows Ctrl+Tab helper).
export const HELPER_PAGE = 'https://phongbv.github.io/recent-tabs/';

/**
 * Direct download link for the helper, derived from the GitHub Pages address above
 * (https://<user>.github.io/<repo>/ -> that repo's latest release). Null until HELPER_PAGE is set.
 */
export function helperUrls(page = HELPER_PAGE) {
  try {
    const u = new URL(page);
    if (!u.hostname.endsWith('.github.io')) return null;
    const owner = u.hostname.split('.')[0];
    const repo = u.pathname.split('/').filter(Boolean)[0] || u.hostname;
    return { exe: `https://github.com/${owner}/${repo}/releases/latest/download/recent-tabs-host.exe`, page };
  } catch {
    return null;
  }
}

export async function getSettings() {
  return { ...DEFAULTS, ...(await chrome.storage.sync.get(DEFAULTS)) };
}

/**
 * Localizes static page text. Elements are matched by data-i18n* attributes,
 * whose value is a key in _locales/<lang>/messages.json:
 *   data-i18n             -> textContent
 *   data-i18n-html        -> innerHTML (for text with embedded <kbd>/<b>/<i> markup)
 *   data-i18n-placeholder -> placeholder attribute
 *   data-i18n-title       -> title attribute
 *   data-i18n-aria-label  -> aria-label attribute
 */
export function applyI18n(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = getMessage(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-html]')) {
    el.innerHTML = getMessage(el.dataset.i18nHtml);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.placeholder = getMessage(el.dataset.i18nPlaceholder);
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.title = getMessage(el.dataset.i18nTitle);
  }
  for (const el of root.querySelectorAll('[data-i18n-aria-label]')) {
    el.setAttribute('aria-label', getMessage(el.dataset.i18nAriaLabel));
  }
}

export const THUMB_PREFIX = 'thumb:';
export const thumbKey = (tabId) => THUMB_PREFIX + tabId;

/**
 * Sort tabs most-recently-used first. `activity` holds timestamps recorded by the
 * service worker (tab activation and window focus); `tab.lastAccessed` is used as
 * a fallback so the order is right even before the worker has seen any events.
 */
export function sortByRecency(tabs, activity = {}) {
  const score = (t) => Math.max(t.lastAccessed || 0, activity[t.id] || 0);
  return tabs.slice().sort((a, b) => score(b) - score(a));
}

/**
 * The switcher's tab list: MRU order, with the active tab of `windowId` first.
 * Used by both the popup and the service worker so their indexes agree.
 */
export async function getSwitcherTabs(scope, windowId, activity = {}) {
  const tabs = sortByRecency(
    await chrome.tabs.query(scope === 'window' && windowId != null ? { windowId } : {}),
    activity,
  );
  const cur = tabs.findIndex((t) => t.active && t.windowId === windowId);
  if (cur > 0) tabs.unshift(...tabs.splice(cur, 1));
  return tabs;
}

export function faviconFor(tab, size = 32) {
  if (tab.favIconUrl && /^(https?|data):/.test(tab.favIconUrl)) return tab.favIconUrl;
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', tab.pendingUrl || tab.url || '');
  url.searchParams.set('size', String(size));
  return url.href;
}

const GLYPHS = { '⌥': 'Alt', '⌘': 'Meta', '⌃': 'Control', '⇧': 'Shift' };
const NAMES = { alt: 'Alt', option: 'Alt', ctrl: 'Control', macctrl: 'Control', command: 'Meta', shift: 'Shift' };

/**
 * Parse a shortcut string from chrome.commands.getAll(), e.g. "Alt+Q" (Windows/Linux)
 * or "⌥Q" (macOS). `holdMods` are the modifiers the user keeps pressed while cycling.
 */
export function parseShortcut(str = '') {
  const mods = new Set();
  let key = '';
  const s = (str || '').trim();
  if (s.includes('+')) {
    const parts = s.split('+');
    key = parts.pop();
    for (const p of parts) {
      const m = NAMES[p.trim().toLowerCase()];
      if (m) mods.add(m);
    }
  } else {
    for (const ch of s) {
      if (GLYPHS[ch]) mods.add(GLYPHS[ch]);
      else key += ch;
    }
  }
  const holdMods = [...mods].filter((m) => m !== 'Shift' || mods.size === 1);
  return { text: s, mods, holdMods, key: key.trim() };
}
