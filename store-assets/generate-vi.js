// Vietnamese-language variant of generate.js, for the Chrome Web Store listing's
// Vietnamese screenshots. Generates screenshot-1..4-vi.png (1280x800),
// promo-small-vi.png (440x280) and promo-marquee-vi.png (1400x560) into this folder.
//
// The switcher popup and options dialog are rendered with the extension's real
// popup.css/options.html markup, localized using extension/_locales/vi/messages.json
// (the same strings the extension itself shows in Vietnamese). The fictional
// background websites are left in English, same as most apps' localized screenshots.
//
// Usage:  npm i playwright-core   (once, in this folder)
//         set CHROME=path\to\chrome.exe   (optional; defaults to installed Chrome/Edge)
//         node generate-vi.js

const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = __dirname;
const POPUP_CSS = fs.readFileSync(path.join(ROOT, 'extension/popup.css'), 'utf8');
const OPTIONS_HTML = fs.readFileSync(path.join(ROOT, 'extension/options.html'), 'utf8');
const ICON_SVG = fs.readFileSync(path.join(ROOT, 'extension/icons/src/icon.svg'), 'utf8');
const ICON_SMALL_SVG = fs.readFileSync(path.join(ROOT, 'extension/icons/src/icon-small.svg'), 'utf8');

// Vietnamese UI strings, straight from the extension's own translation file, so the
// mockups always match what the extension actually shows.
const VI_MESSAGES = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/_locales/vi/messages.json'), 'utf8'));
const vi = (key) => VI_MESSAGES[key]?.message ?? key;

/** Fills in every data-i18n*="key" element in a static HTML string with the Vietnamese text. */
function localizeStaticHtml(html) {
  html = html.replace(/data-i18n="([A-Za-z0-9]+)"([^>]*)>([^<]*)</g, (_m, key, attrs) => `data-i18n="${key}"${attrs}>${vi(key)}<`);
  html = html.replace(/(<span data-i18n-html="([A-Za-z0-9]+)">)[\s\S]*?(<\/span>)/g, (_m, open, key, close) => `${open}${vi(key)}${close}`);
  return html;
}

const C = {
  ink: '#1E1B4B',
  indigo: '#4F46E5',
  periwinkle: '#A5B4FC',
  orange: '#F97316',
  paper: '#EEF0FF',
  muted: '#4B4F7A',
};
const DISPLAY = `'Bahnschrift', 'DIN Alternate', 'Segoe UI', sans-serif`;
const TEXT = `'Segoe UI', system-ui, sans-serif`;

const svgUrl = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------
// Fictional websites
// ---------------------------------------------------------------------------

const SITES = {
  docs:    { title: 'Q3 planning – Pagewright Docs',        host: 'docs.pagewright.app', path: '/d/q3-planning', color: '#2563EB', letter: 'P' },
  kanban:  { title: 'Sprint 24 board – Taskline',           host: 'taskline.io',         path: '/team/sprint-24', color: '#7C3AED', letter: 'T' },
  mail:    { title: 'Inbox (12) – Mailroom',                host: 'mailroom.com',        path: '/inbox', color: '#DC2626', letter: 'M' },
  code:    { title: 'Fix retry backoff #482 – Codeyard',    host: 'codeyard.dev',        path: '/acme/api/pull/482', color: '#1F2937', letter: 'C' },
  map:     { title: 'Ridge loop trail – Fieldnotes',        host: 'fieldnotes.map',      path: '/trails/ridge-loop', color: '#059669', letter: 'F' },
  sheet:   { title: 'Household budget 2026 – Ledger',       host: 'ledger.sheets',       path: '/s/budget-2026', color: '#16A34A', letter: 'L' },
  recipe:  { title: 'Lemon herb chicken – Recipe Box',      host: 'recipebox.kitchen',   path: '/lemon-herb-chicken', color: '#EA580C', letter: 'R' },
  flights: { title: 'Flights to Lisbon – Skyfare',          host: 'skyfare.travel',      path: '/search?to=LIS', color: '#0891B2', letter: 'S' },
  news:    { title: 'Morning briefing – The Daily Brief',   host: 'dailybrief.news',     path: '/today', color: '#B45309', letter: 'D' },
};
for (const s of Object.values(SITES)) {
  s.favicon = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${s.color}"/><text x="16" y="22.5" font-family="Segoe UI, sans-serif" font-size="19" font-weight="700" fill="#fff" text-anchor="middle">${s.letter}</text></svg>`);
}

