// Pliki – menedżer plików PWA dla Chromebooka
// Dostęp do plików: File System Access API. Google: Drive API v3 (zakres drive.file).

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEMO = new URLSearchParams(location.search).has('demo');

/* ============================================================
   Przechowywanie (IndexedDB na uchwyty folderów)
   ============================================================ */
const idb = (() => {
  let dbp;
  const open = () => (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('pliki', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode);
      const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req?.result);
      t.onerror = () => rej(t.error);
    });
  };
  return { get: (k) => run('readonly', (s) => s.get(k)), set: (k, v) => run('readwrite', (s) => s.put(v, k)) };
})();

/* ============================================================
   Typy plików i ikony
   ============================================================ */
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

const KIND = {
  folder: { c: '#5b8def', t: 'Folder' },
  file: { c: '#9aa0a6', t: 'Plik' },
  image: { c: '#d93025', t: 'Obraz' },
  video: { c: '#e8710a', t: 'Wideo' },
  audio: { c: '#9334e6', t: 'Dźwięk' },
  pdf: { c: '#ea4335', t: 'PDF' },
  doc: { c: '#4285f4', t: 'Dokument' },
  sheet: { c: '#0f9d58', t: 'Arkusz' },
  slide: { c: '#f4b400', t: 'Prezentacja' },
  archive: { c: '#8d6e63', t: 'Archiwum' },
  code: { c: '#12b5cb', t: 'Kod' },
  text: { c: '#5f6368', t: 'Tekst' },
  gdoc: { c: '#4285f4', t: 'Dokument Google', g: 'D' },
  gsheet: { c: '#0f9d58', t: 'Arkusz Google', g: 'A' },
  gslide: { c: '#f4b400', t: 'Prezentacja Google', g: 'P' },
  gform: { c: '#7248b9', t: 'Formularz Google', g: 'F' },
};
// Skróty do plików Google zapisywane lokalnie jako małe pliki .html
const GSHORT = { '.gdoc.html': 'gdoc', '.gsheet.html': 'gsheet', '.gslides.html': 'gslide', '.gform.html': 'gform' };

const extOf = (n) => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
function kindOf(name) {
  const l = name.toLowerCase();
  for (const [suf, k] of Object.entries(GSHORT)) if (l.endsWith(suf)) return k;
  return EXT_KIND[extOf(name)] || 'file';
}
const isText = (e) => ['text', 'code'].includes(e.kind) || ['csv', 'tsv', 'svg'].includes(extOf(e.name)) || (e.type || '').startsWith('text/');

function icon(kind, size = 24, cls = '') {
  const k = KIND[kind] || KIND.file;
  if (kind === 'folder') {
    return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="${k.c}" d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>`;
  }
  const g = k.g ? `<text x="12" y="17.5" text-anchor="middle" font-size="8" font-weight="700" fill="#fff" font-family="sans-serif">${k.g}</text>` : '';
  return `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="${k.c}" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"/><path fill="#fff" fill-opacity=".45" d="M14 2v4a2 2 0 0 0 2 2h4z"/>${g}</svg>`;
}

const fmtSize = (b) => {
  if (b == null) return '—';
  if (b < 1024) return b + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
  return b.toLocaleString('pl-PL', { maximumFractionDigits: b < 10 ? 1 : 0 }) + ' ' + u[i];
};
const fmtDate = (t) => {
  if (!t) return '—';
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'dziś, ' + time;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'wczoraj, ' + time;
  return d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};

/* ============================================================
   Stan
   ============================================================ */
const state = {
  roots: [],          // [{id, name, handle, temp?}]
  rootId: null,
  stack: [],          // ścieżka: [{name, handle}]
  entries: [],        // zawartość bieżącego folderu
  sel: new Set(),     // nazwy zaznaczonych
  anchor: null,       // do zaznaczania z Shift
  view: localStorage.getItem('view') || 'list',
  sortKey: localStorage.getItem('sortKey') || 'name',
  sortDir: +(localStorage.getItem('sortDir') || 1),
  filter: '',
  clip: null,         // {mode:'copy'|'cut', src: dirHandle, items:[handle]}
  preview: localStorage.getItem('preview') !== '0',
  focus: null,        // nazwa elementu w podglądzie
};
const cwd = () => state.stack.at(-1)?.handle || null;
const byName = (n) => state.entries.find((e) => e.name === n);
const selected = () => state.entries.filter((e) => state.sel.has(e.name));

/* ============================================================
   Powiadomienia i okna dialogowe
   ============================================================ */
function toast(msg, action, ms = 4500) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
    ms = Math.max(ms, 9000);
  }
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

