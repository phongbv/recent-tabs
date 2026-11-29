import { helperUrls } from './shared.js';

const $ = (id) => document.getElementById(id);
const urls = helperUrls();

if (urls) {
  $('download').href = urls.exe;
  $('download').hidden = false;
} else {
  $('nolink').hidden = false;
}

$('download').addEventListener('click', () => {
  $('state').textContent = 'Waiting for the helper… open the file you just downloaded and click Yes.';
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
  document.title = 'Ctrl+Tab is ready – Recent Tabs Switcher';
}

timer = setInterval(check, 2000);
check();
