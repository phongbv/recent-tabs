import { getSettings, sortByRecency, getSwitcherTabs, thumbKey, THUMB_PREFIX, NATIVE_HOST, getMessage, localeReady, refreshLocale } from './shared.js';

// ---------------------------------------------------------------------------
// Activity tracking (MRU order). Persisted in storage.session so it survives
// service-worker restarts but is cleared when the browser closes.
// ---------------------------------------------------------------------------

let activity = {};
const activityReady = chrome.storage.session
  .get('activity')
  .then((r) => { activity = { ...(r.activity || {}), ...activity }; });

let saveTimer;
function saveActivity() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => chrome.storage.session.set({ activity }), 150);
}

async function touch(tabId) {
  await activityReady;
  activity[tabId] = Date.now();
  saveActivity();
}

async function forget(tabId) {
  await activityReady;
  delete activity[tabId];
  saveActivity();
}

// ---------------------------------------------------------------------------
// Thumbnail capture
// ---------------------------------------------------------------------------

const CAPTURE_INTERVAL_MS = 550; // Chrome allows ~2 captureVisibleTab calls per second
const UNCAPTURABLE = /^(chrome|chrome-untrusted|devtools|edge|about|view-source):|^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const captureTimers = new Map();
let captureChain = Promise.resolve();
let lastCaptureAt = 0;

function scheduleCapture(windowId, delay = 350) {
  clearTimeout(captureTimers.get(windowId));
  captureTimers.set(windowId, setTimeout(() => {
    captureTimers.delete(windowId);
    captureWindow(windowId);
  }, delay));
}

function captureWindow(windowId) {
  captureChain = captureChain.then(() => doCapture(windowId)).catch(() => {});
  return captureChain;
}

async function doCapture(windowId) {
  const { showThumbnails, thumbWidth } = await getSettings();
  if (!showThumbnails) return;

  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab || UNCAPTURABLE.test(tab.url || '')) return;

  const wait = lastCaptureAt + CAPTURE_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCaptureAt = Date.now();

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 85 });
  } catch {
    return; // minimized window, restricted page, etc.
  }

  // Make sure the user didn't switch away while we were capturing.
  const [still] = await chrome.tabs.query({ active: true, windowId });
  if (!still || still.id !== tab.id) return;

  await storeThumb(tab.id, await downscale(dataUrl, thumbWidth));
}

async function downscale(dataUrl, width) {
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  const w = Math.min(width, bmp.width);
  const h = Math.round((bmp.height * w) / bmp.width);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(out);
  });
}

async function storeThumb(tabId, dataUrl) {
  const item = { [thumbKey(tabId)]: dataUrl };
  try {
    await chrome.storage.session.set(item);
  } catch {
    // Quota exceeded: drop thumbnails of the least recently used half of the tabs.
    await evictOldThumbs();
    await chrome.storage.session.set(item).catch(() => {});
  }
}

async function evictOldThumbs() {
  await activityReady;
  const tabs = sortByRecency(await chrome.tabs.query({}), activity);
  const stale = tabs.slice(Math.floor(tabs.length / 2)).map((t) => thumbKey(t.id));
  await chrome.storage.session.remove(stale);
}

async function clearAllThumbs() {
  const all = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(THUMB_PREFIX)));
}

async function captureAllWindows() {
  const wins = await chrome.windows.getAll({ windowTypes: ['normal', 'popup'] });
  for (const w of wins) if (w.state !== 'minimized') captureWindow(w.id);
}

// ---------------------------------------------------------------------------
// Switching
// ---------------------------------------------------------------------------

async function activateTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function switchToPrevious() {
  const [{ scope }, [current]] = await Promise.all([
    getSettings(),
    chrome.tabs.query({ active: true, lastFocusedWindow: true }),
  ]);
  await activityReady;
  const query = scope === 'window' && current ? { windowId: current.windowId } : {};
  const tabs = sortByRecency(await chrome.tabs.query(query), activity);
  const target = tabs.find((t) => t.id !== current?.id);
  if (target) await activateTab(target);
}

// Open popup instance (connected via a port) so repeated shortcut presses can cycle.
let popupPort = null;
let popupForSession = false; // a Ctrl+Tab session asked for the popup to open

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'switcher') return;
  const closeNow = !session && popupForSession;
  popupForSession = false;
  if (closeNow) {
    // Ctrl was released (or Esc pressed) before the popup finished opening.
    port.postMessage({ type: 'close' });
    return;
  }
  popupPort = port;
  if (session) {
    session.popupShown = true;
    syncPopup(session);
  }
  port.onMessage.addListener((msg) => {
    if (msg?.type === 'capture') captureWindow(msg.windowId);
  });
  port.onDisconnect.addListener(() => {
    if (popupPort === port) popupPort = null;
  });
});