// Ogólne okno: zwraca null (anulowano) albo {value, checked}
function ask({ title, text = '', label = '', value = '', ok = 'OK', danger = false, input = true, checkbox = null, select = null, html = '' }) {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog">
    <h2>${esc(title)}</h2>
    ${text ? `<p>${esc(text)}</p>` : ''}${html}
    ${input ? `<label for="dlgIn">${esc(label)}</label><input type="text" id="dlgIn" value="${esc(value)}" autocomplete="off" spellcheck="false">` : ''}
    ${checkbox ? `<label class="check"><input type="checkbox" id="dlgChk" ${checkbox.checked ? 'checked' : ''}> ${esc(checkbox.label)}</label>` : ''}
    <div class="btns"><button class="btn" value="cancel" formnovalidate>Anuluj</button><button class="btn ${danger ? 'danger' : 'primary'}" value="ok" id="dlgOk">${esc(ok)}</button></div>
  </form>`;
  return new Promise((res) => {
    const inp = $('#dlgIn', dlg);
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return res(null);
      res({ value: inp ? inp.value.trim() : '', checked: !!$('#dlgChk', dlg)?.checked });
    };
    dlg.returnValue = '';
    dlg.showModal();
    if (inp) {
      inp.focus();
      const [a, b] = select || [0, inp.value.length];
      inp.setSelectionRange(a, b);
    } else $('#dlgOk', dlg).focus();
  });
}

const badName = (n) => !n || n === '.' || n === '..' || /[\\/:*?"<>|]/.test(n);

/* ============================================================
   Operacje na plikach
   ============================================================ */
async function namesIn(dir) {
  const s = new Set();
  for await (const k of dir.keys()) s.add(k);
  return s;
}
function uniqueName(names, name) {
  if (!names.has(name)) return name;
  const i = name.lastIndexOf('.');
  const [base, ext] = i > 0 ? [name.slice(0, i), name.slice(i)] : [name, ''];
  for (let n = 1; ; n++) {
    const c = `${base} (${n})${ext}`;
    if (!names.has(c)) return c;
  }
}
async function writeFile(dir, name, data) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
  return fh;
}
async function copyEntry(h, dest, name) {
  if (h.kind === 'file') return writeFile(dest, name, await h.getFile());
  if ((await h.resolve(dest)) !== null) throw new Error('Nie można skopiować folderu do jego własnego wnętrza');
  const nd = await dest.getDirectoryHandle(name, { create: true });
  for await (const c of h.values()) await copyEntry(c, nd, c.name);
}
async function moveEntry(h, srcDir, dest, name) {
  if (typeof h.move === 'function') {
    try { await h.move(dest, name); return; } catch { /* brak wsparcia – przejdź do kopiowania */ }
  }
  await copyEntry(h, dest, name);
  await srcDir.removeEntry(h.name, { recursive: true });
}

async function busy(label, fn) {
  const st = $('#status');
  const prev = st.innerHTML;
  st.textContent = label + '…';
  try { return await fn(); }
  catch (e) { console.error(e); toast(e.message || String(e)); }
  finally { st.innerHTML = prev; }
}

const actions = {
  async newFolder() {
    const dir = cwd(); if (!dir) return;
    const r = await ask({ title: 'Nowy folder', label: 'Nazwa', value: uniqueName(await namesIn(dir), 'Nowy folder'), ok: 'Utwórz' });
    if (!r) return;
    if (badName(r.value)) return toast('Nieprawidłowa nazwa');
    await busy('Tworzenie folderu', async () => {
      if ((await namesIn(dir)).has(r.value)) throw new Error('Element o tej nazwie już istnieje');
      await dir.getDirectoryHandle(r.value, { create: true });
      await loadDir([r.value]);
    });
  },
  async newText() {
    const dir = cwd(); if (!dir) return;
    const value = uniqueName(await namesIn(dir), 'Nowy dokument.txt');
    const r = await ask({ title: 'Nowy plik tekstowy', label: 'Nazwa', value, ok: 'Utwórz', select: [0, value.lastIndexOf('.')] });
    if (!r) return;
    if (badName(r.value)) return toast('Nieprawidłowa nazwa');
    await busy('Tworzenie pliku', async () => {
      if ((await namesIn(dir)).has(r.value)) throw new Error('Element o tej nazwie już istnieje');
      await writeFile(dir, r.value, '');
      await loadDir([r.value]);
      openPreview(r.value, true);
    });
  },
  upload() { if (cwd()) $('#uploadInput').click(); },
  copy() { setClip('copy'); },
  cut() { setClip('cut'); },
  async paste() {
    const dir = cwd(), clip = state.clip;
    if (!dir || !clip) return;
    await busy(clip.mode === 'cut' ? 'Przenoszenie' : 'Kopiowanie', async () => {
      const names = await namesIn(dir);
      const same = await clip.src.isSameEntry(dir);
      const added = [];
      for (const h of clip.items) {
        if (clip.mode === 'cut' && same) continue;
        const name = uniqueName(names, h.name);
        names.add(name);
        if (clip.mode === 'cut') await moveEntry(h, clip.src, dir, name);
        else await copyEntry(h, dir, name);
        added.push(name);
      }
      if (clip.mode === 'cut') state.clip = null;
      await loadDir(added);
      if (added.length) toast(`${clip.mode === 'cut' ? 'Przeniesiono' : 'Skopiowano'}: ${added.length}`);
    });
  },
  async rename() {
    const [e] = selected(); if (!e) return;
    const dot = e.isDir ? -1 : e.name.lastIndexOf('.');
    const r = await ask({ title: 'Zmień nazwę', label: 'Nowa nazwa', value: e.name, ok: 'Zmień', select: [0, dot > 0 ? dot : e.name.length] });
    if (!r || r.value === e.name) return;
    if (badName(r.value)) return toast('Nieprawidłowa nazwa');
    const dir = cwd();
    await busy('Zmiana nazwy', async () => {
      if ((await namesIn(dir)).has(r.value)) throw new Error('Element o tej nazwie już istnieje');
      let done = false;
      if (typeof e.handle.move === 'function') { try { await e.handle.move(r.value); done = true; } catch { /* fallback */ } }
      if (!done) { await copyEntry(e.handle, dir, r.value); await dir.removeEntry(e.name, { recursive: true }); }
      await loadDir([r.value]);
    });
  },
  async delete() {
    const items = selected(); if (!items.length) return;
    const what = items.length === 1 ? `„${items[0].name}”` : `${items.length} elementy`;
    const r = await ask({ title: 'Usunąć na stałe?', text: `${what} zostanie trwale usunięte z dysku. Tej operacji nie można cofnąć.`, input: false, ok: 'Usuń', danger: true });
    if (!r) return;
    await busy('Usuwanie', async () => {
      for (const e of items) await cwd().removeEntry(e.name, { recursive: true });
      await loadDir();
      toast(`Usunięto: ${items.length}`);
    });
  },
  async download() {
    for (const e of selected().filter((x) => !x.isDir)) {
      const url = URL.createObjectURL(await e.handle.getFile());
      const a = Object.assign(document.createElement('a'), { href: url, download: e.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  },
  toGoogle() { const [e] = selected(); if (e) Google.convert(e); },
  selectAll() { visible().forEach((e) => state.sel.add(e.name)); refreshSel(); },
  up() { if (state.stack.length > 1) { const from = state.stack.pop().name; loadDir([from]); } },
  open(e) { openEntry(e); },
};

function setClip(mode) {
  const items = selected(); if (!items.length) return;
  state.clip = { mode, src: cwd(), items: items.map((e) => e.handle) };
  toast(`${mode === 'cut' ? 'Wycięto' : 'Skopiowano'} do schowka: ${items.length}`);
  render();
}

/* ============================================================
   Miejsca (foldery główne)
   ============================================================ */
async function loadRoots() {
  state.roots = (await idb.get('roots')) || [];
  if (DEMO && navigator.storage?.getDirectory) {
    state.roots.unshift({ id: 'opfs', name: 'Pamięć aplikacji', handle: await navigator.storage.getDirectory(), temp: true });
  }
}
const saveRoots = () => idb.set('roots', state.roots.filter((r) => !r.temp).map(({ id, name, handle }) => ({ id, name, handle })));

async function addRoot() {
  if (!('showDirectoryPicker' in window)) return toast('Ta przeglądarka nie obsługuje dostępu do folderów. Użyj Chrome na Chromebooku.');
  let h;
  try { h = await window.showDirectoryPicker({ id: 'pliki', mode: 'readwrite' }); }
  catch (e) { if (e.name !== 'AbortError') toast('Nie można otworzyć folderu: ' + e.message); return; }
  for (const r of state.roots) if (await r.handle.isSameEntry(h)) return openRoot(r.id);
  const r = { id: String(Date.now()), name: h.name, handle: h };
  state.roots.push(r);
  await saveRoots();
  openRoot(r.id);
}
async function removeRoot(id) {
  state.roots = state.roots.filter((r) => r.id !== id);
  await saveRoots();
  if (state.rootId === id) { state.rootId = null; state.stack = []; state.entries = []; }
  render();
}
async function verify(h) {
  const o = { mode: 'readwrite' };
  if (!h.queryPermission || (await h.queryPermission(o)) === 'granted') return true;
  return (await h.requestPermission(o)) === 'granted';
}
async function openRoot(id) {
  const r = state.roots.find((x) => x.id === id); if (!r) return;
  try { if (!(await verify(r.handle))) return toast('Bez zgody na dostęp nie można otworzyć folderu'); }
  catch (e) { return toast('Folder jest niedostępny: ' + e.message); }
  state.rootId = id;
  state.stack = [{ name: r.name, handle: r.handle }];
  localStorage.setItem('lastRoot', id);
  $('#sidebar').classList.remove('open');
  await loadDir();
}

/* ============================================================
   Wczytywanie folderu
   ============================================================ */
let loadSeq = 0;
async function loadDir(selectNames = []) {
  const dir = cwd();
  const seq = ++loadSeq;
  if (!dir) { state.entries = []; return render(); }
  const handles = [];
  try { for await (const h of dir.values()) handles.push(h); }
  catch (e) { toast('Nie można odczytać folderu: ' + e.message); }
  const entries = await Promise.all(handles.map(async (h) => {
    const e = { name: h.name, handle: h, isDir: h.kind === 'directory', kind: h.kind === 'directory' ? 'folder' : kindOf(h.name), size: null, mtime: null, type: '' };
    if (!e.isDir) { try { const f = await h.getFile(); e.size = f.size; e.mtime = f.lastModified; e.type = f.type; } catch { /* plik niedostępny */ } }
    return e;
  }));
  if (seq !== loadSeq) return;
  state.entries = entries;
  state.sel = new Set(selectNames.filter((n) => byName(n)));
  state.anchor = selectNames[0] || null;
  if (state.focus && !byName(state.focus)) state.focus = null;
  if (!state.focus || !state.sel.has(state.focus)) state.focus = [...state.sel][0] || null;
  render();
  renderPreview();
  if (selectNames[0]) document.querySelector(`[data-name="${CSS.escape(selectNames[0])}"]`)?.scrollIntoView({ block: 'nearest' });
}

function visible() {
  const q = state.filter.toLowerCase();
  const list = q ? state.entries.filter((e) => e.name.toLowerCase().includes(q)) : [...state.entries];
  const { sortKey: k, sortDir: d } = state;
  const coll = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
  list.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let r = 0;
    if (k === 'size') r = (a.size ?? -1) - (b.size ?? -1);
    else if (k === 'mtime') r = (a.mtime ?? 0) - (b.mtime ?? 0);
    else if (k === 'type') r = coll.compare(KIND[a.kind].t, KIND[b.kind].t);
    return (r || coll.compare(a.name, b.name)) * (k === 'name' || r ? d : 1);
  });
  return list;
}

/* ============================================================
   Renderowanie
   ============================================================ */
let thumbUrls = [];
function render() {
  renderRoots();
  renderCrumbs();
  renderGoogleSide();
  const files = $('#files');
  files.className = 'files ' + state.view;
  thumbUrls.forEach(URL.revokeObjectURL);
  thumbUrls = [];
  $('#viewBtn').innerHTML = state.view === 'list'
    ? '<svg viewBox="0 0 24 24"><path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M3 5h18v2H3zm0 6h18v2H3zm0 6h18v2H3z"/></svg>';
  $('#viewBtn').title = state.view === 'list' ? 'Widok siatki' : 'Widok listy';
  $('#previewBtn').classList.toggle('on', state.preview);
  $('#preview').classList.toggle('off', !state.preview);
  $('#upBtn').disabled = state.stack.length < 2;

  if (!cwd()) { files.innerHTML = welcomeHtml(); updateUi(); return; }
  const list = visible();
  const cut = state.clip?.mode === 'cut' && state.clip.src === cwd() ? new Set(state.clip.items.map((h) => h.name)) : null;
  const cls = (e) => (state.sel.has(e.name) ? ' sel' : '') + (cut?.has(e.name) ? ' cut' : '');

  if (!list.length) {
    files.innerHTML = `<div class="empty">${icon('folder', 72)}<p>${state.filter ? 'Brak wyników dla „' + esc(state.filter) + '”' : 'Ten folder jest pusty'}</p><small>Przeciągnij tu pliki albo użyj przycisku „Nowy”</small></div>`;
  } else if (state.view === 'list') {
    const h = (key, label) => `<button data-sort="${key}" class="${state.sortKey === key ? 'sorted' : ''}" data-arrow="${state.sortDir > 0 ? '↑' : '↓'}">${label}</button>`;
    files.innerHTML = `<div class="row head">${h('name', 'Nazwa')}${h('size', 'Rozmiar')}${h('type', 'Typ')}${h('mtime', 'Zmodyfikowano')}</div>` +
      list.map((e) => `<div class="row${cls(e)}" data-name="${esc(e.name)}" draggable="true">
        <div class="name">${icon(e.kind)}<span title="${esc(e.name)}">${esc(e.name)}</span></div>
        <div class="meta">${e.isDir ? '—' : fmtSize(e.size)}</div>
        <div class="meta type">${KIND[e.kind].t}</div>
        <div class="meta date">${fmtDate(e.mtime)}</div></div>`).join('');
  } else {
    files.innerHTML = '<div class="grid-wrap">' + list.map((e) => `<div class="tile${cls(e)}" data-name="${esc(e.name)}" draggable="true">
        <div class="thumb">${icon(e.kind, 56)}</div>
        <div class="tname">${icon(e.kind, 18)}<span title="${esc(e.name)}">${esc(e.name)}</span></div></div>`).join('') + '</div>';
    loadThumbs(list.filter((e) => e.kind === 'image' && e.size < 20e6).slice(0, 300));
  }
  updateUi();
}

async function loadThumbs(list) {
  const seq = loadSeq;
  for (const e of list) {
    if (seq !== loadSeq || state.view !== 'grid') return;
    const el = document.querySelector(`.tile[data-name="${CSS.escape(e.name)}"] .thumb`);
    if (!el) continue;
    try {
      const url = URL.createObjectURL(await e.handle.getFile());
      thumbUrls.push(url);
      el.innerHTML = `<img src="${url}" alt="" loading="lazy">`;
    } catch { /* pomiń */ }
  }
}

function welcomeHtml() {
  const supported = 'showDirectoryPicker' in window;
  return `<div class="welcome">
    <img class="big" src="icons/icon.svg" alt="">
    <h1>Witaj w Plikach</h1>
    ${supported
      ? `<p>Dodaj folder z Chromebooka (np. „Pobrane” albo podfolder „Moje pliki”),<br>aby przeglądać, porządkować i edytować pliki.</p>
         <div class="cta"><button class="btn primary" data-welcome="add">Dodaj folder</button>${state.roots.length ? `<button class="btn" data-welcome="last">Otwórz ostatni</button>` : ''}</div>`
      : `<p><b>Ta przeglądarka nie obsługuje dostępu do plików.</b><br>Otwórz aplikację w Chrome na Chromebooku lub komputerze.</p>`}
    <p style="margin-top:28px">Dokumenty Google możesz tworzyć od razu z panelu bocznego.</p>
  </div>`;
}

function renderRoots() {
  $('#roots').innerHTML = state.roots.map((r) => `<li><div class="nav-item ${r.id === state.rootId ? 'active' : ''}" role="button" tabindex="0" data-root="${r.id}">
      ${icon('folder', 20)}<span class="label" title="${esc(r.name)}">${esc(r.name)}</span>
      ${r.temp ? '' : `<button class="x" data-unroot="${r.id}" title="Usuń z listy (pliki zostaną)" aria-label="Usuń z listy">✕</button>`}
    </div></li>`).join('');
}

function renderCrumbs() {
  $('#crumbs').innerHTML = state.stack.map((s, i) => `<li><button data-crumb="${i}" title="${esc(s.name)}">${esc(s.name)}</button></li>`).join('');
}

// Odśwież tylko zaznaczenie (bez przebudowy listy – inaczej psuje się podwójne kliknięcie)
function refreshSel() {
  document.querySelectorAll('#files [data-name]').forEach((el) => el.classList.toggle('sel', state.sel.has(el.dataset.name)));
  updateUi();
}

function updateUi() {
  const sel = selected();
  const one = sel.length === 1;
  const has = !!cwd();
  document.querySelectorAll('#actions button').forEach((b) => {
    const need = b.dataset.need;
    let ok = has;
    if (need === '1') ok = has && sel.length > 0;
    if (need === 'one') ok = has && one;
    if (need === 'files') ok = has && sel.some((e) => !e.isDir);
    if (need === 'convertible') ok = has && one && !!Google.targetFor(sel[0]);
    if (b.dataset.act === 'paste') ok = has && !!state.clip;
    b.disabled = !ok;
  });
  const total = sel.reduce((s, e) => s + (e.size || 0), 0);
  $('#status').innerHTML = has
    ? `<span>${visible().length} elem.</span>${sel.length ? `<span>Zaznaczono: ${sel.length}${total ? ' · ' + fmtSize(total) : ''}</span>` : ''}${state.clip ? `<span class="clip">Schowek: ${state.clip.items.length} (${state.clip.mode === 'cut' ? 'wycięte' : 'skopiowane'})</span>` : ''}`
    : '<span>Nie wybrano folderu</span>';
}

/* ============================================================
   Podgląd
   ============================================================ */
let previewUrl = null, previewSeq = 0;
function openPreview(name, edit = false) {
  state.focus = name;
  if (!state.preview) { state.preview = true; localStorage.setItem('preview', '1'); render(); }
  renderPreview(edit);
}
async function renderPreview(edit = false) {
  const pv = $('#preview');
  const seq = ++previewSeq;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  const e = state.focus && byName(state.focus);
  if (!e) {
    const n = state.sel.size;
    pv.innerHTML = `<div class="empty" style="padding:40px 10px">${n > 1 ? `Zaznaczono ${n} elementy` : 'Wybierz plik, aby zobaczyć podgląd'}</div>`;
    return;
  }
  if (e.isDir) {
    let count = 0;
    try { for await (const _ of e.handle.keys()) count++; } catch { /* */ }
    if (seq !== previewSeq) return;
    pv.innerHTML = `<div class="pv-media">${icon('folder', 72, 'big')}</div><h3>${esc(e.name)}</h3>
      <dl><dt>Typ</dt><dd>Folder</dd><dt>Zawartość</dt><dd>${count} elem.</dd></dl>
      <div class="pv-actions"><button class="btn primary" data-pv="open">Otwórz</button></div>`;
    return;
  }
  let file;
  try { file = await e.handle.getFile(); } catch (err) { pv.innerHTML = `<p class="hint">Nie można odczytać pliku: ${esc(err.message)}</p>`; return; }
  if (seq !== previewSeq) return;
  const url = (previewUrl = URL.createObjectURL(file));
  let media = `<div class="pv-media">${icon(e.kind, 72, 'big')}</div>`;
  let body = '';
  if (e.kind === 'image') media = `<div class="pv-media"><img src="${url}" alt=""></div>`;
  else if (e.kind === 'video') media = `<div class="pv-media"><video src="${url}" controls></video></div>`;
  else if (e.kind === 'audio') media = `<div class="pv-media"><audio src="${url}" controls></audio></div>`;
  else if (e.kind === 'pdf') media = `<div class="pv-media"><iframe src="${url}" title="Podgląd PDF"></iframe></div>`;
  else if (KIND[e.kind].g) {
    const gurl = await readShortcut(file);
    body = gurl ? `<p class="hint">Skrót do pliku na Dysku Google.</p>` : `<p class="hint">Nie znaleziono adresu w skrócie.</p>`;
  } else if (isText(e) && file.size < 2e6) {
    const text = await file.text();
    if (seq !== previewSeq) return;
    body = edit
      ? `<textarea id="pvEdit" spellcheck="false">${esc(text)}</textarea><div class="pv-actions"><button class="btn primary" data-pv="save">Zapisz (Ctrl+S)</button><button class="btn" data-pv="cancel">Anuluj</button></div>`
      : `<pre>${esc(text.slice(0, 200000)) || '<span class="hint">(plik jest pusty)</span>'}</pre>`;
  }
  const target = Google.targetFor(e);
  pv.innerHTML = `${media}<h3>${esc(e.name)}</h3>
    <dl><dt>Typ</dt><dd>${KIND[e.kind].t}${extOf(e.name) ? ` <span class="hint">(.${esc(extOf(e.name))})</span>` : ''}</dd>
      <dt>Rozmiar</dt><dd>${fmtSize(file.size)}</dd><dt>Zmieniono</dt><dd>${new Date(file.lastModified).toLocaleString('pl-PL')}</dd></dl>
    <div class="pv-actions">
      ${KIND[e.kind].g ? '<button class="btn primary" data-pv="gopen">Otwórz w Google</button>' : '<button class="btn primary" data-pv="tab">Otwórz w nowej karcie</button>'}
      ${isText(e) && !edit && file.size < 2e6 ? '<button class="btn" data-pv="edit">Edytuj</button>' : ''}
      <button class="btn" data-pv="download">Pobierz</button>
      ${target ? `<button class="btn" data-pv="convert">Otwórz jako ${esc(Google.types[target].short)}</button>` : ''}
    </div>${body}`;
  if (edit) $('#pvEdit')?.focus();
}

async function readShortcut(file) {
  const m = (await file.text()).match(/data-gurl="([^"]+)"/);
  return m && /^https:\/\/(docs|drive)\.google\.com\//.test(m[1]) ? m[1].replace(/&amp;/g, '&') : null;
}

async function savePreviewEdit() {
  const e = byName(state.focus), ta = $('#pvEdit');
  if (!e || !ta) return;
  await busy('Zapisywanie', async () => {
    await writeFile(cwd(), e.name, ta.value);
    toast('Zapisano');
    await loadDir([e.name]);
  });
}

async function openEntry(e) {
  if (!e) return;
  if (e.isDir) {
    state.stack.push({ name: e.name, handle: e.handle });
    state.filter = ''; $('#search').value = '';
    state.focus = null;
    return loadDir();
  }
  if (KIND[e.kind].g) {
    const url = await readShortcut(await e.handle.getFile());
    if (url) return void window.open(url, '_blank', 'noopener');
  }
  openPreview(e.name);
}

async function openInTab(e) {
  const url = URL.createObjectURL(await e.handle.getFile());
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ============================================================
   Google: tworzenie dokumentów i konwersja plików
   ============================================================ */
const Google = {
  types: {
    document: { label: 'Dokument Google', short: 'Dokument Google', mime: 'application/vnd.google-apps.document', quick: 'https://docs.new', suffix: '.gdoc.html', def: 'Dokument bez tytułu' },
    spreadsheet: { label: 'Arkusz Google', short: 'Arkusz Google', mime: 'application/vnd.google-apps.spreadsheet', quick: 'https://sheets.new', suffix: '.gsheet.html', def: 'Arkusz bez tytułu' },
    presentation: { label: 'Prezentacja Google', short: 'Prezentację Google', mime: 'application/vnd.google-apps.presentation', quick: 'https://slides.new', suffix: '.gslides.html', def: 'Prezentacja bez tytułu' },
    form: { label: 'Formularz Google', short: 'Formularz Google', mime: 'application/vnd.google-apps.form', quick: 'https://forms.new', suffix: '.gform.html', def: 'Formularz bez tytułu' },
  },
  convertMap: { docx: 'document', doc: 'document', odt: 'document', rtf: 'document', txt: 'document', md: 'document', html: 'document', htm: 'document',
    xlsx: 'spreadsheet', xls: 'spreadsheet', ods: 'spreadsheet', csv: 'spreadsheet', tsv: 'spreadsheet',
    pptx: 'presentation', ppt: 'presentation', odp: 'presentation' },
  srcMime: { txt: 'text/plain', md: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', html: 'text/html', htm: 'text/html', rtf: 'application/rtf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', odt: 'application/vnd.oasis.opendocument.text',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', ods: 'application/vnd.oasis.opendocument.spreadsheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint', odp: 'application/vnd.oasis.opendocument.presentation' },
  token: null,
  exp: 0,
  get clientId() { return localStorage.getItem('gClientId') || ''; },
  get folderId() { return localStorage.getItem('gFolderId') || ''; },
  get connected() { return !!this.clientId; },
  hasToken() { return this.token && Date.now() < this.exp - 60000; },
  recent() { try { return JSON.parse(localStorage.getItem('gRecent') || '[]'); } catch { return []; } },
  addRecent(item) { localStorage.setItem('gRecent', JSON.stringify([item, ...this.recent().filter((r) => r.id !== item.id)].slice(0, 8))); renderGoogleSide(); },
  targetFor(e) { return e && !e.isDir ? this.convertMap[extOf(e.name)] || null : null; },

  loadGis() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return (this._gis ??= new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = res;
      s.onerror = () => { this._gis = null; rej(new Error('Nie udało się połączyć z logowaniem Google (brak internetu?)')); };
      document.head.append(s);
    }));
  },
  async getToken() {
    if (this.hasToken()) return this.token;
    await this.loadGis();
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (r) => {
          if (r.error) return rej(new Error('Google: ' + (r.error_description || r.error)));
          this.token = r.access_token;
          this.exp = Date.now() + r.expires_in * 1000;
          res(this.token);
        },
        error_callback: (err) => rej(new Error(err.type === 'popup_closed' ? 'Logowanie zostało przerwane' : 'Logowanie Google nie powiodło się (' + (err.type || err.message) + ')')),
      });
      tc.requestAccessToken();
    });
  },
  async api(url, opts = {}) {
    const token = await this.getToken();
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    if (r.status === 401) { this.token = null; throw new Error('Sesja Google wygasła – spróbuj ponownie'); }
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).error.message; } catch { /* */ }
      throw new Error('Dysk Google: ' + msg);
    }
    return r.json();
  },
  // Otwórz kartę: jeśli przeglądarka zablokuje okno, pokaż przycisk
  show(url, name, win) {
    if (win && !win.closed) { win.location.href = url; return; }
    const w = window.open(url, '_blank');
    if (!w) toast(`Utworzono „${name}”`, { label: 'Otwórz', run: () => window.open(url, '_blank') });
  },

  async create(type) {
    const t = this.types[type];
    if (!this.connected) {
      // Tryb szybki: bez konfiguracji, nowy plik w Dokumentach Google na Twoim koncie
      window.open(t.quick, '_blank');
      if (!localStorage.getItem('gHintShown')) {
        localStorage.setItem('gHintShown', '1');
        toast('Otwarto nową kartę. Połącz z Google, by nadawać nazwy i zapisywać skróty w folderach.', { label: 'Połącz', run: () => openSettings() });
      }
      return;
    }
    const dir = cwd();
    const r = await ask({
      title: 'Nowy: ' + t.label, label: 'Nazwa', value: t.def, ok: 'Utwórz',
      checkbox: dir ? { label: `Zapisz skrót w bieżącym folderze („${state.stack.at(-1).name}”)`, checked: localStorage.getItem('gShortcut') !== '0' } : null,
    });
    if (!r) return;
    const name = r.value || t.def;
    if (dir) localStorage.setItem('gShortcut', r.checked ? '1' : '0');
    const win = this.hasToken() ? window.open('about:blank', '_blank') : null;
    await busy('Tworzenie w Google', async () => {
      try {
        const meta = { name, mimeType: t.mime, ...(this.folderId ? { parents: [this.folderId] } : {}) };
        const f = await this.api('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta),
        });
        this.addRecent({ id: f.id, name: f.name, url: f.webViewLink, type });
        if (dir && r.checked) await this.saveShortcut(dir, f.name, f.webViewLink, t.suffix);
        this.show(f.webViewLink, f.name, win);
      } catch (e) { win?.close(); throw e; }
    });
  },

  async convert(e) {
    const type = this.targetFor(e); if (!type) return;
    const t = this.types[type];
    if (!this.connected) {
      const ok = await ask({ title: 'Połącz z Google', input: false, ok: 'Konfiguruj',
        text: 'Aby przesłać plik na Dysk i otworzyć go jako ' + t.short + ', najpierw połącz aplikację z kontem Google.' });
      if (ok) openSettings();
      return;
    }
    const base = e.name.replace(/\.[^.]+$/, '');
    const dir = cwd();
    const r = await ask({ title: 'Otwórz jako ' + t.short, text: `Plik „${e.name}” zostanie przesłany na Dysk Google i przekonwertowany. Oryginał zostanie nietknięty.`,
      label: 'Nazwa na Dysku', value: base, ok: 'Prześlij i otwórz', checkbox: { label: 'Zapisz skrót obok oryginału', checked: localStorage.getItem('gShortcut') !== '0' } });
    if (!r) return;
    const win = this.hasToken() ? window.open('about:blank', '_blank') : null;
    await busy('Przesyłanie na Dysk Google', async () => {
      try {
        const file = await e.handle.getFile();
        const blob = file.type ? file : new Blob([file], { type: this.srcMime[extOf(e.name)] || 'application/octet-stream' });
        const meta = { name: r.value || base, mimeType: t.mime, ...(this.folderId ? { parents: [this.folderId] } : {}) };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
        form.append('file', blob);
        const f = await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true', { method: 'POST', body: form });
        this.addRecent({ id: f.id, name: f.name, url: f.webViewLink, type });
        if (r.checked) await this.saveShortcut(dir, f.name, f.webViewLink, t.suffix);
        this.show(f.webViewLink, f.name, win);
      } catch (err) { win?.close(); throw err; }
    });
  },

  async saveShortcut(dir, name, url, suffix) {
    const safe = name.replace(/[\\/:*?"<>|]/g, '_');
    const fname = uniqueName(await namesIn(dir), safe + suffix);
    const html = `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>${esc(name)}</title>` +
      `<meta http-equiv="refresh" content="0; url=${esc(url)}"></head><body>` +
      `<p>Przekierowanie do <a href="${esc(url)}" data-gurl="${esc(url)}">${esc(name)}</a>…</p></body></html>`;
    await writeFile(dir, fname, html);
    if (dir === cwd()) await loadDir([fname]);
  },

  disconnect() {
    if (this.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(this.token, () => {});
    this.token = null; this.exp = 0;
  },
};

function renderGoogleSide() {
  const st = $('#gState');
  st.textContent = Google.connected ? 'połączone' : 'szybki';
  st.classList.toggle('on', Google.connected);
  const rec = Google.recent();
  $('#gRecentTitle').hidden = !rec.length;
  const kmap = { document: 'gdoc', spreadsheet: 'gsheet', presentation: 'gslide', form: 'gform' };
  $('#gRecent').innerHTML = rec.map((r) => `<li><a class="nav-item" href="${esc(r.url)}" target="_blank" rel="noopener">${icon(kmap[r.type] || 'gdoc', 18)}<span class="label" title="${esc(r.name)}">${esc(r.name)}</span></a></li>`).join('');
}

async function openSettings() {
  const origin = location.origin;
  const html = `
    <p>Bez połączenia przyciski Google otwierają nowy plik w osobnej karcie (<b>tryb szybki</b>).
    Po połączeniu możesz nadawać nazwy, zapisywać skróty w folderach i otwierać pliki Word/Excel/PowerPoint jako Dokumenty Google.</p>
    <ol>
      <li>Wejdź na <code>console.cloud.google.com</code>, utwórz projekt i włącz <b>Google Drive API</b>.</li>
      <li>Skonfiguruj „Ekran zgody OAuth” (typ: zewnętrzny, dodaj siebie jako testera).</li>
      <li>Utwórz <b>identyfikator klienta OAuth</b> typu „Aplikacja internetowa”, z autoryzowanym źródłem JavaScript: <code>${esc(origin)}</code></li>
      <li>Wklej poniżej identyfikator klienta.</li>
    </ol>
    <label for="gCid">Identyfikator klienta OAuth</label>
    <input type="text" id="gCid" placeholder="123…apps.googleusercontent.com" value="${esc(Google.clientId)}" spellcheck="false">
    <label for="gFid">ID folderu na Dysku (opcjonalnie – domyślnie „Mój dysk”)</label>
    <input type="text" id="gFid" placeholder="np. 1AbCdEf…" value="${esc(Google.folderId)}" spellcheck="false">
    <p style="margin-top:10px;font-size:12px">Aplikacja prosi tylko o zakres <code>drive.file</code> – widzi wyłącznie pliki, które sama utworzyła.</p>`;
  const r = await ask({ title: 'Połączenie z Google', html, input: false, ok: 'Zapisz' });
  if (!r) return;
  const cid = $('#gCid').value.trim(), fid = $('#gFid').value.trim();
  if (cid && !/\.apps\.googleusercontent\.com$/.test(cid)) return toast('To nie wygląda na identyfikator klienta OAuth');
  if (cid !== Google.clientId) Google.disconnect();
  cid ? localStorage.setItem('gClientId', cid) : localStorage.removeItem('gClientId');
  fid ? localStorage.setItem('gFolderId', fid) : localStorage.removeItem('gFolderId');
  renderGoogleSide();
  toast(cid ? 'Zapisano. Przy pierwszym tworzeniu pojawi się logowanie Google.' : 'Wyłączono połączenie – działa tryb szybki');
}

/* ============================================================
   Menu (przycisk „Nowy” i menu kontekstowe)
   ============================================================ */
function showMenu(x, y, items) {
  const m = $('#menu');
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button role="menuitem" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${it.icon || ''}<span>${esc(it.label)}</span>${it.kbd ? `<span class="kbd">${it.kbd}</span>` : ''}</button>`).join('');
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  m.onclick = (ev) => {
    const b = ev.target.closest('button[data-i]');
    if (!b) return;
    hideMenu();
    items[+b.dataset.i].run();
  };
  m.querySelector('button:not(:disabled)')?.focus();
}
const hideMenu = () => { $('#menu').hidden = true; };

