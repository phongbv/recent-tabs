// Helpers shared by the service worker, popup and options page.

export const DEFAULTS = Object.freeze({
  scope: 'all',            // 'all' = every window, 'window' = current window only
  showThumbnails: true,
  thumbWidth: 480,         // px width of stored thumbnails
  releaseToSwitch: true,   // switch when the shortcut's modifier key is released
  ctrlTab: true,           // take over Ctrl+Tab / Ctrl+Shift+Tab (needs the native helper)
  popupDelay: 150,         // ms Ctrl must be held before the thumbnail popup appears
});

export const NATIVE_HOST = 'com.recenttabs.switcher';

// Download page for the Windows Ctrl+Tab helper (the GitHub Pages site in docs/),
// e.g. 'https://<github-user>.github.io/<repo>/'. Shown on the options page when the
// helper isn't installed; leave empty to show plain text instead of a link.
export const HELPER_PAGE = '';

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
