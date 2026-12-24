const appUrl = chrome.runtime.getURL('index.html');
const appKey = 'crateAppTab';
const playerKey = 'crateYouTubeTab';
const youtube = 'https://www.youtube.com';
let operation = Promise.resolve();

chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  .catch((error) => console.error(error));

function serialize(work) {
  const next = operation.then(work);
  operation = next.catch(() => {});
  return next;
}

async function trackedTab(key) {
  const value = (await chrome.storage.session.get(key))[key];
  if (!Number.isInteger(value?.tabId)) return null;
  try {
    const tab = await chrome.tabs.get(value.tabId);
    const url = tab.pendingUrl || tab.url || '';
    const expectedUrl = key === appKey
      ? url === appUrl
      : url.startsWith(youtube + '/');
    if (expectedUrl) return { tab, value };
  } catch {
    // The browser may have already closed the tab.
  }
  await chrome.storage.session.remove(key);
  return null;
}

async function focusTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

async function openCrate() {
  const existing = await trackedTab(appKey);
  if (existing) {
    await focusTab(existing.tab);
    return;
  }
  const tab = await chrome.tabs.create({ url: appUrl });
  await chrome.storage.session.set({ [appKey]: { tabId: tab.id } });
}

function playerDestination(message) {
  if (typeof message.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(message.videoId)) {
    return { url: youtube + '/watch?v=' + message.videoId, kind: 'video' };
  }
  if (typeof message.query === 'string' && message.query.trim()) {
    const params = new URLSearchParams({ search_query: message.query.trim().slice(0, 300) });
    return { url: youtube + '/results?' + params, kind: 'search' };
  }
  throw new Error('Video o ricerca mancante.');
}

async function openYouTube(message, sender) {
  const { url, kind } = playerDestination(message);
  const existing = await trackedTab(playerKey);
  let tab;
  if (existing) {
    try {
      tab = await chrome.tabs.update(existing.tab.id, { url });
    } catch {
      await chrome.storage.session.remove(playerKey);
    }
  }
  if (!tab) {
    tab = await chrome.tabs.create({ url, active: false, windowId: sender.tab.windowId });
  }
  const value = {
    tabId: tab.id,
    kind,
    recordId: typeof message.recordId === 'string' ? message.recordId.slice(0, 100) : '',
  };
  await chrome.storage.session.set({ [playerKey]: value });
  return value;
}

async function playerCommand(message, sender) {
  if (message.command === 'open') return openYouTube(message, sender);
  const current = await trackedTab(playerKey);
  if (!current) return null;
  if (message.command === 'focus') {
    await focusTab(current.tab);
  } else if (message.command === 'stop') {
    try {
      await chrome.tabs.remove(current.tab.id);
    } catch (error) {
      if (await trackedTab(playerKey)) throw error;
    }
    await chrome.storage.session.remove(playerKey);
    return null;
  } else if (message.command !== 'status') {
    throw new Error('Comando del player sconosciuto.');
  }
  return current.value;
}

chrome.action.onClicked.addListener(() => {
  serialize(openCrate).catch((error) => console.error(error));
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== appUrl || !sender.tab || message?.type !== 'crate-player') {
    return false;
  }
  serialize(() => playerCommand(message, sender)).then(
    (player) => respond({ ok: true, player }),
    (error) => respond({ ok: false, error: error.message }),
  );
  return true;
});
chrome.tabs.onRemoved.addListener((id) => {
  serialize(async () => {
    const states = await chrome.storage.session.get([appKey, playerKey]);
    const removed = [appKey, playerKey].filter((key) => states[key]?.tabId === id);
    if (removed.length) await chrome.storage.session.remove(removed);
  }).catch((error) => console.error(error));
});