function newMenuItems() {
  const has = !!cwd();
  const gi = (k) => icon(k, 20);
  return [
    { label: 'Folder', icon: icon('folder', 20), run: actions.newFolder, disabled: !has, kbd: 'Ctrl+Shift+N' },
    { label: 'Plik tekstowy', icon: icon('text', 20), run: actions.newText, disabled: !has },
    '-',
    { label: 'Dokument Google', icon: gi('gdoc'), run: () => Google.create('document') },
    { label: 'Arkusz Google', icon: gi('gsheet'), run: () => Google.create('spreadsheet') },
    { label: 'Prezentacja Google', icon: gi('gslide'), run: () => Google.create('presentation') },
    { label: 'Formularz Google', icon: gi('gform'), run: () => Google.create('form') },
    '-',
    { label: 'Prześlij pliki…', icon: icon('file', 20), run: actions.upload, disabled: !has },
  ];
}

function contextItems() {
  const sel = selected();
  if (!sel.length) return [...newMenuItems(), '-', { label: 'Wklej', run: actions.paste, disabled: !state.clip, kbd: 'Ctrl+V' }, { label: 'Zaznacz wszystko', run: actions.selectAll, kbd: 'Ctrl+A' }];
  const one = sel.length === 1 ? sel[0] : null;
  const target = one && Google.targetFor(one);
  return [
    { label: 'Otwórz', run: () => openEntry(one), disabled: !one, kbd: 'Enter' },
    ...(one && !one.isDir && !KIND[one.kind].g ? [{ label: 'Otwórz w nowej karcie', run: () => openInTab(one) }] : []),
    ...(target ? [{ label: 'Otwórz jako ' + Google.types[target].short, icon: icon(target === 'document' ? 'gdoc' : target === 'spreadsheet' ? 'gsheet' : 'gslide', 20), run: () => Google.convert(one) }] : []),
    '-',
    { label: 'Kopiuj', run: actions.copy, kbd: 'Ctrl+C' },
    { label: 'Wytnij', run: actions.cut, kbd: 'Ctrl+X' },
    { label: 'Wklej', run: actions.paste, disabled: !state.clip, kbd: 'Ctrl+V' },
    { label: 'Zmień nazwę', run: actions.rename, disabled: !one, kbd: 'F2' },
    { label: 'Pobierz', run: actions.download, disabled: !sel.some((e) => !e.isDir) },
    '-',
    { label: 'Usuń', run: actions.delete, kbd: 'Delete' },
  ];
}

