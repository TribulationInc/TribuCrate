const discogsRoot = 'https://api.discogs.com';

function safeWebUrl(value, protocol = 'https:') {
  try {
    const url = new URL(value);
    return url.protocol === protocol && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
function discogsWebUrl(value) {
  const url = safeWebUrl(value);
  return url && ['discogs.com', 'www.discogs.com'].includes(url.hostname) ? url.href : null;
}
export function discogsAddress(input) {
  let text = input.trim();
  if (/^(www\.)?discogs\.com\//i.test(text)) text = 'https://' + text;
  const url = discogsWebUrl(text);
  let match = url && new URL(url).pathname.match(/\/(release|master)\/(\d+)(?:[-/]|$)/);
  if (!match) {
    const tag = text.match(/^\[?([rm])(\d+)\]?$/i);
    if (!tag) return null;
    match = [tag[0], tag[1].toLowerCase() === 'r' ? 'release' : 'master', tag[2]];
  }
  return { type: match[1], number: match[2] };
}
function discogsArtist(artists) {
  return artists?.map((row, i) => {
    const name = row.name.replace(/\s\(\d+\)$/, '');
    return i < artists.length - 1 ? name + (row.join ? ' ' + row.join + ' ' : ', ') : name;
  }).join('') || 'Vari artisti';
}
async function requestDiscogs(path, token, body) {
  const headers = { Authorization: 'Discogs token=' + token, Accept: 'application/vnd.discogs.v2.discogs+json' };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(discogsRoot + path, {
    headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(14000),
  }).catch(() => { throw new Error('Discogs non è raggiungibile. Riprova tra poco.'); });
  if (response.status === 403 && path.startsWith('/users/')) throw new Error('Discogs ha negato l’accesso a questa lista.');
  if (response.status === 401 || response.status === 403) throw new Error('Controlla il token Discogs nelle impostazioni.');
  if (response.status === 429) throw new Error('Discogs ha raggiunto il limite di richieste. Riprova tra poco.');
  if (response.status === 404) throw new Error('Disco non trovato su Discogs.');
  if (!response.ok) throw new Error('Discogs non è raggiungibile. Riprova tra poco.');
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
async function discogsUsername(token) {
  const identity = await requestDiscogs('/oauth/identity', token);
  if (!identity.username) throw new Error('Discogs non ha restituito il nome del tuo account.');
  return identity.username;
}
async function discogsLibraryPage(source, username, token, page, folderId) {
  const collection = source === 'collection';
  const suffix = collection ? '/collection/folders/' + folderId + '/releases' : '/wants';
  const params = new URLSearchParams({ page, per_page: 100 });
  const result = await requestDiscogs('/users/' + encodeURIComponent(username) + suffix + '?' + params, token);
  const items = collection ? result.releases : result.wants;
  const records = items.flatMap((entry) => {
    const info = entry.basic_information;
    const number = String(info?.id ?? entry.id ?? '');
    if (!info?.title || !/^\d+$/.test(number)) return [];
    return [{
      id: 'release-' + number,
      group: info.master_id ? 'master-' + info.master_id : null,
      discogs: { type: 'release', number },
      artist: discogsArtist(info.artists),
      title: info.title,
      cover: safeWebUrl(info.cover_image)?.href ?? safeWebUrl(info.thumb)?.href ?? '',
      url: 'https://www.discogs.com/release/' + number,
    }];
  });
  return { records, more: page < Number(result.pagination?.pages ?? page) };
}
export function createDiscogsLibrary(token) {
  let identity;
  const lists = new Map();

  function username() {
    identity ??= discogsUsername(token).catch((error) => {
      identity = null;
      throw error;
    });
    return identity;
  }

  function list(source, folderId = 0) {
    const key = source === 'collection' ? source + ':' + folderId : source;
    if (!lists.has(key)) {
      lists.set(key, { records: [], seen: new Set(), page: 0, more: true, pending: null });
    }
    return lists.get(key);
  }

  function loadNext(source, folderId = 0) {
    const target = list(source, folderId);
    if (!target.more) return Promise.resolve(target);
    if (target.pending) return target.pending;
    const page = target.page + 1;
    target.pending = username().then((owner) => discogsLibraryPage(source, owner, token, page, folderId)).then((result) => {
      for (const record of result.records) {
        if (target.seen.has(record.id)) continue;
        target.seen.add(record.id);
        target.records.push(record);
      }
      target.page = page;
      target.more = result.more;
      return target;
    }).finally(() => { target.pending = null; });
    return target.pending;
  }

  async function collectionRequest(suffix, body) {
    const owner = await username();
    return requestDiscogs('/users/' + encodeURIComponent(owner) + '/collection' + suffix, token, body);
  }

  async function folders() {
    const result = await collectionRequest('/folders');
    return (result.folders ?? []).map((folder) => ({ id: Number(folder.id), name: folder.name }))
      .filter((folder) => Number.isInteger(folder.id) && folder.id > 0 && typeof folder.name === 'string');
  }

  async function saveFolder(folderId, name) {
    return collectionRequest(folderId ? '/folders/' + folderId : '/folders', { name });
  }

  async function copies(releaseId) {
    const copiesById = new Map();
    for (let page = 1, total = 1; page <= total; page++) {
      const params = new URLSearchParams({ page, per_page: 100 });
      const result = await collectionRequest('/releases/' + releaseId + '?' + params);
      total = Number(result.pagination?.pages ?? page);
      for (const item of result.releases ?? []) {
        const id = Number(item.instance_id);
        const folderId = Number(item.folder_id);
        if (id > 0 && folderId > 0) copiesById.set(id, { id, folderId, date: item.date_added });
      }
    }
    return [...copiesById.values()];
  }

  async function moveCopy(releaseId, copy, destination) {
    if (copy.folderId === destination) return;
    await collectionRequest('/folders/' + copy.folderId + '/releases/' + releaseId + '/instances/' + copy.id, { folder_id: destination });
    lists.delete('collection:' + copy.folderId);
    lists.delete('collection:' + destination);
    lists.delete('collection:0');
  }

  return { username, list, loadNext, folders, saveFolder, copies, moveCopy };
}
export function filterDiscogsRecords(records, query) {
  if (!query) return records;
  const address = discogsAddress(query);
  if (address) {
    return records.filter((record) => address.type === 'release'
      ? record.discogs.number === address.number
      : record.group === 'master-' + address.number);
  }
  const terms = normalize(query).split(' ');
  return records.filter((record) => {
    const label = normalize(record.artist + ' ' + record.title);
    return terms.every((term) => label.includes(term));
  });
}
export async function discogsRelease(address, token) {
  const resource = await requestDiscogs('/' + address.type + 's/' + address.number, token);
  const image = resource.images?.find((item) => item.type === 'primary') ?? resource.images?.[0];
  const artist = discogsArtist(resource.artists);
  const track = resource.tracklist?.find((item) => item.type_ === 'track' && item.title)?.title || '';
  const videos = (resource.videos ?? []).map((item) => youtubeId(item.uri)).filter(Boolean);
  return {
    id: address.type + '-' + resource.id,
    group: resource.master_id ? 'master-' + resource.master_id : null,
    discogs: address,
    artist,
    title: resource.title,
    track,
    cover: safeWebUrl(image?.uri)?.href ?? '',
    url: discogsWebUrl(resource.uri) ?? 'https://www.discogs.com/' + address.type + '/' + address.number,
    videos,
  };
}
export function youtubeId(src) {
  if (/^[A-Za-z0-9_-]{11}$/.test(src ?? '')) return src;
  const url = safeWebUrl(src) ?? safeWebUrl(src, 'http:');
  if (!url) return null;
  let id;
  if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1];
  else if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id ?? '') ? id : null;
}
export function youtubeQuery(record) {
  return [record.artist, record.track || record.title, record.track ? record.title : ''].filter(Boolean).join(' ');
}
function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\d]+/gu, ' ').trim();
}
export async function findYouTube(record, key) {
  const params = new URLSearchParams({
    key, q: youtubeQuery(record),
    part: 'snippet', type: 'video',
    maxResults: 8, order: 'relevance',
  });
  const response = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('Ricerca YouTube non disponibile. Controlla la chiave o apri YouTube.');
  const result = await response.json();
  const artist = normalize(record.artist);
  const track = normalize(record.track || record.title);
  const ranked = result.items.map((row, index) => {
    const title = normalize(row.snippet.title);
    const channel = normalize(row.snippet.channelTitle);
    const score = 6 * Number(title.includes(track)) + 4 * Number(title.includes(artist))
      + 4 * Number(channel === artist || channel === artist + ' topic')
      + 2 * Number(/official|audio/.test(title))
      - 4 * Number(/\b(cover|reaction|karaoke|tutorial)\b/.test(title));
    return { id: youtubeId(row.id.videoId), score, index };
  });
  return ranked.filter((row) => row.id && row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((row) => row.id);
}