// ---------------------------------------------------------------------------
// Ctrl+Tab via the native helper (see native-host/). The helper swallows
// Ctrl+Tab / Ctrl+Shift+Tab while the browser is focused and reports each press,
// plus the Ctrl release. A quick tap switches immediately; holding Ctrl shows
// the thumbnail popup after `popupDelay` ms.
// ---------------------------------------------------------------------------

let session = null; // { reverse, steps, base: Promise<{tabs, start, display}>, popupTimer, popupShown }

// Frozen MRU order from the last Ctrl+Tab switch, so repeated Ctrl+Shift+Tab presses
// walk back through history (e -> d -> c -> a) instead of re-sorting after every
// switch. Valid only while the active tab is still the one the walk landed on.
let walk = null; // { ids: number[], pos }

async function sessionBase(reverse) {
  const [{ scope }, [cur]] = await Promise.all([
    getSettings(),
    chrome.tabs.query({ active: true, lastFocusedWindow: true }),
  ]);
  await activityReady;
  const fresh = await getSwitcherTabs(scope, cur?.windowId, activity);
  if (reverse && walk && cur && walk.ids[walk.pos] === cur.id) {
    const byId = new Map(fresh.map((t) => [t.id, t]));
    const kept = walk.ids.map((id) => byId.get(id)).filter(Boolean);
    const keptIds = new Set(kept.map((t) => t.id));
    const tabs = [...kept, ...fresh.filter((t) => !keptIds.has(t.id))]; // new tabs go last
    const pos = tabs.findIndex((t) => t.id === cur.id);
    if (pos >= 0) return { tabs, start: pos, display: fresh };
  }
  // `tabs` is the order we step through; `display` is what the popup shows
  // (always newest to oldest, current tab first).
  return { tabs: fresh, start: 0, display: fresh };
}

const targetIndex = (base, steps) => {
  const n = base.tabs.length;
  return (((base.start + steps) % n) + n) % n;
};

// Tell the open popup the session's tab order and which tab is selected.
function syncPopup(s) {
  s.base.then((base) => {
    if (!s.popupShown || !popupPort || !base.tabs.length) return;
    popupPort.postMessage({
      type: 'select',
      order: base.display.map((t) => t.id),
      targetId: base.tabs[targetIndex(base, s.steps)].id,
    });
  });
}

function onNativeTab(shift) {
  if (!session) {
    // The key that starts the session moves back through history; the other key
    // moves forward again. So Ctrl+Tab and Ctrl+Shift+Tab both start by going back.
    const s = (session = { reverse: shift, steps: 0, base: sessionBase(shift), popupTimer: null, popupShown: !!popupPort });
    if (!s.popupShown) {
      getSettings().then(({ popupDelay }) => {
        if (session !== s) return;
        s.popupTimer = setTimeout(() => {
          if (session !== s) return;
          popupForSession = true;
          chrome.action.openPopup()
            // Popup connects before this resolves; clear the flag so a later manual open isn't closed.
            .then(() => setTimeout(() => { if (!session) popupForSession = false; }, 1000))
            .catch(() => { popupForSession = false; });
        }, popupDelay);
      });
    }
    // Refresh the current tab's thumbnail while it's still visible.
    chrome.windows.getLastFocused().then((w) => captureWindow(w.id)).catch(() => {});
  }
  session.steps += shift === session.reverse ? 1 : -1;
  if (session.popupShown) syncPopup(session);
}

async function onNativeCtrlUp() {
  const s = session;
  session = null;
  if (!s) return;
  clearTimeout(s.popupTimer);
  const base = await s.base; // also lets pending popup 'select' messages go out first
  if (!base.tabs.length) return;
  const idx = targetIndex(base, s.steps);
  if (idx !== base.start) walk = { ids: base.tabs.map((t) => t.id), pos: idx };
  if (s.popupShown && popupPort) {
    popupPort.postMessage({ type: 'commit' });
    popupPort = null; // it's closing; don't let the next Ctrl+Tab talk to it
    return;
  }
  if (idx !== base.start) await activateTab(base.tabs[idx]).catch(() => {});
}

function onNativeCancel() {
  const s = session;
  session = null;
  if (!s) return;
  clearTimeout(s.popupTimer);
  // If the popup is still opening, popupForSession stays set and onConnect closes it.
  if (s.popupShown && popupPort) {
    popupPort.postMessage({ type: 'close' });
    popupPort = null;
  }
}

