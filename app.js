import { createDiscogsLibrary, discogsRelease, filterDiscogsRecords, findYouTube, youtubeQuery, youtubeId } from './sources.js';

const $ = (id) => document.getElementById(id);
const icons = {
  search: '<circle cx="10.5" cy="10.5" r="6.25"/><path d="m15.25 15.25 4.25 4.25"/>',
  left: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  right: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  archive: '<rect x="3" y="4.5" width="18" height="4" rx="1"/><path d="M5 8.5v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-10m-9 4h4"/>',
  'next-video': '<path d="m6 5 10 7-10 7ZM18 5v14"/>',
  check: '<path d="m5 12 4 4 10-10"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  play: '<path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" stroke="none"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  external: '<path d="M13 5h6v6m0-6-8 8m6 0v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5"/>',
  settings: '<path d="M4 6h7m4 0h5M4 12h13m4 0h-1M4 18h3m4 0h9"/><circle cx="13" cy="6" r="2"/><circle cx="18" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
};
function icon(element, name) {
  element.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon));

function read(store, key, fallback) {
  try { return JSON.parse(store.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
const libraryKey = 'crate-vinili.library.v1';
const keysKey = 'crate-vinili.keys.v1';
const nativePlayerKey = 'crateYouTubeTab';
const libraryLabels = { collection: 'Collezione', wantlist: 'Wantlist' };
let crates = read(localStorage, libraryKey, []);
let keys = { discogs: '', youtube: '' };
let archiveView = false;
let explorer = [];
let librarySource = 'collection';
let discogsLibrary = createDiscogsLibrary(keys.discogs);
let explorerIndex = 0;
let activeCrateId = null;
let index = 0;
let query = '';
let libraryRun = 0;
let libraryLoading = false;
let libraryError = '';
let toastTimer;
let wheelTime = 0;
let pointer = null;
let ignoreClickUntil = 0;
const plates = new Map();

function persist() {
  try { localStorage.setItem(libraryKey, JSON.stringify(crates)); return true; }
  catch { toast('Il browser non ha potuto salvare le modifiche.'); return false; }
}
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}
function report(message = '') {
  $('main-status').textContent = message;
  $('main-status').hidden = !message;
}
function make(tag, className = '', content = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content) element.textContent = content;
  return element;
}
function action(text, className = 'small-action') {
  const button = make('button', className, text);
  button.type = 'button';
  return button;
}
function link(text, href) {
  const anchor = make('a', '', text);
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener';
  return anchor;
}
function availableCrates() {
  return crates.filter((crate) => !crate.archived);
}
function activeCrate() {
  return crates.find((crate) => crate.id === activeCrateId);
}
function records() {
  return activeCrate()?.records ?? explorer;
}
function current() {
  return records()[index];
}
function coverFor(record, imageContainer, decorative = false) {
  if (!record.cover) {
    if (!decorative) imageContainer.append(make('span', '', record.title));
    return;
  }
  const image = make('img');
  image.alt = '';
  image.draggable = false;
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => {
    image.remove();
    if (!decorative) imageContainer.append(make('span', '', record.title));
  }, { once: true });
  image.src = record.cover;
  imageContainer.append(image);
}
function buildPlate(record) {
  const button = make('button', 'plate');
  button.type = 'button';
  button.dataset.id = record.id;
  const vinyl = make('span', 'vinyl');
  vinyl.setAttribute('aria-hidden', 'true');
  const cover = make('span', 'jacket');
  coverFor(record, cover);
  button.append(vinyl, cover);
  button.addEventListener('click', () => {
    if (performance.now() < ignoreClickUntil) return;
    if (current()?.id === record.id) togglePreview();
    else {
      const target = records().findIndex((item) => item.id === record.id);
      if (target >= 0) setRecord(target);
    }
  });
  $('stack').append(button);
  return button;
}
function wrap(number, max) {
  return (number % max + max) % max;
}
function canLoadMore() {
  return Boolean(keys.discogs && !activeCrateId && discogsLibrary.list(librarySource).more);
}
function renderStack(items) {
  const shown = new Set();
  const wrapStack = !canLoadMore();
  for (const offset of [0, -1, 1, -2, 2]) {
    if (!items.length) break;
    const target = index + offset;
    const record = items[wrapStack ? wrap(target, items.length) : target];
    if (!record || shown.has(record.id)) continue;
    shown.add(record.id);
    let button = plates.get(record.id);
    if (!button) {
      button = buildPlate(record);
      plates.set(record.id, button);
    }
    button.dataset.offset = offset;
    button.classList.toggle('is-playing', playbackRecordId() === record.id && nativePlayback?.kind === 'video');
    button.tabIndex = offset === 0 ? 0 : -1;
    button.setAttribute('aria-label', (offset === 0 ? 'Preascolta ' : 'Sfoglia fino a ') + record.artist + ' — ' + record.title);
  }
  for (const [id, button] of plates) {
    if (!shown.has(id)) {
      button.remove();
      plates.delete(id);
    }
  }
}
function renderProgress(items) {
  const progress = $('progress');
  progress.replaceChildren();
  progress.hidden = items.length <= 1;
  if (progress.hidden) return;
  const count = Math.min(7, items.length);
  const start = Math.max(0, Math.min(index - Math.floor(count / 2), items.length - count));
  for (let i = start; i < start + count; i++) {
    const button = action('', '');
    button.setAttribute('aria-label', 'Sfoglia fino a ' + items[i].title);
    if (i === index) button.setAttribute('aria-current', 'true');
    button.onclick = () => setRecord(i);
    progress.append(button);
  }
}
function renderDeck() {
  const items = records();
  const record = current();
  const crate = activeCrate();
  renderStack(items);
  renderProgress(items);
  $('previous').disabled = items.length < 2;
  $('next').disabled = items.length < 2 && !(items.length && canLoadMore());
  $('record-controls').hidden = !record;
  $('record-name').hidden = !record;
  $('record-name').textContent = record ? record.artist + ' — ' + record.title : '';
  $('empty-view').hidden = Boolean(record);
  const sourceName = libraryLabels[librarySource];
  const empty = $('empty-message');
  const emptyAction = $('empty-action');
  if (!record) {
    empty.textContent = crate ? 'Questa cassa è vuota'
      : !keys.discogs ? 'I tuoi dischi di Discogs'
      : libraryLoading ? 'Carico da Discogs…'
      : libraryError || (query ? 'Nessun disco trovato' : sourceName + ' vuota');
    const action = crate ? 'Torna ai dischi' : !keys.discogs ? 'Collega Discogs' : libraryError ? 'Riprova' : '';
    emptyAction.hidden = !action;
    emptyAction.textContent = action;
  }
  report(!crate && record ? libraryError || (libraryLoading ? 'Carico da Discogs…' : '') : '');
  $('library-collection').setAttribute('aria-pressed', String(librarySource === 'collection' && !crate));
  $('library-wantlist').setAttribute('aria-pressed', String(librarySource === 'wantlist' && !crate));
  const placeholder = 'Cerca in ' + sourceName;
  $('query').disabled = !keys.discogs;
  $('search-submit').disabled = !keys.discogs;
  $('query').placeholder = placeholder;
  $('query').setAttribute('aria-label', placeholder);
  $('view-context').hidden = !crate && !query;
  $('view-name').textContent = crate?.name ?? query;
  $('manage-view').hidden = !crate;
  if (record) {
    $('source').href = record.url;
    const available = availableCrates();
    const saved = available.some((item) => item.records.some((entry) => entry.id === record.id));
    const label = available.length === 1
      ? (saved ? 'Già in ' : 'Aggiungi a ') + available[0].name
      : saved ? 'Gestisci salvataggio nelle casse' : 'Salva nelle casse';
    $('save').classList.toggle('saved', saved);
    icon($('save'), saved ? 'check' : 'plus');
    $('save').setAttribute('aria-label', label);
    $('save').title = label;
    $('remove-record').hidden = !crate || (!crate.archived && available.length > 1);
    const on = playbackRecordId() === record.id;
    icon($('listen'), on ? 'stop' : 'play');
    $('listen').setAttribute('aria-label', on ? 'Chiudi preascolto' : 'Preascolta');
    $('listen').title = on ? 'Chiudi preascolto' : 'Preascolta';
  }
}
function renderCrates() {
  const container = $('crates');
  const scrollY = container.scrollTop;
  const scrollX = container.scrollLeft;
  const displayed = crates.filter((crate) => Boolean(crate.archived) === archiveView);
  const toggle = $('archive-toggle');
  const toggleLabel = archiveView ? 'Mostra casse attive' : 'Mostra archivio';
  toggle.setAttribute('aria-pressed', String(archiveView));
  toggle.setAttribute('aria-label', toggleLabel);
  toggle.title = toggleLabel;
  $('archive-empty').hidden = !archiveView || displayed.length > 0;
  container.hidden = !displayed.length;
  container.replaceChildren();
  for (const crate of displayed) {
    const button = $('mini-crate').content.firstElementChild.cloneNode(true);
    button.classList.toggle('is-selected', activeCrateId === crate.id);
    button.setAttribute('aria-pressed', String(activeCrateId === crate.id));
    button.querySelector('.crate-name').textContent = crate.name;
    const miniRecords = button.querySelector('.mini-records');
    crate.records.slice(-4).forEach((record, i, shown) => {
      const miniature = make('span', 'mini-sleeve');
      miniature.style.setProperty('--left', (12 + i * (shown.length === 4 ? 12 : 16)) + '%');
      miniature.style.setProperty('--top', (17 - i * 4) + '%');
      miniature.style.setProperty('--rotate', (-13 + i * 8) + 'deg');
      coverFor(record, miniature, true);
      miniRecords.append(miniature);
    });
    if (!crate.archived) button.dataset.crateId = crate.id;
    button.onclick = () => selectCrate(activeCrateId === crate.id ? null : crate.id);
    container.append(button);
  }
  container.scrollTop = scrollY;
  container.scrollLeft = scrollX;
}
function update() {
  renderDeck();
  renderCrates();
}
function selectCrate(id) {
  if (!activeCrateId) explorerIndex = index;
  activeCrateId = id;
  index = id ? 0 : Math.min(explorerIndex, Math.max(0, explorer.length - 1));
  update();
}
function toggleArchive() {
  archiveView = !archiveView;
  const crate = activeCrate();
  if (crate && Boolean(crate.archived) !== archiveView) selectCrate(null);
  else renderCrates();
}
function setCrateArchived(crate, archived) {
  crate.archived = archived;
  const saved = persist();
  closeDialog();
  if (archived && activeCrateId === crate.id) selectCrate(null);
  else {
    if (!archived) archiveView = false;
    update();
  }
  if (saved) toast(archived ? 'Cassa archiviata' : 'Cassa ripristinata');
  $('archive-toggle').focus();
}
function setRecord(next) {
  const items = records();
  if (!items.length) return;
  index = wrap(next, items.length);
  if (!activeCrateId) explorerIndex = index;
  renderDeck();
}
async function loadLibrary({ all = false, advance = false } = {}) {
  const run = libraryRun;
  const source = librarySource;
  let list = discogsLibrary.list(source);
  const loaded = explorer.length;
  libraryLoading = true;
  libraryError = '';
  renderDeck();
  try {
    do {
      list = await discogsLibrary.loadNext(source);
      if (run !== libraryRun) return;
      refreshExplorer();
    } while (list.more && (all || !explorer.length || (advance && explorer.length === loaded)));
    if (advance && explorer.length > loaded && !activeCrateId) setRecord(loaded);
  } catch (error) {
    if (run === libraryRun) libraryError = error.message;
  } finally {
    if (run === libraryRun) {
      libraryLoading = false;
      renderDeck();
    }
  }
}
function refreshExplorer() {
  const items = discogsLibrary.list(librarySource).records;
  explorer = filterDiscogsRecords(items, query);
  explorerIndex = Math.min(explorerIndex, Math.max(0, explorer.length - 1));
  if (!activeCrateId) index = explorerIndex;
  renderDeck();
}
function step(direction) {
  if (direction === 1 && canLoadMore() && index >= explorer.length - 1) {
    if (!libraryLoading) loadLibrary({ advance: true });
    return;
  }
  setRecord(index + direction);
}
function clearSearch() {
  search('');
}
function search(value) {
  libraryRun++;
  query = keys.discogs ? value.trim() : '';
  $('query').value = query;
  $('reset-search').hidden = !query;
  activeCrateId = null;
  explorerIndex = index = 0;
  libraryError = '';
  libraryLoading = false;
  refreshExplorer();
  renderCrates();
  const list = discogsLibrary.list(librarySource);
  if (keys.discogs && list.more && (!list.page || query)) loadLibrary({ all: Boolean(query) });
}
function switchLibrary(source) {
  if (librarySource === source && !activeCrateId && !query) return;
  librarySource = source;
  clearSearch();
}