/* ============================================================
   Zdarzenia
   ============================================================ */
function selectClick(name, ev) {
  const list = visible().map((e) => e.name);
  if (ev.shiftKey && state.anchor && list.includes(state.anchor)) {
    const [a, b] = [list.indexOf(state.anchor), list.indexOf(name)].sort((x, y) => x - y);
    if (!(ev.ctrlKey || ev.metaKey)) state.sel.clear();
    list.slice(a, b + 1).forEach((n) => state.sel.add(n));
  } else if (ev.ctrlKey || ev.metaKey) {
    state.sel.has(name) ? state.sel.delete(name) : state.sel.add(name);
    state.anchor = name;
  } else {
    state.sel = new Set([name]);
    state.anchor = name;
  }
  state.focus = state.sel.has(name) ? name : [...state.sel][0] || null;
  refreshSel();
  renderPreview();
}

function bind() {
  const files = $('#files');

  files.addEventListener('click', (ev) => {
    const w = ev.target.closest('[data-welcome]');
    if (w) return w.dataset.welcome === 'add' ? addRoot() : openRoot(localStorage.getItem('lastRoot') || state.roots[0]?.id);
    const s = ev.target.closest('[data-sort]');
    if (s) {
      const k = s.dataset.sort;
      state.sortDir = state.sortKey === k ? -state.sortDir : 1;
      state.sortKey = k;
      localStorage.setItem('sortKey', k); localStorage.setItem('sortDir', state.sortDir);
      return render();
    }
    const item = ev.target.closest('[data-name]');
    if (item) return selectClick(item.dataset.name, ev);
    if (state.sel.size) { state.sel.clear(); state.focus = null; refreshSel(); renderPreview(); }
  });
  files.addEventListener('dblclick', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (item) openEntry(byName(item.dataset.name));
  });
  files.addEventListener('contextmenu', (ev) => {
    if (!cwd()) return;
    ev.preventDefault();
    const item = ev.target.closest('[data-name]');
    if (item && !state.sel.has(item.dataset.name)) selectClick(item.dataset.name, {});
    if (!item && state.sel.size) { state.sel.clear(); refreshSel(); }
    showMenu(ev.clientX, ev.clientY, contextItems());
  });

  // Długie przytrzymanie na ekranie dotykowym = menu kontekstowe (tryb tabletu)
  let pressTimer;
  files.addEventListener('touchstart', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (!item) return;
    const t = ev.touches[0];
    pressTimer = setTimeout(() => {
      if (!state.sel.has(item.dataset.name)) selectClick(item.dataset.name, {});
      showMenu(t.clientX, t.clientY, contextItems());
    }, 550);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach((n) => files.addEventListener(n, () => clearTimeout(pressTimer), { passive: true }));

  // Przeciąganie: wewnątrz – przenoszenie do folderu; z zewnątrz – kopiowanie
  let dragNames = null;
  files.addEventListener('dragstart', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (!item) return;
    if (!state.sel.has(item.dataset.name)) selectClick(item.dataset.name, {});
    dragNames = [...state.sel];
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', dragNames.join('\n'));
  });
  files.addEventListener('dragend', () => { dragNames = null; });
  files.addEventListener('dragover', (ev) => {
    if (!cwd()) return;
    ev.preventDefault();
    const target = ev.target.closest('[data-name]');
    const toFolder = target && byName(target.dataset.name)?.isDir && !dragNames?.includes(target.dataset.name);
    ev.dataTransfer.dropEffect = dragNames ? (toFolder ? 'move' : 'none') : 'copy';
    if (!dragNames) { files.classList.add('dragover'); $('#dropHint').hidden = false; }
  });
  files.addEventListener('dragleave', (ev) => {
    if (!files.contains(ev.relatedTarget)) { files.classList.remove('dragover'); $('#dropHint').hidden = true; }
  });
  files.addEventListener('drop', async (ev) => {
    ev.preventDefault();
    files.classList.remove('dragover'); $('#dropHint').hidden = true;
    const dir = cwd(); if (!dir) return;
    if (dragNames) {
      const target = byName(ev.target.closest('[data-name]')?.dataset.name);
      const names = dragNames; dragNames = null;
      if (!target?.isDir || names.includes(target.name)) return;
      return busy('Przenoszenie', async () => {
        const existing = await namesIn(target.handle);
        for (const n of names) {
          const e = byName(n);
          const nn = uniqueName(existing, n); existing.add(nn);
          await moveEntry(e.handle, dir, target.handle, nn);
        }
        await loadDir();
        toast(`Przeniesiono do „${target.name}”: ${names.length}`);
      });
    }
    // Z zewnątrz: najpierw zbierz uchwyty synchronicznie (lista znika po zdarzeniu)
    const items = [...ev.dataTransfer.items].filter((i) => i.kind === 'file');
    const handlePromises = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null));
    const plainFiles = [...ev.dataTransfer.files];
    await busy('Kopiowanie', async () => {
      const names = await namesIn(dir);
      const added = [];
      const handles = await Promise.all(handlePromises);
      if (handles.length && handles.every(Boolean)) {
        for (const h of handles) { const n = uniqueName(names, h.name); names.add(n); await copyEntry(h, dir, n); added.push(n); }
      } else {
        for (const f of plainFiles) { const n = uniqueName(names, f.name); names.add(n); await writeFile(dir, n, f); added.push(n); }
      }
      await loadDir(added);
      toast(`Dodano: ${added.length}`);
    });
  });

  $('#uploadInput').addEventListener('change', async (ev) => {
    const list = [...ev.target.files];
    ev.target.value = '';
    if (!list.length || !cwd()) return;
    await busy('Przesyłanie', async () => {
      const names = await namesIn(cwd());
      const added = [];
      for (const f of list) { const n = uniqueName(names, f.name); names.add(n); await writeFile(cwd(), n, f); added.push(n); }
      await loadDir(added);
      toast(`Dodano: ${added.length}`);
    });
  });

  $('#actions').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (b && !b.disabled) actions[b.dataset.act]();
  });

  $('#preview').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pv]');
    if (!b) return;
    const e = byName(state.focus);
    if (!e) return;
    ({
      open: () => openEntry(e),
      tab: () => openInTab(e),
      edit: () => renderPreview(true),
      save: savePreviewEdit,
      cancel: () => renderPreview(false),
      download: () => { state.sel = new Set([e.name]); actions.download(); },
      convert: () => Google.convert(e),
      gopen: () => openEntry(e),
    })[b.dataset.pv]?.();
  });

  $('#sidebar').addEventListener('click', (ev) => {
    const un = ev.target.closest('[data-unroot]');
    if (un) { ev.stopPropagation(); return removeRoot(un.dataset.unroot); }
    const r = ev.target.closest('[data-root]');
    if (r) return openRoot(r.dataset.root);
    const g = ev.target.closest('[data-gnew]');
    if (g) return Google.create(g.dataset.gnew);
  });
  $('#sidebar').addEventListener('keydown', (ev) => {
    const r = ev.target.closest('[data-root]');
    if (r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openRoot(r.dataset.root); }
  });
  $('#addRoot').onclick = addRoot;
  $('#settingsBtn').onclick = openSettings;
  $('#newBtn').onclick = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, newMenuItems()); ev.stopPropagation(); };
  $('#menuBtn').onclick = (ev) => { $('#sidebar').classList.toggle('open'); ev.stopPropagation(); };
  $('#upBtn').onclick = actions.up;
  $('#crumbs').onclick = (ev) => {
    const b = ev.target.closest('[data-crumb]');
    if (!b) return;
    const i = +b.dataset.crumb;
    if (i === state.stack.length - 1) return;
    const from = state.stack[i + 1].name;
    state.stack = state.stack.slice(0, i + 1);
    loadDir([from]);
  };
  $('#viewBtn').onclick = () => { state.view = state.view === 'list' ? 'grid' : 'list'; localStorage.setItem('view', state.view); render(); };
  $('#previewBtn').onclick = togglePreview;
  $('#search').addEventListener('input', (ev) => { state.filter = ev.target.value; render(); });

  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('#menu')) hideMenu();
    if (!ev.target.closest('#sidebar') && !ev.target.closest('#menuBtn')) $('#sidebar').classList.remove('open');
  });
  window.addEventListener('blur', hideMenu);
  window.addEventListener('resize', hideMenu);

  document.addEventListener('keydown', onKey);
}