const bar = (w, h = 10, c = '#D7DAE3', extra = '') => `<div style="width:${w};height:${h}px;border-radius:${h / 2}px;background:${c};${extra}"></div>`;
const lines = (n, c = '#D7DAE3', h = 10) =>
  Array.from({ length: n }, (_, i) => bar(`${[96, 88, 92, 70, 84, 60, 90][i % 7]}%`, h, c, 'margin:12px 0')).join('');

function pageBody(key, s) {
  switch (key) {
    case 'docs': return `
      <div style="background:#F1F3F8;height:100%;padding:40px 0">
        <div style="width:760px;margin:0 auto;background:#fff;padding:56px 72px;min-height:900px;box-shadow:0 1px 4px #0002">
          <h1 style="font:600 40px ${TEXT};margin:0 0 8px;color:#1f2937">Q3 planning</h1>
          <p style="font:16px ${TEXT};color:#6b7280;margin:0 0 30px">Owner: Product team · Updated today</p>
          <h2 style="font:600 22px ${TEXT};color:#1f2937">Goals</h2>${lines(4)}
          <h2 style="font:600 22px ${TEXT};color:#1f2937;margin-top:30px">Milestones</h2>${lines(5)}
        </div></div>`;
    case 'kanban': return `
      <div style="background:#F5F3FF;height:100%;padding:28px;display:flex;gap:20px">
        ${['To do', 'In progress', 'Review', 'Done'].map((col, ci) => `
          <div style="flex:1;background:#EDE9FE;border-radius:12px;padding:16px">
            <div style="font:600 18px ${TEXT};color:#4c1d95;margin-bottom:14px">${col}</div>
            ${Array.from({ length: [4, 3, 2, 5][ci] }, (_, i) => `
              <div style="background:#fff;border-radius:10px;padding:14px;margin-bottom:12px;box-shadow:0 1px 2px #0001">
                ${bar(['40%', '30%', '50%'][i % 3], 10, ['#FCA5A5', '#93C5FD', '#86EFAC', '#FDE68A'][(i + ci) % 4])}
                ${bar('90%', 10, '#E5E7EB', 'margin-top:12px')}${bar('65%', 10, '#E5E7EB', 'margin-top:8px')}
              </div>`).join('')}
          </div>`).join('')}
      </div>`;
    case 'mail': return `
      <div style="display:flex;height:100%">
        <div style="width:240px;background:#FEF2F2;padding:24px">
          <div style="background:${s.color};color:#fff;font:600 17px ${TEXT};border-radius:22px;padding:12px 22px;width:max-content">Compose</div>
          ${['Inbox', 'Starred', 'Sent', 'Drafts', 'Archive'].map((x, i) => `<div style="font:${i ? 400 : 600} 17px ${TEXT};color:#7f1d1d;margin:22px 8px">${x}</div>`).join('')}
        </div>
        <div style="flex:1;background:#fff">
          ${Array.from({ length: 12 }, (_, i) => `
            <div style="display:flex;align-items:center;gap:18px;padding:18px 28px;border-bottom:1px solid #f1f1f1">
              <div style="width:36px;height:36px;border-radius:50%;background:${['#FCA5A5', '#93C5FD', '#FCD34D', '#A7F3D0'][i % 4]}"></div>
              ${bar('160px', 12, i < 4 ? '#374151' : '#9CA3AF')}${bar(`${40 + (i * 13) % 35}%`, 12, i < 4 ? '#6B7280' : '#D1D5DB')}
            </div>`).join('')}
        </div></div>`;
    case 'code': return `
      <div style="background:#0F172A;height:100%;padding:28px 40px;font:15px Consolas, monospace;color:#CBD5E1">
        <div style="font:600 26px ${TEXT};color:#F8FAFC;margin-bottom:6px">Fix retry backoff <span style="color:#94A3B8">#482</span></div>
        <div style="display:inline-block;background:#16A34A;color:#fff;font:600 14px ${TEXT};padding:5px 12px;border-radius:14px;margin-bottom:22px">Open</div>
        <div style="border:1px solid #334155;border-radius:10px;overflow:hidden">
          <div style="background:#1E293B;padding:10px 16px;color:#E2E8F0">src/client/retry.ts</div>
          ${['  const delay = base * attempt;', '  const delay = Math.min(cap, base * 2 ** attempt);', '  const jitter = Math.random() * delay * 0.2;', '  await sleep(delay + jitter);', '  if (attempt >= maxAttempts) throw err;', '  log.debug("retrying", { attempt, delay });', '  return request(opts, attempt + 1);']
            .map((l, i) => `<div style="padding:5px 16px;background:${i === 0 ? '#3F1D24' : i < 3 ? '#14332A' : 'transparent'};white-space:pre">${i === 0 ? '-' : i < 3 ? '+' : ' '} ${esc(l)}</div>`).join('')}
        </div></div>`;
    case 'map': return `
      <div style="position:relative;height:100%;background:#E7EFD9;overflow:hidden">
        <svg width="100%" height="100%" viewBox="0 0 1400 820" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0">
          <path d="M0 520 C300 480 420 600 700 560 S1100 420 1400 470" stroke="#fff" stroke-width="22" fill="none"/>
          <path d="M520 0 C560 200 480 420 600 820" stroke="#fff" stroke-width="16" fill="none"/>
          <ellipse cx="1050" cy="230" rx="190" ry="120" fill="#BFDBFE"/>
          <ellipse cx="300" cy="200" rx="160" ry="110" fill="#CFE3B4"/><ellipse cx="900" cy="650" rx="230" ry="120" fill="#CFE3B4"/>
          <path d="M640 600 C700 420 860 380 930 300 S1120 380 1000 520 S760 700 640 600z" stroke="#DC2626" stroke-width="7" stroke-dasharray="16 10" fill="none"/>
          <circle cx="640" cy="600" r="14" fill="#059669" stroke="#fff" stroke-width="5"/>
        </svg>
        <div style="position:absolute;left:28px;top:28px;width:330px;background:#fff;border-radius:14px;padding:22px;box-shadow:0 4px 16px #0002">
          <div style="font:600 24px ${TEXT};color:#064e3b">Ridge loop trail</div>
          <div style="font:16px ${TEXT};color:#6b7280;margin:6px 0 14px">8.4 km · 3 h 10 min · Moderate</div>${lines(3)}
        </div></div>`;
    case 'sheet': return `
      <div style="background:#fff;height:100%">
        <div style="display:grid;grid-template-columns:60px repeat(6,1fr);font:15px ${TEXT};color:#374151">
          ${['', 'A', 'B', 'C', 'D', 'E', 'F'].map((h) => `<div style="background:#F3F4F6;border:1px solid #E5E7EB;padding:8px;text-align:center;color:#6b7280">${h}</div>`).join('')}
          ${Array.from({ length: 22 }, (_, r) => [`<div style="background:#F3F4F6;border:1px solid #E5E7EB;padding:8px;text-align:center;color:#6b7280">${r + 1}</div>`,
            ...Array.from({ length: 6 }, (_, c) => `<div style="border:1px solid #EEF0F2;padding:8px;${r === 0 ? 'font-weight:600;background:#DCFCE7' : ''}">${r === 0 ? ['Category', 'Jan', 'Feb', 'Mar', 'Apr', 'Total'][c]
              : c === 0 ? ['Rent', 'Groceries', 'Utilities', 'Transport', 'Insurance', 'Phone', 'Dining out', 'Savings', 'Gifts', 'Health', 'Subscriptions'][(r - 1) % 11] : (((r * 37 + c * 53) % 900) + 40).toFixed(2)}</div>`)].join('')).join('')}
        </div></div>`;
    case 'recipe': return `
      <div style="background:#FFF7ED;height:100%;display:flex;gap:40px;padding:44px 56px">
        <div style="width:520px;height:520px;border-radius:50%;background:radial-gradient(circle at 40% 40%,#FDE68A,#F59E0B 45%,#B45309 70%,#FFFBEB 71%,#FED7AA 100%);flex:none"></div>
        <div style="flex:1">
          <div style="font:700 40px Georgia, serif;color:#7c2d12">Lemon herb chicken</div>
          <div style="font:17px ${TEXT};color:#9a3412;margin:10px 0 26px">Serves 4 · 45 minutes</div>
          <div style="font:600 20px ${TEXT};color:#7c2d12;margin-bottom:6px">Ingredients</div>${lines(6, '#FED7AA')}
        </div></div>`;
    case 'flights': return `
      <div style="background:#ECFEFF;height:100%;padding:32px 56px">
        <div style="display:flex;gap:14px;margin-bottom:28px">${['Porto → Lisbon', 'Fri, 12 Jun', '1 adult'].map((x) => `<div style="background:#fff;border-radius:12px;padding:16px 22px;font:17px ${TEXT};color:#164e63;box-shadow:0 1px 3px #0001">${x}</div>`).join('')}
          <div style="background:${s.color};color:#fff;border-radius:12px;padding:16px 28px;font:600 17px ${TEXT}">Search</div></div>
        ${Array.from({ length: 6 }, (_, i) => `
          <div style="background:#fff;border-radius:14px;padding:20px 26px;margin-bottom:14px;display:flex;align-items:center;gap:40px;box-shadow:0 1px 3px #0001">
            <div style="font:600 22px ${TEXT};color:#0e7490">${['07:10', '09:45', '12:30', '15:05', '18:20', '21:40'][i]}</div>
            ${bar('180px', 10, '#A5F3FC')}<div style="font:16px ${TEXT};color:#6b7280">${['1 h 05', '1 h 10', '55 min', '1 h 05', '1 h 15', '1 h'][i]}</div>
            <div style="margin-left:auto;font:700 22px ${TEXT};color:#164e63">€${[39, 54, 47, 62, 44, 36][i]}</div>
          </div>`).join('')}
      </div>`;
    case 'news': return `
      <div style="background:#FFFBF5;height:100%;padding:36px 64px">
        <div style="font:700 46px Georgia, serif;color:#1c1917;max-width:860px;line-height:1.15">City council approves new riverside park after decade-long debate</div>
        <div style="display:flex;gap:36px;margin-top:28px">
          <div style="flex:2"><div style="height:300px;border-radius:6px;background:linear-gradient(160deg,#93C5FD,#FDE68A 60%,#86EFAC)"></div>${lines(4, '#E7E5E4')}</div>
          <div style="flex:1">${Array.from({ length: 3 }, () => `<div style="height:110px;border-radius:6px;background:#E7E5E4;margin-bottom:12px"></div>${bar('90%', 12, '#A8A29E')}${bar('70%', 12, '#D6D3D1', 'margin:10px 0 22px')}`).join('')}</div>
        </div></div>`;
  }
}