const dialog = $('dialog');
function showDialog(title, body) {
  $('dialog-title').textContent = title;
  $('dialog-body').replaceChildren(body);
  if (!dialog.open) dialog.showModal();
  (body.querySelector('input, button, a') ?? $('close-dialog')).focus();
}
function closeDialog() {
  if (dialog.open) dialog.close();
}
function settings(connect = false) {
  const form = make('form', 'dialog-form');
  const discogsField = make('label', '', 'Token personale Discogs');
  const discogs = make('input');
  discogs.type = 'password';
  discogs.autocomplete = 'off';
  discogs.value = keys.discogs;
  discogsField.append(discogs);
  const youtubeField = make('label', '', 'Chiave YouTube Data API (facoltativa)');
  const youtube = make('input');
  youtube.type = 'password';
  youtube.autocomplete = 'off';
  youtube.value = keys.youtube;
  youtubeField.append(youtube);
  const discogsHelp = make('p');
  discogsHelp.append(link('Genera un token su Discogs', 'https://www.discogs.com/settings/developers'), '. Collega la tua Collezione e la Wantlist e permette di leggere i video associati alle uscite.');
  const youtubeHelp = make('p');
  youtubeHelp.append(link('Configura YouTube Data API', 'https://developers.google.com/youtube/v3/getting-started'), ' per cercare automaticamente il video più pertinente se Discogs non ne offre uno.');
  const privacy = make('p', 'fine-print', 'Le chiavi valgono per la sessione di Brave. Le casse si salvano in questa estensione.');
  const notice = make('p', 'fine-print', 'This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ');
  notice.append(link('Data provided by Discogs.', 'https://www.discogs.com/'));
  const save = action('Salva');
  save.type = 'submit';
  form.append(discogsField, discogsHelp, youtubeField, youtubeHelp, save, privacy, notice);
  form.onsubmit = (event) => {
    event.preventDefault();
    const token = discogs.value.trim();
    const reconnect = token !== keys.discogs;
    keys = { discogs: token, youtube: youtube.value.trim() };
    chrome.storage.session.set({ [keysKey]: keys }).catch(() => toast('Le chiavi valgono fino al prossimo caricamento.'));
    closeDialog();
    if (reconnect) {
      discogsLibrary = createDiscogsLibrary(token);
      releaseDetails.clear();
      search(query);
    }
  };
  showDialog('Impostazioni', form);
  if (connect) discogs.focus();
}
function addToCrate(crate, record) {
  if (crate.records.some((item) => item.id === record.id)) return false;
  crate.records.push(record);
  return true;
}
function saveToCrate(crate, record) {
  if (!addToCrate(crate, record)) { toast('Già in ' + crate.name); return; }
  const saved = persist();
  update();
  if (saved) toast('Aggiunto a ' + crate.name);
}
function removeFromOpenCrate() {
  const crate = activeCrate();
  if (!crate || !current()) return;
  crate.records.splice(index, 1);
  index = Math.min(index, Math.max(0, crate.records.length - 1));
  const saved = persist();
  update();
  if (saved) toast('Rimosso da ' + crate.name);
}
function saveRecord(record) {
  if (!record) return;
  const available = availableCrates();
  if (!available.length) { crateDialog(null, record); return; }
  if (available.length === 1) { saveToCrate(available[0], record); return; }
  const form = make('form', 'dialog-form');
  const selections = available.map((crate) => {
    const label = make('label', 'check');
    const input = make('input');
    input.type = 'checkbox';
    input.checked = crate.records.some((item) => item.id === record.id);
    label.append(input, document.createTextNode(crate.name));
    form.append(label);
    return { crate, input };
  });
  const actions = make('div', 'dialog-actions');
  const save = action('Salva');
  save.type = 'submit';
  const create = action('Nuova cassa', 'text-button');
  create.onclick = () => crateDialog(null, record);
  actions.append(save, create);
  form.append(actions);
  form.onsubmit = (event) => {
    event.preventDefault();
    for (const { crate, input } of selections) {
      if (input.checked) addToCrate(crate, record);
      else crate.records = crate.records.filter((item) => item.id !== record.id);
    }
    const saved = persist();
    const items = records();
    const retained = items.findIndex((item) => item.id === record.id);
    index = retained >= 0 ? retained : Math.min(index, Math.max(0, items.length - 1));
    closeDialog();
    update();
    if (saved) toast('Casse aggiornate');
  };
  showDialog('Metti in cassa', form);
}
function crateDialog(crate = null, record = null) {
  const form = make('form', 'dialog-form');
  const label = make('label', '', 'Nome');
  const input = make('input');
  input.required = true;
  input.maxLength = 36;
  input.value = crate?.name ?? '';
  label.append(input);
  const actions = make('div', 'dialog-actions');
  const submit = action(crate ? 'Salva' : 'Crea cassa');
  submit.type = 'submit';
  actions.append(submit);
  if (crate) {
    const archive = action(crate.archived ? 'Ripristina cassa' : 'Archivia cassa', 'text-button');
    archive.onclick = () => setCrateArchived(crate, !crate.archived);
    const remove = action('Elimina cassa', 'text-button');
    remove.onclick = () => confirmRemoval(crate);
    actions.append(archive, remove);
  }
  form.append(label, actions);
  form.onsubmit = (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      input.setCustomValidity('Inserisci il nome della cassa.');
      input.reportValidity();
      return;
    }
    if (crate) crate.name = name;
    else {
      crates.push({ id: crypto.randomUUID(), name, records: record ? [record] : [] });
      if (archiveView) toggleArchive();
    }
    const saved = persist();
    closeDialog();
    update();
    if (saved && record) toast('Aggiunto a ' + name);
  };
  input.oninput = () => input.setCustomValidity('');
  showDialog(crate ? 'Gestisci cassa' : 'Nuova cassa', form);
}
function confirmRemoval(crate) {
  const body = make('div', 'dialog-form');
  const actions = make('div', 'dialog-actions');
  const remove = action('Elimina');
  const cancel = action('Annulla', 'text-button');
  remove.onclick = () => {
    crates = crates.filter((item) => item.id !== crate.id);
    persist();
    if (crate.id === activeCrateId) selectCrate(null);
    closeDialog();
    update();
  };
  cancel.onclick = () => crateDialog(crate);
  actions.append(cancel, remove);
  body.append(make('p', '', 'Eliminare la cassa “' + crate.name + '”?'), actions);
  showDialog('Elimina cassa', body);
}


