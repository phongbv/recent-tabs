import { getSettings, getSwitcherTabs, thumbKey, THUMB_PREFIX, faviconFor, parseShortcut, applyI18n, getMessage, localeReady } from './shared.js';

await localeReady;
applyI18n();

const grid = document.getElementById('grid');
const search = document.getElementById('search');
const countEl = document.getElementById('count');
const hint = document.getElementById('hint');
const tpl = document.getElementById('card-tpl');

const port = chrome.runtime.connect({ name: 'switcher' });
// Messages from the service worker can arrive before the tab list is loaded.
let handleMessage = null;
const earlyMessages = [];
port.onMessage.addListener((msg) => (handleMessage ? handleMessage(msg) : earlyMessages.push(msg)));

const [settings, win, commands, session] = await Promise.all([
  getSettings(),
  chrome.windows.getCurrent(),
  chrome.commands.getAll(),
  chrome.storage.session.get('activity'),
]);

const shortcut = parseShortcut(commands.find((c) => c.name === 'open-switcher')?.shortcut);
const reverseWithShift = !shortcut.mods.has('Shift');

// The tab you're on always comes first, so the preselected card is "the previous tab".
let allTabs = await getSwitcherTabs(settings.scope, win.id, session.activity || {});

const multiWindow = new Set(allTabs.map((t) => t.windowId)).size > 1;
const thumbs = settings.showThumbnails
  ? await chrome.storage.session.get(allTabs.map((t) => thumbKey(t.id)))
  : {};

let view = allTabs;
let sel = Math.min(1, view.length - 1);
// "Hold mode": while the shortcut's modifier stays pressed, releasing it switches tabs.
let armed = settings.releaseToSwitch && shortcut.holdMods.length > 0;
let ctrlTabMode = false; // opened by Ctrl+Tab through the native helper

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function hostOf(url = '') {
  try {
    const u = new URL(url);
    return u.protocol.startsWith('http') ? u.hostname.replace(/^www\./, '') : u.protocol + '//' + u.host + u.pathname;
  } catch {
    return url;
  }
}

function setShot(card, src) {
  const shot = card.querySelector('.shot');
  if (src) {
    shot.src = src;
    card.classList.add('has-shot');
  } else {
    shot.removeAttribute('src');
    card.classList.remove('has-shot');
  }
}

function buildCard(tab, idx) {
  const card = tpl.content.firstElementChild.cloneNode(true);
  applyI18n(card);
  card.dataset.idx = idx;
  card.dataset.tabId = tab.id;
  const fav = faviconFor(tab, 32);
  card.querySelector('.fav').src = fav;
  card.querySelector('.bigfav').src = fav;
  card.querySelector('.title').textContent = tab.title || tab.url || getMessage('popupUntitled');
  card.querySelector('.host').textContent = hostOf(tab.pendingUrl || tab.url);
  card.title = `${tab.title || ''}\n${tab.url || ''}`;

  const badges = card.querySelector('.badges');
  const addBadge = (text) => {
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = text;
    badges.append(b);
  };
  if (tab.active && tab.windowId === win.id) addBadge(getMessage('popupBadgeCurrent'));
  else if (multiWindow && tab.windowId !== win.id) addBadge(getMessage('popupBadgeOtherWindow'));
  if (tab.audible) addBadge('🔊');
  if (tab.pinned) addBadge(getMessage('popupBadgePinned'));

  setShot(card, thumbs[thumbKey(tab.id)]);
  return card;
}

function render() {
  grid.replaceChildren();
  if (!view.length) {
    const p = document.createElement('div');
    p.className = 'empty';
    p.textContent = getMessage(search.value ? 'popupNoMatchingTabs' : 'popupNoTabs');
    grid.append(p);
  } else {
    grid.append(...view.map(buildCard));
  }
  const word = getMessage(view.length === 1 ? 'popupTabSingular' : 'popupTabPlural');
  countEl.textContent = `${view.length} ${word}`;
  updateSelection();
}