function pageHtml(key) {
  const s = SITES[key];
  return `<!doctype html><html><body style="margin:0;width:1400px;height:820px;overflow:hidden;font-family:${TEXT}">
    <div style="height:64px;background:${s.color};display:flex;align-items:center;gap:16px;padding:0 28px;color:#fff">
      <img src="${s.favicon}" width="34" height="34" style="border-radius:8px;outline:2px solid #fff6">
      <div style="font:600 21px ${TEXT}">${esc(s.title.split(' – ').pop())}</div>
    </div>
    <div style="height:756px">${pageBody(key, s)}</div></body></html>`;
}

// ---------------------------------------------------------------------------
// Real switcher popup (extension/popup.css + popup.html markup)
// ---------------------------------------------------------------------------

function popupHtml({ order, selected, search = '', hint, dark = false }) {
  const shown = search ? order.filter((k) => `${SITES[k].title} ${SITES[k].host}`.toLowerCase().includes(search.toLowerCase())) : order;
  const cards = shown.map((k, i) => {
    const s = SITES[k];
    return `<div class="card has-shot${i === selected ? ' selected' : ''}" role="option">
      <div class="thumb"><img class="shot" src="${s.shot}"><img class="bigfav" src="${s.favicon}"></div>
      <div class="meta"><img class="fav" src="${s.favicon}"><span class="title">${esc(s.title)}</span><button class="close">✕</button></div>
      <div class="sub"><span class="host">${s.host}</span><span class="badges">${k === order[0] && !search ? `<span class="badge">${vi('popupBadgeCurrent')}</span>` : ''}</span></div>
    </div>`;
  }).join('');
  return `<!doctype html><html${dark ? ' style="color-scheme:dark"' : ''}><head><meta charset="utf-8"><style>${POPUP_CSS}</style></head><body>
    <header><input id="search" type="search" placeholder="${vi('popupSearchPlaceholder')}" value="${esc(search)}"><span id="count">${shown.length} ${vi('popupTabPlural')}</span></header>
    <main id="grid">${cards}</main>
    <footer id="hint">${hint}</footer></body></html>`;
}