let playback;
let nativePlayback = null;
const releaseDetails = new Map();

async function playerCommand(command, args = {}) {
  const result = await chrome.runtime.sendMessage({ type: 'crate-player', command, ...args });
  if (!result?.ok) throw new Error(result?.error || 'La scheda YouTube non è disponibile.');
  return result.player;
}
function playbackRecordId() {
  return playback?.record.id ?? nativePlayback?.recordId;
}
function renderPlayer() {
  $('player').hidden = !playback && !nativePlayback;
  $('player-status').textContent = playback?.message
    || (nativePlayback?.kind === 'search' ? 'Risultati su YouTube' : '');
  $('try-video').hidden = !playback?.candidates.length || Boolean(playback?.busy);
  $('open-youtube').disabled = !nativePlayback;
  renderDeck();
}
function releaseInformation(record) {
  if (!keys.discogs || !record.discogs) return Promise.resolve(record);
  const cached = releaseDetails.get(record.id);
  if (cached) return Promise.resolve(cached);
  return discogsRelease(record.discogs, keys.discogs).then((detail) => {
    releaseDetails.set(record.id, detail);
    return detail;
  }).catch(() => record);
}
async function closePreview() {
  if (!playback && !nativePlayback) return;
  playback = null;
  try {
    await playerCommand('stop');
    if (!playback) nativePlayback = null;
  } catch {
    toast('Impossibile chiudere la scheda YouTube.');
  }
  renderPlayer();
}
async function focusYouTube() {
  try {
    nativePlayback = await playerCommand('focus');
  } catch {
    toast('Impossibile aprire la scheda YouTube.');
  }
  renderPlayer();
}
async function nextVideo(session) {
  if (playback !== session || session.busy) return;
  session.busy = true;
  session.message = 'Apro YouTube…';
  renderPlayer();
  try {
    if (!session.candidates.length && session.youtubeKey && !session.searched) {
      session.searched = true;
      session.message = 'Cerco il video…';
      renderPlayer();
      session.candidates = [...new Set(await findYouTube(session.details, session.youtubeKey))]
        .filter((id) => !session.played.has(id));
    }
  } catch {
    if (playback === session) toast('Ricerca automatica non disponibile. Apro la ricerca YouTube.');
  }
  if (playback !== session) return;

  try {
    const id = session.candidates.shift();
    if (id) session.played.add(id);
    const target = id ? { videoId: id } : { query: youtubeQuery(session.details) };
    const player = await playerCommand('open', { ...target, recordId: session.record.id });
    if (playback !== session) return;
    nativePlayback = player;
    session.message = '';
  } catch {
    if (playback !== session) return;
    playback = null;
    toast('Impossibile aprire la scheda YouTube.');
  } finally {
    if (playback === session) session.busy = false;
    renderPlayer();
  }
}
async function togglePreview() {
  const record = current();
  if (!record) return;
  if (playbackRecordId() === record.id) { closePreview(); return; }
  const session = { record, details: record, youtubeKey: keys.youtube, candidates: [], played: new Set(), searched: false, busy: false, message: 'Cerco il preascolto…' };
  playback = session;
  renderPlayer();
  session.details = record.discogs && keys.discogs ? await releaseInformation(record) : record;
  if (playback !== session) return;
  session.candidates = [...new Set([...(session.details.videos ?? []), ...(record.videos ?? [])].map(youtubeId).filter(Boolean))];
  nextVideo(session);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes[nativePlayerKey]) return;
  nativePlayback = changes[nativePlayerKey].newValue ?? null;
  if (!nativePlayback && !playback?.busy) playback = null;
  renderPlayer();
});

