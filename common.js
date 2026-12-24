// Wspólne elementy: typy plików, ikony w stylu Dysku Google, formatowanie, motyw, pliki Google

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- typy plików ---------- */
const EXT_KIND = {};
Object.entries({
  image: 'jpg jpeg png gif webp bmp svg avif ico',
  video: 'mp4 webm mkv mov m4v ogv',
  audio: 'mp3 wav ogg oga m4a flac aac opus',
  pdf: 'pdf',
  doc: 'doc docx odt rtf',
  sheet: 'xls xlsx ods csv tsv',
  slide: 'ppt pptx odp',
  archive: 'zip rar 7z tar gz tgz bz2 xz',
  code: 'js mjs ts jsx tsx json html htm css py java c cpp h cs go rs rb php sh xml yml yaml sql kt swift toml',
  text: 'txt md log ini cfg conf srt',
}).forEach(([k, list]) => list.split(' ').forEach((e) => (EXT_KIND[e] = k)));

// Pliki Google z Dysku na Chromebooku (.gdoc itd.) oraz skróty tworzone przez aplikację (.gdoc.html)
const GEXT = { gdoc: 'gdoc', gsheet: 'gsheet', gslides: 'gslide', gform: 'gform', gdraw: 'gdraw', gsite: 'gother', gmap: 'gother', gtable: 'gother', gjam: 'gother', glink: 'gother', gscript: 'gother' };
export const GSHORT = { '.gdoc.html': 'gdoc', '.gsheet.html': 'gsheet', '.gslides.html': 'gslide', '.gform.html': 'gform', '.gdraw.html': 'gdraw' };

export const KIND = {
  folder: { c: '#5b8def', t: 'Folder' },
  file: { c: '#80868b', t: 'Plik' },
  image: { c: '#ea4335', t: 'Obraz' },
  video: { c: '#c5221f', t: 'Wideo' },
  audio: { c: '#9334e6', t: 'Dźwięk' },
  pdf: { c: '#ea4335', t: 'PDF' },
  doc: { c: '#2b579a', t: 'Dokument Word' },
  sheet: { c: '#217346', t: 'Arkusz' },
  slide: { c: '#d24726', t: 'Prezentacja' },
  archive: { c: '#5f6368', t: 'Archiwum' },
  code: { c: '#12b5cb', t: 'Kod' },
  text: { c: '#5f6368', t: 'Tekst' },
  gdoc: { c: '#4285f4', t: 'Dokument Google', g: true },
  gsheet: { c: '#0f9d58', t: 'Arkusz Google', g: true },
  gslide: { c: '#f4b400', t: 'Prezentacja Google', g: true },
  gform: { c: '#7248b9', t: 'Formularz Google', g: true },
  gdraw: { c: '#db4437', t: 'Rysunek Google', g: true },
  gother: { c: '#1a73e8', t: 'Plik Google', g: true },
};

export const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
export function kindOf(name) {
  const l = name.toLowerCase();
  for (const [suf, k] of Object.entries(GSHORT)) if (l.endsWith(suf)) return k;
  const x = extOf(name);
  return GEXT[x] || EXT_KIND[x] || 'file';
}
export const isGoogle = (kind) => !!KIND[kind]?.g;
export const isText = (e) => ['text', 'code'].includes(e.kind) || ['csv', 'tsv', 'svg'].includes(extOf(e.name)) || (e.type || '').startsWith('text/');
export const isOffice = (name) => ['docx', 'xlsx', 'pptx', 'odt'].includes(extOf(name));

