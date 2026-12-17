// Miniatury plików w stylu Dysku Google: podgląd zawartości zamiast samej ikony.
import { esc, extOf, isText, isOffice, isGoogle, googleInfo } from './common.js';
import { officeContent } from './office.js';

const W = 320, H = 240;
const cache = new Map(); // klucz: nazwa|rozmiar|data → html

let googleResolver = null;
export const setGoogleResolver = (fn) => { googleResolver = fn; };

const keyOf = (e) => `${e.name}|${e.size}|${e.mtime}`;
export const cachedThumb = (e) => cache.get(keyOf(e));

function remember(e, html) {
  cache.set(keyOf(e), html);
  if (cache.size > 600) cache.delete(cache.keys().next().value);
  return html;
}

function toDataUrl(src, w, h) {
  const scale = Math.min(1, W / w, H / h) * 1.0;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

function imageThumb(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { try { res(toDataUrl(img, img.naturalWidth || W, img.naturalHeight || H)); } catch { res(null); } URL.revokeObjectURL(url); };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}

function videoThumb(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (r) => { clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); res(r); };
    const t = setTimeout(() => done(null), 8000);
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 10); };
    v.onseeked = () => { try { done(toDataUrl(v, v.videoWidth, v.videoHeight)); } catch { done(null); } };
    v.onerror = () => done(null);
    v.src = url;
  });
}

let pdfjsP = null;
const pdfjs = () => (pdfjsP ??= import('./vendor/pdfjs/pdf.min.mjs').then((m) => {
  m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return m;
}));

async function pdfThumb(file) {
  if (file.size > 60e6) return null;
  const lib = await pdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: (W * 1.5) / vp0.width });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, canvas: c, viewport: vp }).promise;
    return c.toDataURL('image/jpeg', 0.82);
  } finally { task.destroy(); }
}

// HTML z treścią dokumentu Office – używany w miniaturach i podglądach
export function officeHtml(content, full = false) {
  if (!content) return null;
  if (content.type === 'doc') {
    const paras = content.paras.map((p) => p.h ? `<h${p.h + 1}>${esc(p.text)}</h${p.h + 1}>` : `<p>${esc(p.text) || '&nbsp;'}</p>`).join('');
    return `<div class="paper doc${full ? ' full' : ''}">${paras || '<p class="hint">(dokument jest pusty)</p>'}</div>`;
  }
  if (content.type === 'sheet') {
    const rows = content.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
    return `<div class="paper sheet${full ? ' full' : ''}"><table>${rows || '<tr><td class="hint">(arkusz jest pusty)</td></tr>'}</table></div>`;
  }
  if (content.type === 'slides') {
    const slides = content.slides.map((s, i) => `<div class="slide-card">${s.length ? `<b>${esc(s[0])}</b>${s.slice(1, full ? 999 : 5).map((l) => `<span>${esc(l)}</span>`).join('')}` : ''}${full ? `<i>${i + 1}</i>` : ''}</div>`).join('');
    return `<div class="slides${full ? ' full' : ''}">${slides || '<div class="slide-card"></div>'}</div>`;
  }
  return null;
}

// Zwraca HTML miniatury albo null (wtedy zostaje duża ikona)
export async function makeThumb(e, file) {
  const hit = cachedThumb(e);
  if (hit !== undefined) return hit;
  let html = null;
  try {
    if (e.kind === 'image' && file.size < 30e6) {
      const src = await imageThumb(file);
      if (src) html = `<img src="${src}" alt="">`;
    } else if (e.kind === 'video') {
      const src = await videoThumb(file);
      if (src) html = `<img src="${src}" alt=""><span class="play"></span>`;
    } else if (e.kind === 'pdf') {
      const src = await pdfThumb(file);
      if (src) html = `<img class="page" src="${src}" alt="">`;
    } else if (isOffice(e.name)) {
      html = officeHtml(await officeContent(file, extOf(e.name)));
    } else if (isText(e) && extOf(e.name) !== 'svg') {
      const text = await file.slice(0, 2500).text();
      html = `<div class="paper text"><pre>${esc(text)}</pre></div>`;
    } else if (isGoogle(e.kind)) {
      const g = googleResolver ? await googleResolver(e) : await googleInfo(file, e.name, e.kind);
      // Miniatura z Dysku Google – ładuje się, gdy jesteś zalogowany w Chrome na to samo konto
      if (g.thumbUrl) html = `<img class="remote page" src="${esc(g.thumbUrl)}" alt="" referrerpolicy="no-referrer">`;
      else return null; // nie zapamiętuj – może pojawić się po zalogowaniu
    }
  } catch (err) { console.warn('Miniatura:', e.name, err); }
  return remember(e, html);
}