let mouseDrag;
function targetCrate(event) {
  return document.elementFromPoint(event.clientX, event.clientY)?.closest('.crate-button[data-crate-id]');
}
function clearDrag() {
  if (!mouseDrag) return;
  mouseDrag.ghost?.remove();
  mouseDrag.target?.classList.remove('drop-ready');
  mouseDrag = null;
}
$('stack').addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'mouse' || event.button !== 0) return;
  const plate = event.target.closest('.plate');
  const record = plate && records().find((item) => item.id === plate.dataset.id);
  if (record) mouseDrag = { record, x: event.clientX, y: event.clientY, ghost: null, target: null };
});
window.addEventListener('pointermove', (event) => {
  if (!mouseDrag) return;
  if (!event.buttons) { clearDrag(); return; }
  if (!mouseDrag.ghost) {
    if (Math.hypot(event.clientX - mouseDrag.x, event.clientY - mouseDrag.y) < 9) return;
    const ghost = make('div', 'drag-cover');
    ghost.setAttribute('aria-hidden', 'true');
    coverFor(mouseDrag.record, ghost);
    document.body.append(ghost);
    mouseDrag.ghost = ghost;
  }
  event.preventDefault();
  mouseDrag.ghost.style.left = event.clientX + 'px';
  mouseDrag.ghost.style.top = event.clientY + 'px';
  const target = targetCrate(event);
  if (mouseDrag.target !== target) {
    mouseDrag.target?.classList.remove('drop-ready');
    mouseDrag.target = target;
    target?.classList.add('drop-ready');
  }
});
window.addEventListener('pointerup', (event) => {
  if (!mouseDrag) return;
  const { record, ghost } = mouseDrag;
  const displaced = Math.hypot(event.clientX - mouseDrag.x, event.clientY - mouseDrag.y) >= 9;
  const crateId = (ghost || displaced) && targetCrate(event)?.dataset.crateId;
  clearDrag();
  if (ghost || displaced) ignoreClickUntil = performance.now() + 300;
  if (!crateId) return;
  const crate = availableCrates().find((item) => item.id === crateId);
  if (crate) saveToCrate(crate, record);
});
window.addEventListener('pointercancel', clearDrag);
window.addEventListener('blur', clearDrag);

