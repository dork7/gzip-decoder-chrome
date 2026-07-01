'use strict';

// Use chrome namespace — Firefox exposes it as a full compat shim (MV3, v109+).
const api = chrome;

const restoreBtn = document.getElementById('restoreBtn');
const statusEl   = document.getElementById('status');

async function getActiveTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Show how many segments were decoded on this page.
getActiveTab().then((tab) => {
  api.tabs.sendMessage(tab.id, { action: 'getCount' }, (res) => {
    if (api.runtime.lastError || !res) {
      statusEl.textContent = 'No gzip data found (or page not scanned yet).';
      return;
    }
    const n = res.count ?? 0;
    statusEl.textContent = n === 0
      ? 'No gzip-encoded text found on this page.'
      : `${n} gzip segment${n === 1 ? '' : 's'} decoded and highlighted.`;
  });
});

restoreBtn.addEventListener('click', async () => {
  const tab = await getActiveTab();
  api.tabs.sendMessage(tab.id, { action: 'restore' }, () => {
    statusEl.textContent = 'Restored — original text is back.';
  });
});