function updateSelection() {
  for (const c of grid.querySelectorAll('.card.selected')) {
    c.classList.remove('selected');
    c.setAttribute('aria-selected', 'false');
  }
  const card = grid.children[sel];
  if (card?.classList.contains('card')) {
    card.classList.add('selected');
    card.setAttribute('aria-selected', 'true');
    card.scrollIntoView({ block: 'nearest' });
  }
}

function renderHint() {
  const k = (s) => `<kbd>${s}</kbd>`;
  const parts = [];
  if (ctrlTabMode) {
    parts.push(getMessage('popupHintCtrlTabMode', [k('Ctrl'), k('Tab'), k('Shift+Tab')]));
  } else if (shortcut.text) {
    const mods = shortcut.holdMods.join('+');
    if (armed) {
      parts.push(reverseWithShift
        ? getMessage('popupHintCycleArmedReverse', [k(mods), k(shortcut.key), k('Shift')])
        : getMessage('popupHintCycleArmed', [k(mods), k(shortcut.key)]));
    } else {
      parts.push(getMessage('popupHintOpens', [k(shortcut.text)]));
    }
  } else {
    parts.push(getMessage('popupHintNoShortcut'));
  }
  parts.push(
    getMessage('popupHintEnterSwitch', [k('Enter')]),
    getMessage('popupHintDelClose', [k('Del')]),
    getMessage('popupHintEscCancel', [k('Esc')]),
  );
  hint.innerHTML = parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const columns = () => getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1;

function move(delta, wrap = true) {
  const n = view.length;
  if (!n) return;
  const next = sel + delta;
  if (wrap) sel = ((next % n) + n) % n;
  else if (next >= 0 && next < n) sel = next;
  updateSelection();
}

let committing = false;
async function commit(idx = sel) {
  const tab = view[idx];
  if (!tab || committing) return;
  committing = true;
  try {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== win.id) await chrome.windows.update(tab.windowId, { focused: true });
  } finally {
    window.close();
  }
}

async function closeTab(idx = sel) {
  const tab = view[idx];
  if (!tab) return;
  await chrome.tabs.remove(tab.id).catch(() => {});
  allTabs = allTabs.filter((t) => t.id !== tab.id);
  view = view.filter((t) => t.id !== tab.id);
  sel = Math.min(sel, view.length - 1);
  render();
}

function applyFilter() {
  const q = search.value.trim().toLowerCase();
  view = q
    ? allTabs.filter((t) => `${t.title} ${t.url}`.toLowerCase().includes(q))
    : allTabs;
  sel = q ? 0 : Math.min(1, view.length - 1);
  render();
}

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

const MOD_KEYS = { Alt: 'Alt', Control: 'Control', Meta: 'Meta', Shift: 'Shift' };
const holdModsDown = (e) => shortcut.holdMods.some((m) => e.getModifierState(m));

function disarm() {
  if (!armed) return;
  armed = false;
  renderHint();
}