function togglePreview() {
  state.preview = !state.preview;
  localStorage.setItem('preview', state.preview ? '1' : '0');
  render();
  if (state.preview) renderPreview();
}

function onKey(ev) {
  if ($('#dlg').open) return;
  const ctrl = ev.ctrlKey || ev.metaKey;
  const k = ev.key;
  if (!$('#menu').hidden) {
    if (k === 'Escape') { hideMenu(); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      ev.preventDefault();
      const bs = [...$('#menu').querySelectorAll('button:not(:disabled)')];
      const i = bs.indexOf(document.activeElement);
      bs[(i + (k === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus();
    }
    return;
  }
  const inField = ev.target.matches('input, textarea, [contenteditable]');
  if (ev.target.id === 'pvEdit') {
    if (ctrl && k.toLowerCase() === 's') { ev.preventDefault(); savePreviewEdit(); }
    if (k === 'Escape') renderPreview(false);
    return;
  }
  if (ctrl && k.toLowerCase() === 'f') { ev.preventDefault(); $('#search').focus(); $('#search').select(); return; }
  if (inField) {
    if (k === 'Escape' && ev.target.id === 'search') { ev.target.value = ''; state.filter = ''; render(); $('#files').focus(); }
    if (k === 'ArrowDown' && ev.target.id === 'search') { ev.preventDefault(); $('#files').focus(); moveSel(1, false); }
    return;
  }
  if (ctrl && ev.shiftKey && k.toLowerCase() === 'n') { ev.preventDefault(); return actions.newFolder(); }
  if (ctrl && k.toLowerCase() === 'p') { ev.preventDefault(); return togglePreview(); }
  if (!cwd()) return;
  if (ctrl && k.toLowerCase() === 'a') { ev.preventDefault(); return actions.selectAll(); }
  if (ctrl && k.toLowerCase() === 'c') return actions.copy();
  if (ctrl && k.toLowerCase() === 'x') return actions.cut();
  if (ctrl && k.toLowerCase() === 'v') return actions.paste();
  if (k === 'Delete' || (ev.altKey && k === 'Backspace')) { ev.preventDefault(); return actions.delete(); }
  if (k === 'F2' || (ctrl && k === 'Enter')) { ev.preventDefault(); return actions.rename(); }
  if ((ev.altKey && k === 'ArrowUp') || (k === 'Backspace' && !ev.altKey)) { ev.preventDefault(); return actions.up(); }
  if (k === 'Enter') { const [e] = selected(); if (e) { ev.preventDefault(); openEntry(e); } return; }
  if (k === ' ') { ev.preventDefault(); const [e] = selected(); if (e) openPreview(e.name); return; }
  if (k === 'Escape') { state.sel.clear(); state.focus = null; refreshSel(); renderPreview(); return; }
  if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowLeft') {
    ev.preventDefault();
    let step = k === 'ArrowDown' || k === 'ArrowRight' ? 1 : -1;
    if (state.view === 'grid' && (k === 'ArrowDown' || k === 'ArrowUp')) {
      const wrap = $('.grid-wrap');
      const cols = wrap ? getComputedStyle(wrap).gridTemplateColumns.split(' ').length : 1;
      step *= cols;
    } else if (state.view === 'list' && (k === 'ArrowLeft' || k === 'ArrowRight')) return;
    return moveSel(step, ev.shiftKey);
  }
  if (k.length === 1 && !ctrl && !ev.altKey) {
    // Skok do pliku po pierwszej literze
    const list = visible();
    const start = list.findIndex((e) => state.sel.has(e.name));
    const lower = k.toLowerCase();
    const hit = [...list.slice(start + 1), ...list.slice(0, start + 1)].find((e) => e.name.toLowerCase().startsWith(lower));
    if (hit) selectAndShow(hit.name);
  }
}

function moveSel(step, extend) {
  const list = visible();
  if (!list.length) return;
  const cur = state.focus ? list.findIndex((e) => e.name === state.focus) : -1;
  const next = list[Math.max(0, Math.min(list.length - 1, cur < 0 ? 0 : cur + step))];
  if (extend) { state.sel.add(next.name); state.focus = next.name; refreshSel(); renderPreview(); }
  else selectAndShow(next.name);
  document.querySelector(`[data-name="${CSS.escape(next.name)}"]`)?.scrollIntoView({ block: 'nearest' });
}
function selectAndShow(name) {
  state.sel = new Set([name]); state.anchor = name; state.focus = name;
  refreshSel(); renderPreview();
  document.querySelector(`[data-name="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'nearest' });
}

/* ============================================================
   Start
   ============================================================ */
async function init() {
  bind();
  await loadRoots();
  render();
  renderPreview();
  // Automatycznie otwórz ostatni folder, jeśli zgoda nadal obowiązuje
  const last = state.roots.find((r) => r.id === localStorage.getItem('lastRoot')) || (DEMO ? state.roots[0] : null);
  if (last) {
    try {
      const p = last.handle.queryPermission ? await last.handle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (p === 'granted') await openRoot(last.id);
    } catch { /* uchwyt nieaktualny */ }
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
window.__pliki = { state, actions, Google }; // do diagnostyki w konsoli