/* ---------- ikony w stylu Dysku Google ---------- */
const W = '#fff';
const letter = (t, size = 10) => `<text x="12" y="${12 + size * 0.36}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${W}" font-family="Roboto, Arial, sans-serif">${t}</text>`;
const GLYPH = {
  gdoc: `<path d="M7.5 8.5h9M7.5 11.5h9M7.5 14.5h9M7.5 17h5" stroke="${W}" stroke-width="1.5" stroke-linecap="round"/>`,
  text: `<path d="M7.5 8.5h9M7.5 11.5h9M7.5 14.5h9M7.5 17h5" stroke="${W}" stroke-width="1.5" stroke-linecap="round"/>`,
  gsheet: `<rect x="6.75" y="7.25" width="10.5" height="9.5" rx=".8" fill="none" stroke="${W}" stroke-width="1.5"/><path d="M6.75 10.5h10.5M6.75 13.6h10.5M10.5 7.25v9.5" stroke="${W}" stroke-width="1.5"/>`,
  gslide: `<rect x="6.5" y="8" width="11" height="8" rx="1" fill="none" stroke="${W}" stroke-width="1.7"/>`,
  gform: `<circle cx="8.3" cy="9" r="1.15" fill="${W}"/><circle cx="8.3" cy="12" r="1.15" fill="${W}"/><circle cx="8.3" cy="15" r="1.15" fill="${W}"/><path d="M11 9h5.5M11 12h5.5M11 15h5.5" stroke="${W}" stroke-width="1.5" stroke-linecap="round"/>`,
  gdraw: `<circle cx="9.5" cy="10" r="2.8" fill="${W}"/><path d="M12.5 17.5l2.8-5 2.8 5z" fill="${W}"/>`,
  gother: letter('G', 11),
  doc: letter('W', 11),
  sheet: letter('X', 11),
  slide: letter('P', 11),
  pdf: letter('PDF', 6.6),
  image: `<circle cx="9.3" cy="9.3" r="1.6" fill="${W}"/><path d="M6.5 16.8l3.4-4.4 2.4 2.9 2-2.5 3.2 4z" fill="${W}"/>`,
  video: `<path d="M10 8.3v7.4l6-3.7z" fill="${W}"/>`,
  audio: `<path d="M15.5 6.5v8.2a2.4 2.4 0 1 1-1.5-2.2V9l-4 .9v6.2a2.4 2.4 0 1 1-1.5-2.2V8.6z" fill="${W}"/>`,
  archive: `<path d="M11 5.5h2v1.8h-2zM11 8.3h2v1.8h-2zM11 11.1h2v1.8h-2z" fill="${W}"/><rect x="10" y="13.6" width="4" height="4" rx="1" fill="none" stroke="${W}" stroke-width="1.4"/>`,
  code: `<path d="M9.5 8.5L6.2 12l3.3 3.5M14.5 8.5l3.3 3.5-3.3 3.5" fill="none" stroke="${W}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
  file: `<path d="M8.5 6.5h4.5l3 3v8h-7.5z" fill="none" stroke="${W}" stroke-width="1.5" stroke-linejoin="round"/>`,
};

export function icon(kind, size = 24, cls = '', color = null) {
  const k = KIND[kind] || KIND.file;
  const c = color || k.c;
  if (kind === 'folder') {
    return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="${c}" d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>`;
  }
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="${c}"/>${GLYPH[kind] || GLYPH.file}</svg>`;
}

export const FOLDER_COLORS = [
  [null, 'Domyślny'], ['#5f6368', 'Szary'], ['#d93025', 'Czerwony'], ['#e8710a', 'Pomarańczowy'],
  ['#f9ab00', 'Żółty'], ['#1e8e3e', 'Zielony'], ['#12b5cb', 'Morski'], ['#1a73e8', 'Niebieski'],
  ['#9334e6', 'Fioletowy'], ['#e52592', 'Różowy'], ['#8d6e63', 'Brązowy'], ['#202124', 'Czarny'],
];

/* ---------- formatowanie ---------- */
export const fmtSize = (b) => {
  if (b == null) return '—';
  if (b < 1024) return b + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return b.toLocaleString('pl-PL', { maximumFractionDigits: b < 10 ? 1 : 0 }) + ' ' + u[i];
};
export const fmtDate = (t) => {
  if (!t) return '—';
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'dziś, ' + time;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'wczoraj, ' + time;
  return d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};

/* ---------- motyw: automatyczny / jasny / ciemny ---------- */
const darkMq = matchMedia('(prefers-color-scheme: dark)');
export const THEMES = { auto: 'Automatyczny', light: 'Jasny', dark: 'Ciemny' };
export const themePref = () => localStorage.getItem('theme') || 'auto';
export function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'auto' && darkMq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = dark ? '#282a2d' : '#f1f4f9';
}
export function initTheme(onChange) {
  applyTheme();
  darkMq.addEventListener('change', () => { applyTheme(); onChange?.(); });
  // Zmiana w innym oknie aplikacji (np. w oknie podglądu)
  addEventListener('storage', (e) => { if (e.key === 'theme') { applyTheme(); onChange?.(); } });
}

/* ---------- pliki Google ---------- */
const GPATH = { gdoc: 'document', gsheet: 'spreadsheets', gslide: 'presentation', gform: 'forms', gdraw: 'drawings' };
const ID_RE = /^[-\w]{10,}$/;
export const GMIME = {
  gdoc: 'application/vnd.google-apps.document', gsheet: 'application/vnd.google-apps.spreadsheet',
  gslide: 'application/vnd.google-apps.presentation', gform: 'application/vnd.google-apps.form', gdraw: 'application/vnd.google-apps.drawing',
};
export const googleBase = (name) => name.replace(/\.g(doc|sheet|slides|form)\.html$/i, '').replace(/\.g[a-z]+$/i, '');

// Adresy dokumentu Google na podstawie identyfikatora
export function googleUrls(kind, id) {
  return {
    url: GPATH[kind] ? `https://docs.google.com/${GPATH[kind]}/d/${id}/edit` : `https://drive.google.com/open?id=${id}`,
    previewUrl: ['gdoc', 'gsheet', 'gslide'].includes(kind) ? `https://docs.google.com/${GPATH[kind]}/d/${id}/preview` : `https://drive.google.com/file/d/${id}/preview`,
    thumbUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w480`,
  };
}

// Odczytuje adres i identyfikator pliku Google ze skrótu .gdoc.html albo z pliku .gdoc z Dysku na Chromebooku.
// Przeszukuje całą treść (JSON, adres URL, identyfikator), bo format zależy od wersji systemu.
export async function googleInfo(file, name, kind) {
  let text = '', readError = null;
  try { if (file && file.size < 1e6) text = await file.text(); } catch (e) { readError = e.message || String(e); }
  let url = null, id = null;
  const m = text.match(/data-gurl="([^"]+)"/);
  if (m) url = m[1].replace(/&amp;/g, '&');
  else {
    try {
      const j = JSON.parse(text);
      url = j.url || j.alternateLink || j.webViewLink || null;
      id = j.doc_id || j.id || j.file_id || (j.resource_id ? String(j.resource_id).split(':').pop() : null);
    } catch { /* nie JSON */ }
  }
  if (!url) url = (text.match(/https:\/\/(?:docs|drive)\.google\.com\/[^\s"'<>\\]+/) || [])[0] || null;
  if (url && !/^https:\/\/([a-z0-9-]+\.)*google\.com\//i.test(url)) url = null;
  if (!id && url) id = (url.match(/\/d\/([-\w]{10,})/) || url.match(/[?&]id=([-\w]{10,})/) || [])[1] || null;
  if (!id) id = (text.match(/"(?:doc_id|resource_id|id)"\s*:\s*"(?:[a-z]+:)?([-\w]{20,})"/) || [])[1] || null;
  if (id && !ID_RE.test(id)) id = null;
  const base = googleBase(name);
  const u = id ? googleUrls(kind, id) : null;
  if (!url && u) url = u.url;
  const found = !!url;
  if (!url) url = 'https://drive.google.com/drive/search?q=' + encodeURIComponent(base);
  return { id, url, previewUrl: u?.previewUrl || null, thumbUrl: u?.thumbUrl || null, found, base,
    diag: { size: file ? file.size : null, readError, sample: text.slice(0, 160) } };
}
