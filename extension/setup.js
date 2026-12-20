import { applyI18n, getMessage, getSettings, localeReady, refreshLocale } from './shared.js';

await localeReady;
applyI18n();

const $ = (id) => document.getElementById(id);

$('lang').value = (await getSettings()).language;
$('lang').addEventListener('change', async (e) => {
  await chrome.storage.sync.set({ language: e.target.value });
  await refreshLocale();
  applyI18n();
});

$('download').addEventListener('click', () => {
  $('state').textContent = getMessage('setupStateAfterDownload');
});

$('skip').addEventListener('click', (e) => {
  e.preventDefault();
  closeThisTab();
});
$('close').addEventListener('click', closeThisTab);

async function closeThisTab() {
  const tab = await chrome.tabs.getCurrent();
  if (tab) chrome.tabs.remove(tab.id);
  else window.close();
}

// The service worker (re)connects to the helper each time it's asked, so once the
// exe has been installed the next check succeeds, with no browser restart.
let timer;
async function check() {
  const st = await chrome.runtime.sendMessage({ type: 'nativeStatus' }).catch(() => null);
  if (!st?.connected) return;
  clearInterval(timer);
  $('waiting').hidden = true;
  $('ready').hidden = false;
  document.title = getMessage('setupReadyDocTitle');
}

timer = setInterval(check, 2000);
check();
