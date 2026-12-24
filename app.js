import { artworkAspect, artworkKey, decodeCrateArtwork, prepareArtwork, storedArtwork } from './artwork.js';
import { createDiscogsLibrary, discogsRelease, filterDiscogsRecords, findYouTube, youtubeQuery, youtubeId } from './sources.js';

const $ = (id) => document.getElementById(id);
const icons = {
  search: '<circle cx="10.5" cy="10.5" r="6.25"/><path d="m15.25 15.25 4.25 4.25"/>',
  left: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  right: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  move: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M8 13h8m-3-3 3 3-3 3"/>',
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
const discogsTokenKey = 'crate-vinili.discogs-token.v1';
const nativePlayerKey = 'crateYouTubeTab';
const folderPinsKey = 'crate-vinili.folder-pins.v1';
const libraryLabels = { collection: 'Collezione', wantlist: 'Wantlist' };
let crates = read(localStorage, libraryKey, []);
let keys = { discogs: '', youtube: '' };
let archiveView = false;
let explorer = [];
let librarySource = 'collection';
let folderId = 0;
let folderList = [];
let renderedFolders;
let folderOwner = '';
let folderError = '';
let foldersLoading = false;
let artworks = {};
let folderPins = read(localStorage, folderPinsKey, []);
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
  return Boolean(keys.discogs && !activeCrateId && discogsLibrary.list(librarySource, folderId).more);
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
  const sourceName = librarySource === 'collection' && selectedFolder() ? selectedFolder().name : libraryLabels[librarySource];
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
  renderFolderTools();
  $('move-record').hidden = !record || !folderList.length || Boolean(crate) || librarySource !== 'collection';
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
function pinnedFolders() {
  if (archiveView || !folderOwner) return [];
  return folderList.filter((folder) => folderPins.includes(folderArtworkKey(folder.id)));
}
function renderMiniRecords(button, records) {
  const covers = button.querySelector('.mini-records');
  covers.replaceChildren();
  records.forEach((record, i) => {
    const sleeve = make('span', 'mini-sleeve');
    sleeve.style.setProperty('--left', (12 + i * (records.length === 4 ? 12 : 16)) + '%');
    sleeve.style.setProperty('--lift', String(.137 - i * .032));
    sleeve.style.setProperty('--rotate', (-13 + i * 8) + 'deg');
    coverFor(record, sleeve, true);
    covers.append(sleeve);
  });
}
function shelfButton(name, selected, records, key) {
  const button = $('mini-crate').content.firstElementChild.cloneNode(true);
  button.classList.toggle('is-selected', selected);
  button.setAttribute('aria-pressed', String(selected));
  button.querySelector('.crate-name').textContent = name;
  renderCrateArtwork(button.querySelector('.mini'), key);
  renderMiniRecords(button, records);
  return button;
}
function replaceFolderPreview(id, records) {
  const button = $('crates').querySelector('[data-folder-id="' + id + '"]');
  if (button) renderMiniRecords(button, records.slice(0, 4));
}

const failedFolderPreviews = new WeakSet();
let previewAccount;
async function loadFolderPreviews() {
  const account = discogsLibrary;
  if (previewAccount === account) return;
  previewAccount = account;
  try {
    while (account === discogsLibrary) {
      const folder = pinnedFolders().find(({ id }) => {
        const list = account.list('collection', id);
        return !list.page && !failedFolderPreviews.has(list);
      });
      if (!folder) break;
      const list = account.list('collection', folder.id);
      try {
        const preview = await account.loadNext('collection', folder.id);
        if (account === discogsLibrary && preview === account.list('collection', folder.id)) {
          replaceFolderPreview(folder.id, preview.records);
        }
      } catch {
        failedFolderPreviews.add(list);
      }
    }
  } finally {
    if (previewAccount === account) previewAccount = null;
  }
}
function renderCrates() {
  const container = $('crates');
  const scrollY = container.scrollTop;
  const scrollX = container.scrollLeft;
  const displayed = crates.filter((crate) => Boolean(crate.archived) === archiveView);
  const toggle = $('archive-toggle');
  const label = archiveView ? 'Mostra casse attive' : 'Mostra archivio';
  toggle.setAttribute('aria-pressed', String(archiveView));
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
  $('archive-empty').hidden = !archiveView || displayed.length > 0;
  const pinned = pinnedFolders();
  container.hidden = !displayed.length && !pinned.length;
  container.replaceChildren();
  for (const crate of displayed) {
    const selected = activeCrateId === crate.id;
    const button = shelfButton(crate.name, selected, crate.records.slice(-4), artworkKey('crate', crate.id));
    if (!crate.archived) button.dataset.crateId = crate.id;
    button.onclick = () => selectCrate(selected ? null : crate.id);
    container.append(button);
  }
  for (const folder of pinned) {
    const selected = !activeCrateId && librarySource === 'collection' && folderId === folder.id;
    const records = discogsLibrary.list('collection', folder.id).records.slice(0, 4);
    const button = shelfButton(folder.name, selected, records, folderArtworkKey(folder.id));
    button.classList.add('folder-pin');
    button.dataset.folderId = String(folder.id);
    button.setAttribute('aria-label', folder.name + ' · Discogs');
    button.onclick = () => switchFolder(folder.id);
    container.append(button);
  }
  container.scrollTop = scrollY;
  container.scrollLeft = scrollX;
  if (pinned.length) loadFolderPreviews();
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
  const selectedFolderId = folderId;
  let list = discogsLibrary.list(source, selectedFolderId);
  const loaded = explorer.length;
  libraryLoading = true;
  libraryError = '';
  renderDeck();
  try {
    do {
      list = await discogsLibrary.loadNext(source, selectedFolderId);
      if (run !== libraryRun) return;
      refreshExplorer();
      if (source === 'collection' && selectedFolderId && list.page === 1) replaceFolderPreview(selectedFolderId, list.records);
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
  const items = discogsLibrary.list(librarySource, folderId).records;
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
  const list = discogsLibrary.list(librarySource, folderId);
  if (keys.discogs && list.more && (!list.page || query)) loadLibrary({ all: Boolean(query) });
}
function switchLibrary(source) {
  if (librarySource === source && !activeCrateId && !query && !folderId) return;
  librarySource = source;
  folderId = 0;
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
const legacyArtwork = new Map();
const appliedArtwork = new WeakMap();
function renderCrateArtwork(crate, key) {
  const saved = artworks[key];
  const src = storedArtwork(saved);
  if (appliedArtwork.get(crate) === saved) return;
  appliedArtwork.set(crate, saved);

  function apply(image) {
    const aspect = artworkAspect(image);
    const imageSrc = storedArtwork(image);
    crate.classList.toggle('uses-artwork', Boolean(aspect && imageSrc));
    if (aspect && imageSrc) {
      crate.style.setProperty('--crate-image', 'url("' + imageSrc + '")');
      crate.style.setProperty('--crate-aspect', String(aspect));
    } else {
      crate.style.removeProperty('--crate-image');
      crate.style.removeProperty('--crate-aspect');
    }
  }

  if (!src || artworkAspect(saved)) {
    apply(saved);
    return;
  }
  if (!legacyArtwork.has(src)) {
    legacyArtwork.set(src, decodeCrateArtwork(src).catch(() => null));
  }
  apply(null);
  legacyArtwork.get(src).then((image) => {
    if (appliedArtwork.get(crate) === saved) apply(image);
  });
}
async function setArtwork(key, source) {
  if (source) {
    await chrome.storage.local.set({ [key]: source });
    artworks[key] = source;
  } else {
    await chrome.storage.local.remove(key);
    delete artworks[key];
  }
}
function editArtwork(key) {
  const wrapper = make('div', 'artwork-editor');
  const label = make('label', '', 'Immagine della cassa');
  const input = make('input');
  input.type = 'file';
  input.accept = '.png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml';
  label.append(input);
  const preview = make('img', 'artwork-preview');
  preview.alt = 'Anteprima immagine';
  const remove = action('Rimuovi immagine', 'text-button');
  const status = make('p', 'fine-print');
  status.setAttribute('role', 'status');
  let value = artworks[key];
  let modified = false;
  let reading = null;
  let failure = '';

  function render() {
    const source = storedArtwork(value);
    preview.hidden = remove.hidden = !source;
    if (source) preview.src = source;
    else preview.removeAttribute('src');
  }
  input.onchange = () => {
    if (!input.files[0]) return;
    failure = '';
    status.textContent = 'Carico l’immagine…';
    const current = prepareArtwork(input.files[0]);
    reading = current;
    current.then((image) => {
      if (reading !== current) return;
      value = image;
      modified = true;
      status.textContent = '';
      render();
    }).catch((error) => {
      if (reading !== current) return;
      failure = error.message;
      status.textContent = failure;
      input.value = '';
    }).finally(() => { if (reading === current) reading = null; });
  };
  remove.onclick = () => {
    reading = null;
    input.value = '';
    status.textContent = failure = '';
    value = null;
    modified = true;
    render();
  };
  wrapper.append(label, preview, remove, status);
  render();
  async function ready() {
    if (reading) await reading;
    if (failure) throw new Error(failure);
  }
  return {
    wrapper, ready,
    async save(destination = key) {
      await ready();
      if (modified) await setArtwork(destination, value);
    },
  };
}

function selectedFolder() {
  return folderList.find((folder) => folder.id === folderId);
}
function folderArtworkKey(id) {
  return artworkKey('discogs', id, folderOwner);
}
function renderFolderTools() {
  const select = $('discogs-folder');
  $('folder-controls').hidden = librarySource !== 'collection' || !keys.discogs || Boolean(activeCrateId);
  if (renderedFolders !== folderList) {
    renderedFolders = folderList;
    select.replaceChildren(make('option', '', 'Tutti i dischi'));
    select.options[0].value = '0';
    for (const folder of folderList) {
      const option = make('option', '', folder.name);
      option.value = String(folder.id);
      select.append(option);
    }
  }
  select.value = String(folderId);
  select.disabled = foldersLoading || !folderList.length;
  const label = folderError ? 'Riprova a caricare le cartelle'
    : selectedFolder() ? 'Gestisci cartella Discogs' : 'Crea cartella Discogs';
  $('manage-folder').disabled = foldersLoading;
  $('manage-folder').title = label;
  $('manage-folder').setAttribute('aria-label', label);
  const crate = activeCrate();
  const key = crate ? artworkKey('crate', crate.id)
    : librarySource === 'collection' && folderOwner && folderId ? folderArtworkKey(folderId) : '';
  renderCrateArtwork($('stage'), key);
}
async function loadFolders() {
  if (!keys.discogs || foldersLoading) return;
  const account = discogsLibrary;
  foldersLoading = true;
  folderError = '';
  renderFolderTools();
  try {
    const [username, folders] = await Promise.all([account.username(), account.folders()]);
    if (account !== discogsLibrary) return;
    folderOwner = username;
    folderList = folders;
    if (folderId && !selectedFolder()) switchFolder(0);
  } catch (error) {
    if (account === discogsLibrary) folderError = error.message;
  } finally {
    if (account === discogsLibrary) {
      foldersLoading = false;
      update();
    }
  }
}
function switchFolder(id) {
  librarySource = 'collection';
  folderId = id;
  clearSearch();
}
function folderDialog(folder = null) {
  if (!folderOwner) { loadFolders(); return; }
  const account = discogsLibrary;
  const owner = folderOwner;
  const form = make('form', 'dialog-form');
  const key = folder ? folderArtworkKey(folder.id) : '';
  const label = make('label', '', 'Nome della cartella');
  const name = make('input');
  name.required = true;
  name.value = folder?.name ?? '';
  label.append(name);
  if (folder) name.readOnly = true;
  const editor = editArtwork(key);
  const pin = make('input');
  pin.type = 'checkbox';
  pin.checked = folder ? folderPins.includes(key) : true;
  const pinLabel = make('label', 'check');
  pinLabel.append(pin, document.createTextNode('Mostra tra le casse'));
  const buttons = make('div', 'dialog-actions');
  const submit = action(folder ? 'Salva' : 'Crea su Discogs');
  submit.type = 'submit';
  buttons.append(submit);
  if (folder) {
    const create = action('Nuova cartella Discogs', 'text-button');
    create.onclick = () => folderDialog();
    buttons.append(create);
  }
  const status = make('p');
  status.setAttribute('role', 'status');
  form.append(label, editor.wrapper, pinLabel, buttons, status);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled || account !== discogsLibrary) return;
    submit.disabled = true;
    let id = folder?.id;
    let savedName = name.value.trim();
    try {
      await editor.ready();
      if (account !== discogsLibrary) return;
      if (!id) {
        if (!savedName) { status.textContent = 'Inserisci il nome della cartella.'; return; }
        const created = await account.saveFolder(0, savedName);
        if (account !== discogsLibrary) return;
        id = Number(created?.id);
        if (!id) { status.textContent = 'Cartella da verificare. Ricarico l’elenco Discogs.'; loadFolders(); closeDialog(); return; }
        savedName = created.name || savedName;
        folderList = [...folderList, { id, name: savedName }];
      }
      const artKey = artworkKey('discogs', id, owner);
      try {
        await editor.save(artKey);
        folderPins = folderPins.filter((item) => item !== artKey);
        if (pin.checked) folderPins.push(artKey);
        localStorage.setItem(folderPinsKey, JSON.stringify(folderPins));
      } catch {
        toast('Cartella disponibile. Riprova a salvare l’immagine o la scorciatoia.');
      }
      if ($('dialog-body').contains(form)) closeDialog();
      if (account === discogsLibrary) switchFolder(id);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  showDialog(folder ? 'Cartella Discogs' : 'Nuova cartella Discogs', form);
}

async function moveToFolder(record, destination) {
  if (!keys.discogs || record?.discogs?.type !== 'release') return;
  const account = discogsLibrary;
  const folderContext = !activeCrateId && librarySource === 'collection' ? folderId : 0;
  const waiting = make('p', '', 'Cerco le tue copie su Discogs…');
  showDialog('Sposta su Discogs', waiting);
  try {
    let owned = await account.copies(record.discogs.number);
    if (!dialog.open || !$('dialog-body').contains(waiting)) return;
    if (account !== discogsLibrary) return;
    if (folderContext && owned.some((copy) => copy.folderId === folderContext)) {
      owned = owned.filter((copy) => copy.folderId === folderContext);
    }
    if (!owned.length) {
      waiting.textContent = 'Non ho trovato una copia spostabile nella tua Collezione.';
      return;
    }
    if (!folderList.length) {
      waiting.textContent = 'Carica prima le cartelle Discogs.';
      return;
    }
    const form = make('form', 'dialog-form');
    const copySelect = make('select');
    for (const [i, copy] of owned.entries()) {
      const folder = folderList.find((item) => item.id === copy.folderId)?.name ?? 'Cartella ' + copy.folderId;
      const date = copy.date ? ' · ' + copy.date.slice(0, 10) : '';
      const option = make('option', '', 'Copia ' + (i + 1) + ' · ' + folder + date);
      option.value = String(copy.id);
      copySelect.append(option);
    }
    const copiesLabel = make('label', '', 'Copia');
    copiesLabel.append(copySelect);
    const target = make('select');
    for (const folder of folderList) {
      const option = make('option', '', folder.name);
      option.value = String(folder.id);
      target.append(option);
    }
    if (destination) target.value = String(destination);
    else target.value = String(folderList.find((folder) => folder.id !== owned[0].folderId)?.id ?? owned[0].folderId);
    const targetLabel = make('label', '', 'Cartella di destinazione');
    targetLabel.append(target);
    const submit = action('Sposta su Discogs');
    submit.type = 'submit';
    const status = make('p');
    status.setAttribute('role', 'status');
    form.append(make('p', '', record.artist + ' — ' + record.title), copiesLabel, targetLabel, submit, status);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled || account !== discogsLibrary) return;
      submit.disabled = true;
      status.textContent = '';
      const expected = owned.find((item) => item.id === Number(copySelect.value));
      const targetId = Number(target.value);
      try {
        const latest = (await account.copies(record.discogs.number)).find((item) => item.id === expected?.id);
        if (!latest || latest.folderId !== expected.folderId) throw new Error('La posizione della copia è cambiata. Riapri lo spostamento.');
        if (latest.folderId === targetId) {
          status.textContent = 'La copia è già in questa cartella.';
          return;
        }
        await account.moveCopy(record.discogs.number, latest, targetId);
        if (account !== discogsLibrary) return;
        if ($('dialog-body').contains(form)) closeDialog();
        if (!activeCrateId && librarySource === 'collection') search(query);
        else renderCrates();
        toast('Copia spostata su Discogs.');
      } catch (error) {
        status.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    };
    showDialog('Sposta su Discogs', form);
  } catch (error) {
    if (dialog.open && $('dialog-body').contains(waiting)) waiting.textContent = error.message;
  }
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
  const privacy = make('p', 'fine-print', 'Il token Discogs è salvato in questo profilo Brave. La chiave YouTube vale per la sessione.');
  const notice = make('p', 'fine-print', 'This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ');
  notice.append(link('Data provided by Discogs.', 'https://www.discogs.com/'));
  const save = action('Salva');
  save.type = 'submit';
  form.append(discogsField, discogsHelp, youtubeField, youtubeHelp, save, privacy, notice);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (save.disabled) return;
    const token = discogs.value.trim();
    const reconnect = token !== keys.discogs;
    save.disabled = true;
    try {
      await chrome.storage.local.set({ [discogsTokenKey]: token });
    } catch {
      toast('Impossibile salvare il token Discogs in Brave.');
      save.disabled = false;
      return;
    }
    keys = { discogs: token, youtube: youtube.value.trim() };
    chrome.storage.session.set({ [keysKey]: { youtube: keys.youtube } })
      .catch(() => toast('La chiave YouTube vale fino al prossimo caricamento.'));
    closeDialog();
    if (reconnect) {
      discogsLibrary = createDiscogsLibrary(token);
      folderList = [];
      folderOwner = '';
      folderError = '';
      foldersLoading = false;
      folderId = 0;
      loadFolders();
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
  const crateId = crate?.id ?? crypto.randomUUID();
  const editor = editArtwork(artworkKey('crate', crateId));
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
  form.append(label, editor.wrapper, actions);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = input.value.trim();
    if (!name) {
      input.setCustomValidity('Inserisci il nome della cassa.');
      input.reportValidity();
      return;
    }
    submit.disabled = true;
    try { await editor.save(); }
    catch (error) { submit.disabled = false; toast(error.message || 'Impossibile salvare l’immagine.'); return; }
    if (crate) crate.name = name;
    else {
      crates.push({ id: crateId, name, records: record ? [record] : [] });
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
    if (persist()) setArtwork(artworkKey('crate', crate.id), '').catch(() => {});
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
  if (area === 'local') {
    const changed = Object.entries(changes).filter(([key]) => key.startsWith('crate-artwork:'));
    if (!changed.length) return;
    for (const [key, { newValue }] of changed) {
      if (newValue) artworks[key] = newValue;
      else delete artworks[key];
    }
    update();
    return;
  }
  if (area !== 'session' || !changes[nativePlayerKey]) return;
  nativePlayback = changes[nativePlayerKey].newValue ?? null;
  if (!nativePlayback && !playback?.busy) playback = null;
  renderPlayer();
});

let mouseDrag;
function targetCrate(event) {
  return document.elementFromPoint(event.clientX, event.clientY)?.closest('.crate-button:is([data-crate-id], [data-folder-id])');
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
  const destination = ghost || displaced ? targetCrate(event)?.dataset : null;
  clearDrag();
  if (ghost || displaced) ignoreClickUntil = performance.now() + 300;
  if (destination?.folderId) { moveToFolder(record, Number(destination.folderId)); return; }
  if (!destination?.crateId) return;
  const crate = availableCrates().find((item) => item.id === destination.crateId);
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
$('discogs-folder').onchange = (event) => switchFolder(Number(event.target.value));
$('manage-folder').onclick = () => folderError ? loadFolders() : folderDialog(selectedFolder());
$('move-record').onclick = () => moveToFolder(current());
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
    const [session, local] = await Promise.all([
      chrome.storage.session.get(keysKey).catch(() => ({})),
      chrome.storage.local.get(null),
    ]);
    const previous = session[keysKey] ?? {};
    const savedToken = local[discogsTokenKey];
    keys = {
      discogs: typeof savedToken === 'string' ? savedToken : previous.discogs ?? '',
      youtube: previous.youtube ?? '',
    };
    artworks = Object.fromEntries(Object.entries(local).filter(([key]) => key.startsWith('crate-artwork:')));
    if (typeof savedToken !== 'string' && keys.discogs) {
      chrome.storage.local.set({ [discogsTokenKey]: keys.discogs })
        .catch(() => toast('Impossibile conservare il token Discogs in Brave.'));
    }
    discogsLibrary = createDiscogsLibrary(keys.discogs);
  } catch {
    toast('Impossibile leggere le impostazioni salvate.');
  }
  clearSearch();
  loadFolders();
  try { nativePlayback = await playerCommand('status'); }
  catch { /* The browser may still be starting the extension. */ }
  renderPlayer();
}
initialize();
