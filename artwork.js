const prefix = 'crate-artwork:';
const maxBytes = 5 * 1024 * 1024;
const maxPngEdge = 4096;
const artworkEdge = 512;
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];

export function artworkKey(kind, id, owner = '') {
  return prefix + kind + ':' + encodeURIComponent(owner) + ':' + encodeURIComponent(id);
}

export function storedArtwork(value) {
  const source = typeof value === 'string' ? value : value?.src;
  return typeof source === 'string' && /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/=]+$/.test(source) ? source : '';
}

export function artworkAspect(value) {
  const width = value?.width;
  const height = value?.height;
  return Number.isInteger(width) && width > 0 && width <= artworkEdge
    && Number.isInteger(height) && height > 0 && height <= artworkEdge ? width / height : 0;
}

async function validatedImage(file) {
  if (!file || file.size === 0 || file.size > maxBytes) {
    throw new Error('Scegli un PNG, JPG o SVG fino a 5 MB.');
  }
  const header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  const png = header.length === 24 && pngSignature.every((byte, i) => byte === header[i])
    && String.fromCharCode(...header.slice(12, 16)) === 'IHDR';
  if (png) {
    const view = new DataView(header.buffer);
    const dimensions = [view.getUint32(16), view.getUint32(20)];
    if (dimensions.some((size) => size === 0 || size > maxPngEdge)) {
      throw new Error('Il PNG può essere grande al massimo 4096 × 4096 px.');
    }
    return file.slice(0, file.size, 'image/png');
  }

  if (header[0] === 255 && header[1] === 216 && header[2] === 255) {
    return file.slice(0, file.size, 'image/jpeg');
  }

  if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') {
    const source = await file.text();
    const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
    const root = xml.documentElement;
    if (xml.doctype || root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg'
        || xml.getElementsByTagNameNS('*', 'parsererror').length) {
      throw new Error('Questo file SVG non è valido.');
    }
    return new Blob([source], { type: 'image/svg+xml' });
  }
  throw new Error('Scegli un file PNG, JPG o SVG.');
}


function trimTransparentEdges(canvas, context) {
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 8) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error('L’immagine è trasparente.');
  if (left === 0 && top === 0 && right === width - 1 && bottom === height - 1) return canvas;
  const trimmed = document.createElement('canvas');
  trimmed.width = right - left + 1;
  trimmed.height = bottom - top + 1;
  trimmed.getContext('2d').drawImage(canvas, left, top, trimmed.width, trimmed.height, 0, 0, trimmed.width, trimmed.height);
  return trimmed;
}

export async function decodeCrateArtwork(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) throw new Error('Immagine vuota.');
  const scale = Math.min(1, artworkEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const crate = trimTransparentEdges(canvas, context);
  return { src: crate.toDataURL('image/webp', .82), width: crate.width, height: crate.height };
}

export async function prepareArtwork(file) {
  const blob = await validatedImage(file);
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await decodeCrateArtwork(objectUrl);
  } catch {
    throw new Error('Impossibile leggere l’immagine.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