$('settings-button').onclick = () => settings();
$('search-form').onsubmit = (event) => {
  event.preventDefault();
  search($('query').value);
};
$('reset-search').onclick = clearSearch;
$('empty-action').onclick = () => {
  if (activeCrateId) selectCrate(null);
  else if (!keys.discogs) settings(true);
  else if (!libraryLoading) loadLibrary({ all: Boolean(query) });
};
$('library-collection').onclick = () => switchLibrary('collection');
$('library-wantlist').onclick = () => switchLibrary('wantlist');
$('leave-view').onclick = () => activeCrateId ? selectCrate(null) : clearSearch();
$('manage-view').onclick = () => { if (activeCrate()) crateDialog(activeCrate()); };
$('new-crate').onclick = () => crateDialog();
$('archive-toggle').onclick = toggleArchive;
$('previous').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('save').onclick = () => saveRecord(current());
$('remove-record').onclick = removeFromOpenCrate;
$('listen').onclick = togglePreview;
$('close-player').onclick = () => {
  closePreview();
  if (current()) $('listen').focus();
};
$('try-video').onclick = () => { if (playback) nextVideo(playback); };
$('open-youtube').onclick = focusYouTube;
$('close-dialog').onclick = closeDialog;
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDialog();
});
document.addEventListener('keydown', (event) => {
  if (dialog.open || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target instanceof HTMLElement && (event.target.matches('input, textarea, select') || event.target.isContentEditable)) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    step(event.key === 'ArrowLeft' ? -1 : 1);
  }
  if (event.key === 'Escape') closePreview();
});
$('stage').addEventListener('wheel', (event) => {
  if (event.ctrlKey || (records().length < 2 && !canLoadMore())) return;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (Math.abs(delta) < 3) return;
  event.preventDefault();
  const now = performance.now();
  if (now - wheelTime < 275) return;
  wheelTime = now;
  step(delta > 0 ? 1 : -1);
}, { passive: false });
$('stage').addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse') return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
$('stage').addEventListener('pointercancel', () => { pointer = null; });
$('stage').addEventListener('pointerup', (event) => {
  if (pointer?.id !== event.pointerId) return;
  const x = event.clientX - pointer.x;
  const y = event.clientY - pointer.y;
  pointer = null;
  if (Math.abs(x) > 35 && Math.abs(x) > Math.abs(y) * 1.15) {
    ignoreClickUntil = performance.now() + 300;
    step(x < 0 ? 1 : -1);
  }
});
async function initialize() {
  try {
    const stored = await chrome.storage.session.get(keysKey);
    keys = stored[keysKey] ?? keys;
    discogsLibrary = createDiscogsLibrary(keys.discogs);
  } catch {
    toast('Impossibile leggere le impostazioni salvate.');
  }
  clearSearch();
  try { nativePlayback = await playerCommand('status'); }
  catch { /* The browser may still be starting the extension. */ }
  renderPlayer();
}
initialize();