function isCycleKey(e) {
  const key = shortcut.key;
  if (!key || !shortcut.holdMods.length) return false;
  if (!shortcut.holdMods.every((m) => e.getModifierState(m))) return false;
  if (/^[a-z]$/i.test(key)) return e.code === `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return e.code === `Digit${key}`;
  return e.key.toLowerCase() === key.toLowerCase() || e.code.toLowerCase() === key.toLowerCase();
}

document.addEventListener('keydown', (e) => {
  if (isCycleKey(e)) {
    e.preventDefault();
    move(reverseWithShift && e.shiftKey ? -1 : 1);
    return;
  }
  if (!MOD_KEYS[e.key] && !holdModsDown(e)) disarm();

  const searching = search.value.length > 0;
  switch (e.key) {
    case 'ArrowRight': if (searching) return; move(1); break;
    case 'ArrowLeft': if (searching) return; move(-1); break;
    case 'ArrowDown': move(columns(), false); break;
    case 'ArrowUp': move(-columns(), false); break;
    case 'Tab': move(e.shiftKey ? -1 : 1); break;
    case 'Enter': commit(); break;
    case 'Delete': closeTab(); break;
    case 'Escape':
      if (searching) { search.value = ''; applyFilter(); } else window.close();
      break;
    default: return;
  }
  e.preventDefault();
}, true);

document.addEventListener('keyup', (e) => {
  if (armed && MOD_KEYS[e.key] && shortcut.holdMods.includes(MOD_KEYS[e.key]) && !holdModsDown(e)) {
    commit();
  }
});

// If the modifier was already released before the popup opened, the first mouse
// event tells us so; from then on the popup behaves as a normal picker.
for (const type of ['mousemove', 'mousedown']) {
  document.addEventListener(type, (e) => { if (!holdModsDown(e)) disarm(); });
}

search.addEventListener('input', applyFilter);

grid.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  const idx = +card.dataset.idx;
  if (e.target.closest('.close')) closeTab(idx);
  else commit(idx);
});

grid.addEventListener('auxclick', (e) => {
  const card = e.target.closest('.card');
  if (card && e.button === 1) closeTab(+card.dataset.idx);
});

// Hover selects a card, but only after the mouse really moves. Chrome fires
// mousemove when the popup opens (or re-renders) under a resting pointer, which
// would otherwise override the Ctrl+Tab selection.
let lastMouse = null;
grid.addEventListener('mousemove', (e) => {
  const moved = lastMouse && Math.abs(e.screenX - lastMouse.x) + Math.abs(e.screenY - lastMouse.y) > 2;
  lastMouse = { x: e.screenX, y: e.screenY };
  if (!moved) return;
  const card = e.target.closest('.card');
  if (card && +card.dataset.idx !== sel) {
    sel = +card.dataset.idx;
    updateSelection();
  }
});

// Messages from the service worker:
//  cycle  - Alt+Q pressed again but Chrome handled it instead of the popup
//  select - Ctrl+Tab / Ctrl+Shift+Tab via the native helper (absolute position)
//  commit - Ctrl released
//  close  - Esc during Ctrl+Tab, or the switch already happened
handleMessage = (msg) => {
  switch (msg?.type) {
    case 'cycle':
      move(msg.dir || 1);
      break;
    case 'select': {
      armed = false; // Ctrl release is reported by the helper, not by Alt keyup
      if (!ctrlTabMode) { ctrlTabMode = true; renderHint(); }
      // Cards stay newest to oldest (the worker sends that order); only the highlight follows the walk.
      const pos = new Map(msg.order.map((id, i) => [id, i]));
      const rank = (t) => pos.get(t.id) ?? Infinity;
      const sorted = allTabs.slice().sort((a, b) => rank(a) - rank(b));
      if (search.value || sorted.some((t, i) => t !== allTabs[i])) {
        search.value = '';
        allTabs = view = sorted;
        render();
      }
      const idx = view.findIndex((t) => t.id === msg.targetId);
      if (idx >= 0) { sel = idx; updateSelection(); }
      break;
    }
    case 'commit':
      commit();
      break;
    case 'close':
      window.close();
      break;
  }
};
earlyMessages.splice(0).forEach(handleMessage);

// Live-update thumbnails as they're captured (e.g. the current tab, captured below).
chrome.storage.session.onChanged.addListener((changes) => {
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (!key.startsWith(THUMB_PREFIX)) continue;
    thumbs[key] = newValue;
    const card = grid.querySelector(`.card[data-tab-id="${key.slice(THUMB_PREFIX.length)}"]`);
    if (card) setShot(card, newValue);
  }
});

render();
renderHint();
search.focus();
if (settings.showThumbnails) port.postMessage({ type: 'capture', windowId: win.id });