let nativePort = null;
let nativeState = { connected: false, error: null };

// Orange "!" on the toolbar icon while Ctrl+Tab is enabled but the helper isn't running.
async function updateBadge() {
  await localeReady;
  const { ctrlTab } = await getSettings();
  const missing = ctrlTab && !nativeState.connected && !nativeState.connecting;
  chrome.action.setBadgeText({ text: missing ? '!' : '' });
  if (missing) chrome.action.setBadgeBackgroundColor({ color: '#F97316' });
  chrome.action.setTitle({
    title: getMessage(missing ? 'badgeTitleMissing' : 'appName'),
  });
}

function connectNative() {
  if (nativePort) return;
  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (e) {
    nativeState = { connected: false, error: e.message };
    updateBadge();
    return;
  }
  nativePort = port;
  nativeState = { connected: false, error: null, connecting: true };
  updateBadge();
  port.onMessage.addListener((msg) => {
    switch (msg?.t) {
      case 'hello':
        nativeState = { connected: true, error: null, version: msg.version, browser: msg.browser };
        port.postMessage({ t: 'config', enabled: true });
        updateBadge();
        break;
      case 'tab': onNativeTab(!!msg.shift); break;
      case 'ctrlup': onNativeCtrlUp(); break;
      case 'cancel': onNativeCancel(); break;
      case 'error': nativeState.error = msg.message; break;
    }
  });
  port.onDisconnect.addListener(() => {
    const wasConnected = nativeState.connected;
    nativeState = { connected: false, error: chrome.runtime.lastError?.message || 'Helper exited' };
    if (nativePort === port) nativePort = null;
    session = null;
    updateBadge();
    // Restart a helper that crashed; don't loop if it isn't installed.
    if (wasConnected) setTimeout(() => getSettings().then((s) => s.ctrlTab && connectNative()), 3000);
  });
}

function disconnectNative() {
  nativePort?.disconnect();
  nativePort = null;
  session = null;
  nativeState = { connected: false, error: 'Disabled in options' };
  updateBadge();
}

getSettings().then((s) => { if (s.ctrlTab) connectNative(); });

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'nativeStatus') return;
  (async () => {
    if ((await getSettings()).ctrlTab && !nativePort) connectNative();
    for (let i = 0; i < 20 && nativeState.connecting; i++) await sleep(100);
    sendResponse(nativeState);
  })();
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'switch-to-previous') {
    await switchToPrevious();
  } else if (command === 'open-switcher') {
    if (popupPort) {
      // Chrome handled the shortcut itself instead of passing the key to the popup.
      popupPort.postMessage({ type: 'cycle', dir: 1 });
      return;
    }
    try {
      await chrome.action.openPopup();
    } catch {
      // No focused normal window to anchor the popup to: just flip to the last tab.
      await switchToPrevious();
    }
  }
});

// ---------------------------------------------------------------------------
// Tab / window events
// ---------------------------------------------------------------------------

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  touch(tabId);
  // Switching tabs any other way ends a Ctrl+Shift+Tab history walk.
  if (walk && walk.ids[walk.pos] !== tabId) walk = null;
  scheduleCapture(windowId);
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.active && change.status === 'complete') scheduleCapture(tab.windowId, 500);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  forget(tabId);
  chrome.storage.session.remove(thumbKey(tabId));
});

chrome.tabs.onReplaced.addListener(async (addedId, removedId) => {
  await activityReady;
  if (activity[removedId]) activity[addedId] = activity[removedId];
  delete activity[removedId];
  saveActivity();
  const key = thumbKey(removedId);
  const { [key]: thumb } = await chrome.storage.session.get(key);
  if (thumb) await storeThumb(addedId, thumb);
  await chrome.storage.session.remove(key);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (!tab) return;
  touch(tab.id);
  scheduleCapture(windowId);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  if (changes.showThumbnails?.newValue === false) clearAllThumbs();
  if (changes.ctrlTab) changes.ctrlTab.newValue === false ? disconnectNative() : connectNative();
  if (changes.language) refreshLocale().then(updateBadge);
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  captureAllWindows();
  if (reason !== 'install') return;
  // Give the connection attempt a moment, then ask for the helper only if it's missing.
  for (let i = 0; i < 30 && !nativeState.connected && !nativeState.error; i++) await sleep(100);
  if (!nativeState.connected) chrome.tabs.create({ url: chrome.runtime.getURL('setup.html') });
});
chrome.runtime.onStartup.addListener(captureAllWindows);