const k = (s) => `<kbd>${s}</kbd>`;
// Real action popups size to their content (up to the browser's 600px limit).
const FIT = "this.style.height = Math.min(600, this.contentDocument.body.scrollHeight) + 'px'";
const HINT_CTRL = `Giữ ${k('Ctrl')}: bấm ${k('Tab')} / ${k('Shift+Tab')} để di chuyển, thả ra để chuyển · ${k('Enter')} chuyển · ${k('Del')} đóng tab · ${k('Esc')} hủy`;
const HINT_ALT = `${k('Alt+Q')} mở bộ chuyển tab này · ${k('Enter')} chuyển · ${k('Del')} đóng tab · ${k('Esc')} hủy`;

// ---------------------------------------------------------------------------
// Browser window mock-up
// ---------------------------------------------------------------------------

const STRIP = ['mail', 'docs', 'kanban', 'code', 'sheet', 'map', 'recipe', 'flights', 'news'];

function browserHtml({ active, popup, overlay = '' }) {
  const s = SITES[active];
  const tabs = STRIP.map((key) => {
    const t = SITES[key];
    const on = key === active;
    return `<div style="flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:0 12px;height:34px;margin-top:6px;border-radius:9px 9px 0 0;
      background:${on ? '#fff' : 'transparent'};font:12.5px ${TEXT};color:${on ? '#202124' : '#45474d'}">
      <img src="${t.favicon}" width="16" height="16"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</span></div>`;
  }).join('');
  const icon = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5f6368" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  return `
  <div style="position:relative;width:1400px;height:900px;border-radius:12px 12px 0 0;overflow:hidden;background:#DFE3EA;box-shadow:0 30px 80px #1e1b4b40, 0 0 0 1px #1e1b4b1a">
    <div style="display:flex;gap:2px;padding:0 120px 0 10px;height:40px">${tabs}</div>
    <div style="display:flex;align-items:center;gap:18px;height:46px;background:#fff;padding:0 16px;border-bottom:1px solid #e3e3e3">
      ${icon('<path d="M15 18l-6-6 6-6"/>')}${icon('<path d="M9 18l6-6-6-6"/>')}${icon('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>')}
      <div style="flex:1;height:32px;border-radius:16px;background:#F1F3F4;display:flex;align-items:center;padding:0 16px;font:14px ${TEXT};color:#202124">
        ${s.host}<span style="color:#80868b">${esc(s.path)}</span></div>
      <div style="width:30px;height:30px;border-radius:50%;background:${popup ? '#E8EAED' : 'transparent'};display:grid;place-items:center">
        <img src="${svgUrl(ICON_SMALL_SVG)}" width="20" height="20"></div>
      ${icon('<path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8"/>')}
    </div>
    <img src="${s.shot}" style="display:block;width:1400px;height:820px">
    ${popup ? `<iframe srcdoc="${esc(popup)}" onload="${FIT}" style="position:absolute;right:46px;top:88px;width:760px;height:600px;border:0;border-radius:10px;
      background:#f4f5f7;box-shadow:0 12px 40px #0004, 0 0 0 1px #0000001f"></iframe>` : ''}
    ${overlay}
  </div>`;
}

// ---------------------------------------------------------------------------
// Keycaps (the one bold element)
// ---------------------------------------------------------------------------

function keycaps(keys, size = 1, plusColor = C.indigo) {
  return `<div style="display:flex;align-items:center;gap:${14 * size}px">${keys.map((key, i) => {
    const hot = key.endsWith('*');
    const label = key.replace('*', '');
    const w = ({ Ctrl: 118, Shift: 138, Tab: 128, Alt: 100, Q: 84 })[label] * size;
    const cap = `<div style="width:${w}px;height:${84 * size}px;border-radius:${14 * size}px;display:flex;align-items:flex-end;padding:0 0 ${14 * size}px ${16 * size}px;box-sizing:border-box;
      font:600 ${26 * size}px ${DISPLAY};letter-spacing:.01em;
      background:${hot ? C.orange : '#fff'};color:${hot ? '#fff' : C.ink};
      box-shadow:0 ${7 * size}px 0 ${hot ? '#C2410C' : C.periwinkle}, 0 ${12 * size}px ${22 * size}px #1e1b4b33">${label}</div>`;
    return (i ? `<div style="font:300 ${36 * size}px ${DISPLAY};color:${plusColor};margin-top:-${6 * size}px">+</div>` : '') + cap;
  }).join('')}</div>`;
}

// ---------------------------------------------------------------------------
// Compositions
// ---------------------------------------------------------------------------

function screenshotHtml({ headline, sub, keys, stage }) {
  return `<!doctype html><html><body style="margin:0;width:1280px;height:800px;overflow:hidden;background:${C.paper};position:relative">
    <div style="position:absolute;left:64px;top:52px;width:640px">
      <div style="font:600 46px/1.08 ${DISPLAY};color:${C.ink};letter-spacing:-.01em">${headline}</div>
      <div style="font:20px/1.45 ${TEXT};color:${C.muted};margin-top:14px;max-width:600px">${sub}</div>
    </div>
    <div style="position:absolute;right:64px;top:70px">${keycaps(keys)}</div>
    <div style="position:absolute;left:64px;top:236px;transform:scale(.8228);transform-origin:top left">${stage}</div>
  </body></html>`;
}

function optionsStage() {
  // The real options page, statically filled in and localized to Vietnamese the same
  // way the extension itself does it, shown as the browser's options dialog.
  const body = localizeStaticHtml(OPTIONS_HTML.replace(/<script[\s\S]*?<\/script>/g, ''))
    .replace('<table id="shortcuts"></table>', `<table id="shortcuts"><tr><td><kbd>Alt+Q</kbd></td><td>${vi('commandOpenSwitcher')}</td></tr>
      <tr><td><kbd>Alt+W</kbd></td><td>${vi('commandSwitchPrevious')}</td></tr></table>`)
    .replace(vi('optionsNativeChecking'), vi('optionsNativeConnected').replace('$VERSION$', '1.0.0'))
    .replace('</body>', `<script>
      for (const n of ['ctrlTab','releaseToSwitch','showThumbnails']) document.querySelector('[name='+n+']').checked = true;
      document.querySelector('[name=scope][value=all]').checked = true;
      document.querySelector('[name=popupDelay]').value = '150';
      document.querySelector('[name=thumbWidth]').value = '480';
      document.querySelector('[name=language]').value = 'vi';
      document.documentElement.style.colorScheme = 'light';
    </script></body>`);
  const dialog = `<div style="position:absolute;inset:86px 0 0 0;background:#0006;display:grid;place-items:start center;padding-top:40px">
      <div style="width:620px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 20px 60px #0005">
        <div style="display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid #eee;font:600 16px ${TEXT};color:#202124">
          <img src="${svgUrl(ICON_SVG)}" width="24" height="24">Recent Tabs Switcher<span style="margin-left:auto;color:#5f6368">✕</span></div>
        <iframe srcdoc="${esc(body)}" style="display:block;width:620px;height:640px;border:0"></iframe>
      </div></div>`;
  return browserHtml({ active: 'news', popup: null, overlay: dialog });
}

function promoSmallHtml() {
  return `<!doctype html><html><body style="margin:0;width:440px;height:280px;overflow:hidden;background:${C.indigo};position:relative">
    <img src="${svgUrl(ICON_SVG)}" width="92" height="92" style="position:absolute;left:30px;top:30px">
    <div style="position:absolute;left:30px;top:134px;font:600 33px/1.05 ${DISPLAY};color:#fff;width:380px">Recent Tabs Switcher</div>
    <div style="position:absolute;left:31px;top:177px;font:15px ${TEXT};color:${C.periwinkle}">Chuyển tab theo thứ tự bạn đã dùng</div>
    <div style="position:absolute;left:30px;top:212px">${keycaps(['Ctrl', 'Tab*'], 0.5, C.periwinkle)}</div>
  </body></html>`;
}

function promoMarqueeHtml(popup) {
  return `<!doctype html><html><body style="margin:0;width:1400px;height:560px;overflow:hidden;background:${C.indigo};position:relative">
    <img src="${svgUrl(ICON_SVG)}" width="104" height="104" style="position:absolute;left:84px;top:74px">
    <div style="position:absolute;left:84px;top:200px;font:600 62px/1.02 ${DISPLAY};color:#fff;width:520px">Recent Tabs Switcher</div>
    <div style="position:absolute;left:86px;top:340px;font:21px/1.45 ${TEXT};color:${C.periwinkle};width:460px">Dùng Ctrl+Tab để chuyển qua các tab theo đúng thứ tự bạn đã dùng, kèm ảnh xem trước từng tab.</div>
    <div style="position:absolute;left:84px;top:430px">${keycaps(['Ctrl', 'Tab*'], 0.72, C.periwinkle)}</div>
    <iframe srcdoc="${esc(popup)}" onload="${FIT}" style="position:absolute;left:640px;top:70px;width:760px;height:600px;border:0;border-radius:12px 0 0 0;
      background:#f4f5f7;box-shadow:0 30px 80px #0006"></iframe>
  </body></html>`;
}

// ---------------------------------------------------------------------------

function findChrome() {
  const candidates = [
    process.env.CHROME,
    `${process.env.ProgramFiles}/Google/Chrome/Application/chrome.exe`,
    `${process.env['ProgramFiles(x86)']}/Microsoft/Edge/Application/msedge.exe`,
    `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1255/chrome-win64/chrome.exe`,
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

(async () => {
  const browser = await chromium.launch({ executablePath: findChrome() });
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  // 1. Render each fictional site once; reuse as the page and as popup thumbnails.
  await page.setViewportSize({ width: 1400, height: 820 });
  for (const key of Object.keys(SITES)) {
    await page.setContent(pageHtml(key));
    SITES[key].shot = 'data:image/jpeg;base64,' + (await page.screenshot({ type: 'jpeg', quality: 88 })).toString('base64');
  }

  const shoot = async (file, html, width, height) => {
    await page.setViewportSize({ width, height });
    await page.setContent(html);
    await page.waitForTimeout(300); // let iframes render
    await page.screenshot({ path: path.join(OUT, file) });
    console.log('wrote', file);
  };

  const MRU1 = ['docs', 'code', 'kanban', 'recipe', 'mail', 'map', 'flights', 'sheet', 'news'];
  const MRU2 = ['map', 'recipe', 'kanban', 'docs', 'mail', 'code', 'flights', 'sheet', 'news'];

  await shoot('screenshot-1-vi.png', screenshotHtml({
    headline: 'Ctrl+Tab đưa bạn về tab bạn vừa rời khỏi',
    sub: 'Bấm để chuyển qua lại giữa hai tab. Giữ Ctrl để xem trước mọi tab, mới nhất lên đầu.',
    keys: ['Ctrl', 'Tab*'],
    stage: browserHtml({ active: 'docs', popup: popupHtml({ order: MRU1, selected: 1, hint: HINT_CTRL }) }),
  }), 1280, 800);

  await shoot('screenshot-2-vi.png', screenshotHtml({
    headline: 'Ctrl+Shift+Tab tiếp tục lùi xa hơn trong lịch sử',
    sub: 'Mỗi lần bấm sẽ lùi thêm một tab, theo đúng thứ tự bạn đã xem.',
    keys: ['Ctrl', 'Shift', 'Tab*'],
    stage: browserHtml({ active: 'map', popup: popupHtml({ order: MRU2, selected: 3, hint: HINT_CTRL }) }),
  }), 1280, 800);

  await shoot('screenshot-3-vi.png', screenshotHtml({
    headline: 'Gõ để tìm bất kỳ tab nào',
    sub: 'Tìm theo tiêu đề và địa chỉ trên mọi cửa sổ. Alt+Q cũng mở được bộ chuyển tab này.',
    keys: ['Alt', 'Q*'],
    stage: browserHtml({ active: 'flights', popup: popupHtml({ order: ['flights', ...MRU1.filter((x) => x !== 'flights')], selected: 0, search: 'box', hint: HINT_ALT }) }),
  }), 1280, 800);

  await shoot('screenshot-4-vi.png', screenshotHtml({
    headline: 'Tùy chỉnh theo ý bạn',
    sub: 'Hiện tab từ mọi cửa sổ hoặc chỉ cửa sổ này, và chọn tốc độ hiện ảnh xem trước.',
    keys: [],
    stage: optionsStage(),
  }), 1280, 800);

  await shoot('promo-small-vi.png', promoSmallHtml(), 440, 280);
  await shoot('promo-marquee-vi.png', promoMarqueeHtml(popupHtml({ order: MRU1, selected: 1, hint: HINT_CTRL })), 1400, 560);

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
