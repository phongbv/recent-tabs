import { getSettings } from './shared.js';

const form = document.body;
const status = document.getElementById('status');

async function load() {
  const s = await getSettings();
  for (const el of form.querySelectorAll('input[name], select[name]')) {
    const v = s[el.name];
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'radio') el.checked = el.value === v;
    else el.value = String(v);
  }
}

let statusTimer;
form.addEventListener('change', async (e) => {
  const el = e.target;
  if (!el.name) return;
  const value = el.type === 'checkbox' ? el.checked
    : el.name === 'thumbWidth' || el.name === 'popupDelay' ? Number(el.value)
    : el.value;
  await chrome.storage.sync.set({ [el.name]: value });
  if (el.name === 'ctrlTab') setTimeout(showNativeStatus, 300);
  status.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => status.classList.remove('show'), 1200);
});

async function showShortcuts() {
  const table = document.getElementById('shortcuts');
  const cmds = (await chrome.commands.getAll()).filter((c) => c.description);
  table.replaceChildren(...cmds.map((c) => {
    const tr = document.createElement('tr');
    const key = document.createElement('td');
    if (c.shortcut) {
      const kbd = document.createElement('kbd');
      kbd.textContent = c.shortcut;
      key.append(kbd);
    } else {
      key.textContent = 'Not set';
      key.className = 'muted';
    }
    const desc = document.createElement('td');
    desc.textContent = c.description;
    tr.append(key, desc);
    return tr;
  }));
}

document.getElementById('editShortcuts').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

async function showNativeStatus() {
  const el = document.getElementById('native');
  const st = await chrome.runtime.sendMessage({ type: 'nativeStatus' });
  if (st?.connected) {
    el.textContent = `✔ Native helper ${st.version} is running. Ctrl+Tab is active.`;
  } else if (st?.error === 'Disabled in options') {
    el.textContent = 'Ctrl+Tab is turned off. Chrome\'s normal Ctrl+Tab behavior applies.';
  } else {
    // Usually "Specified native messaging host not found": the helper isn't installed.
    el.replaceChildren('✖ Ctrl+Tab needs the helper app for Windows. ');
    const link = document.createElement('a');
    link.href = 'setup.html';
    link.target = '_blank';
    link.textContent = 'Set up Ctrl+Tab';
    el.append(link, ', then it works without restarting your browser.');
    if (st?.error) el.title = st.error;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { showShortcuts(); showNativeStatus(); }
});

load();
showShortcuts();
showNativeStatus();
