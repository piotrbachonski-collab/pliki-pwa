// Pliki – menedżer plików PWA dla Chromebooka
// Dostęp do plików: File System Access API. Google: Drive API v3 (zakres drive.file).

import { $, esc, KIND, extOf, kindOf, isText, isOffice, isGoogle, icon, fmtSize, fmtDate, FOLDER_COLORS, THEMES, themePref, applyTheme, initTheme, googleInfo, googleUrls, GMIME } from './common.js';
import { officeContent } from './office.js';
import { makeThumb, cachedThumb, officeHtml, setGoogleResolver } from './thumbs.js';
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
   Stan: ustawienia wspólne + dwa niezależne panele
   ============================================================ */
const state = {
  roots: [],          // [{id, name, handle, temp?}]
  view: localStorage.getItem('view') || 'list',
  sortKey: localStorage.getItem('sortKey') || 'name',
  sortDir: +(localStorage.getItem('sortDir') || 1),
  clip: null,         // {mode:'copy'|'cut', src: dirHandle, items:[handle]}
  preview: localStorage.getItem('preview') !== '0',
  dual: localStorage.getItem('dual') === '1',
  active: 0,          // indeks aktywnego panelu
  drag: null,         // {pane, names} podczas przeciągania z aplikacji
  pins: [],           // przypięte do panelu bocznego: [{id, name, rootId, path:[...], handle}]
  favs: [],           // przypięte do ekranu Start
  recent: [],         // ostatnio otwierane pliki
};

const panes = [0, 1].map((i) => {
  const root = document.querySelector(`.pane[data-pane="${i}"]`);
  return {
    i, root,
    files: $('.files', root), crumbs: $('.crumbs', root), search: $('input', root), up: $('.up', root),
    rootId: null,
    stack: [],        // ścieżka: [{name, handle}]
    entries: [],      // zawartość bieżącego folderu
    sel: new Set(),   // nazwy zaznaczonych
    anchor: null,     // do zaznaczania z Shift
    filter: '',
    focus: null,      // element w podglądzie
    seq: 0,
  };
});
/* ---------- kolory folderów (zapamiętywane po ścieżce) ---------- */
let folderColors = {};
try { folderColors = JSON.parse(localStorage.getItem('folderColors') || '{}'); } catch { /* */ }
const saveColors = () => localStorage.setItem('folderColors', JSON.stringify(folderColors));
const folderKey = (p, name) => p.rootId + ':' + [...p.stack.slice(1).map((s) => s.name), ...(name == null ? [] : [name])].join('/');
const colorOf = (p, e) => (e.isDir ? folderColors[folderKey(p, e.name)] || null : null);
const rootColor = (id) => folderColors[id + ':'] || null;
function moveColorKeys(oldK, newK) {
  for (const k of Object.keys(folderColors)) {
    if (k === oldK || k.startsWith(oldK + '/')) { folderColors[newK + k.slice(oldK.length)] = folderColors[k]; delete folderColors[k]; }
  }
  saveColors();
}

const P = () => panes[state.active];
const other = () => panes[1 - state.active];
const shown = () => (state.dual ? panes : [panes[0]]);
const cwd = (p = P()) => p.stack.at(-1)?.handle || null;
const byName = (n, p = P()) => p.entries.find((e) => e.name === n);
const selected = (p = P()) => p.entries.filter((e) => p.sel.has(e.name));

async function busy(label, fn) {
  $('#status').textContent = label + '…';
  try { return await fn(); }
  catch (e) { console.error(e); toast(e.message || String(e)); }
  finally { updateUi(); }
}

// Przeładuj każdy widoczny panel, który pokazuje dany folder
async function reloadDir(dir, select) {
  for (const p of shown()) {
    const c = cwd(p);
    if (c && (c === dir || (await c.isSameEntry(dir)))) await loadDir(p, p === P() ? select : undefined);
  }
}

// Kopiowanie / przenoszenie listy elementów między folderami
async function transfer(handles, srcDir, destDir, mode) {
  const names = await namesIn(destDir);
  const same = await srcDir.isSameEntry(destDir);
  const out = [], failed = [];
  for (const h of handles) {
    if (mode === 'move' && same) continue;
    const n = uniqueName(names, h.name);
    try {
      if (mode === 'move') await moveEntry(h, srcDir, destDir, n);
      else await copyEntry(h, destDir, n);
      names.add(n);
      out.push(n);
    } catch (e) { failed.push(`„${h.name}”: ${e.message}`); }
  }
  if (failed.length) toast(`Nie udało się ${mode === 'move' ? 'przenieść' : 'skopiować'} ${failed.length === 1 ? failed[0] : failed.length + ' elementów. ' + failed[0]}`, null, 9000);
  return out;
}

async function transferToOther(mode) {
  const p = P(), q = other();
  const items = selected(p), src = cwd(p), dest = cwd(q);
  if (!state.dual || !items.length || !src || !dest) return;
  await busy(mode === 'move' ? 'Przenoszenie' : 'Kopiowanie', async () => {
    const added = await transfer(items.map((e) => e.handle), src, dest, mode);
    await loadDir(q, added);
    await loadDir(p, mode === 'move' ? [] : undefined);
    if (added.length) toast(`${mode === 'move' ? 'Przeniesiono' : 'Skopiowano'} do „${q.stack.at(-1).name}”: ${added.length}`);
    else toast('Ten sam folder w obu panelach – nic nie przeniesiono');
  });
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
      await reloadDir(dir, [r.value]);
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
      await reloadDir(dir, [r.value]);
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
      const added = await transfer(clip.items, clip.src, dir, clip.mode === 'cut' ? 'move' : 'copy');
      const src = clip.src;
      if (clip.mode === 'cut') state.clip = null;
      await reloadDir(dir, added);
      if (clip.mode === 'cut') await reloadDir(src);
      if (added.length) toast(`${clip.mode === 'cut' ? 'Przeniesiono' : 'Skopiowano'}: ${added.length}`);
    });
  },
  copyTo() { return transferToOther('copy'); },
  moveTo() { return transferToOther('move'); },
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
      if (e.isDir) moveColorKeys(folderKey(P(), e.name), folderKey(P(), r.value));
      await reloadDir(dir, [r.value]);
    });
  },
  async delete() {
    const items = selected(); if (!items.length) return;
    const what = items.length === 1 ? `„${items[0].name}”` : `${items.length} elementy`;
    const r = await ask({ title: 'Usunąć na stałe?', text: `${what} zostanie trwale usunięte z dysku. Tej operacji nie można cofnąć.`, input: false, ok: 'Usuń', danger: true });
    if (!r) return;
    const dir = cwd();
    await busy('Usuwanie', async () => {
      for (const e of items) await dir.removeEntry(e.name, { recursive: true });
      await reloadDir(dir, []);
      if (state.dual) await loadDir(other()); // drugi panel mógł być wewnątrz usuniętego folderu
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
  async color() {
    const p = P();
    const dirs = selected(p).filter((e) => e.isDir);
    if (!dirs.length) return;
    const c = await pickColor(dirs.length === 1 ? `Kolor folderu „${dirs[0].name}”` : `Kolor folderów (${dirs.length})`, colorOf(p, dirs[0]));
    if (c === undefined) return;
    for (const d of dirs) { const k = folderKey(p, d.name); if (c) folderColors[k] = c; else delete folderColors[k]; }
    saveColors();
    shown().forEach(renderPane);
  },
  quickLook() { togglePreviewWindow(); },
  selectAll() { const p = P(); visible(p).forEach((e) => p.sel.add(e.name)); refreshSel(p); },
  up(p = P()) {
    if (p.stack.length > 1) { const from = p.stack.pop().name; loadDir(p, [from]); }
    else if (p.stack.length === 1) goHome(p);
  },
};

function setClip(mode) {
  const items = selected(); if (!items.length) return;
  state.clip = { mode, src: cwd(), items: items.map((e) => e.handle) };
  toast(`${mode === 'cut' ? 'Wycięto' : 'Skopiowano'} do schowka: ${items.length}`);
  shown().forEach(renderPane);
  updateUi();
}

/* ============================================================
   Panele: aktywny panel i tryb dwupanelowy
   ============================================================ */
function setActive(i) {
  if (state.active === i || (i === 1 && !state.dual)) return;
  state.active = i;
  panes.forEach((p) => p.root.classList.toggle('active', p.i === i));
  renderRoots();
  revealInTree();
  updateUi();
  renderPreview();
}

async function toggleDual() {
  state.dual = !state.dual;
  localStorage.setItem('dual', state.dual ? '1' : '0');
  if (state.dual) {
    // Przy włączaniu ukryj podgląd (więcej miejsca), a drugi panel otwórz w tym samym folderze
    state.previewBeforeDual = state.preview;
    state.preview = false;
    const a = panes[0], b = panes[1];
    if (!cwd(b) && cwd(a)) { b.rootId = a.rootId; b.stack = [...a.stack]; }
    renderAll();
    if (cwd(b)) await loadDir(b);
    setActive(1);
    b.files.focus();
  } else {
    if (state.previewBeforeDual !== undefined) state.preview = state.previewBeforeDual;
    if (state.active === 1) setActive(0);
    state.active = 0;
    renderAll();
    renderPreview();
  }
}

/* ============================================================
   Miejsca (foldery główne)
   ============================================================ */
async function loadRoots() {
  state.roots = (await idb.get('roots')) || [];
  state.pins = (await idb.get('pins')) || [];
  const favs = await idb.get('favs');
  // Dawniej jedna lista dla panelu i Startu – przy pierwszym uruchomieniu skopiuj ją na Start
  state.favs = favs || state.pins.map((x) => ({ ...x, id: x.id + 'f' }));
  if (!favs) await savePins('favs');
  state.recent = (await idb.get('recent')) || [];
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
/* ============================================================
   Przypięte foldery, ostatnie pliki, ekran Start
   ============================================================ */
// Dwie osobne listy: „pins” – panel boczny, „favs” – ekran Start
const LISTS = { pins: 'panelu bocznego', favs: 'Startu' };
const FROM = { pins: 'z panelu bocznego', favs: 'ze Startu' };
const savePins = (list) => idb.set(list, state[list].map(({ id, name, rootId, path, handle, file, kind, dir, dirName }) => ({ id, name, rootId, path, handle, file, kind, dir, dirName })));
const saveRecent = () => idb.set('recent', state.recent);
const pinColor = (pin) => (pin.file ? null : folderColors[pin.rootId + ':' + pin.path.join('/')] || null);
const pinIcon = (pin, size) => (pin.file ? icon(pin.kind || 'file', size) : icon('folder', size, '', pinColor(pin)));
const rootName = (id) => state.roots.find((r) => r.id === id)?.name || '';
const pathLabel = (rootId, path) => [rootName(rootId), ...path].filter(Boolean).join(' › ');
const isPinned = (list, rootId, path) => state[list].some((x) => x.rootId === rootId && x.path.join('/') === path.join('/'));
const refreshPinViews = () => { renderPins(); shown().forEach((q) => { if (!cwd(q)) renderPane(q); }); };

// Przypnij folder lub plik z bieżącego panelu (name = element) albo z drzewa / innej listy (loc = {rootId, path, handle, name, …})
async function pinFolder(list, p, name, loc = null) {
  const path = loc ? loc.path : [...p.stack.slice(1).map((s) => s.name), ...(name ? [name] : [])];
  const rootId = loc ? loc.rootId : p.rootId;
  const e = !loc && name ? byName(name, p) : null;
  const handle = loc ? loc.handle : name ? e?.handle : cwd(p);
  const label = loc ? loc.name : name || p.stack.at(-1).name;
  if (!handle) return;
  if (isPinned(list, rootId, path)) return toast(`„${label}” jest już przypięty do ${LISTS[list]}`);
  const extra = loc?.file ? { file: true, kind: loc.kind, dir: loc.dir, dirName: loc.dirName }
    : e && !e.isDir ? { file: true, kind: e.kind, dir: cwd(p), dirName: p.stack.at(-1)?.name } : {};
  state[list].push({ id: String(Date.now()), name: label, rootId, path, handle, ...extra });
  await savePins(list);
  refreshPinViews();
  toast(`Przypięto „${label}” do ${LISTS[list]}`);
}
async function unpinPath(list, rootId, path) {
  state[list] = state[list].filter((x) => !(x.rootId === rootId && x.path.join('/') === path.join('/')));
  await savePins(list);
  refreshPinViews();
}
async function unpin(list, id) {
  state[list] = state[list].filter((x) => x.id !== id);
  await savePins(list);
  refreshPinViews();
}
async function renamePin(list, id) {
  const pin = state[list].find((x) => x.id === id); if (!pin) return;
  const v = await ask({ title: pin.file ? 'Zmień nazwę przypiętego pliku' : 'Zmień nazwę przypiętego folderu', text: `Nazwa widoczna tylko w aplikacji – ${pin.file ? 'plik' : 'folder'} na dysku pozostanie bez zmian.`, label: 'Nazwa', value: pin.name, ok: 'Zmień' });
  if (!v?.value) return;
  pin.name = v.value;
  await savePins(list);
  refreshPinViews();
}
async function colorPin(list, id) {
  const pin = state[list].find((x) => x.id === id); if (!pin) return;
  const k = pin.rootId + ':' + pin.path.join('/');
  const c = await pickColor(`Kolor folderu „${pin.name}”`, folderColors[k]);
  if (c === undefined) return;
  if (c) folderColors[k] = c; else delete folderColors[k];
  saveColors();
  renderPins();
  shown().forEach(renderPane);
}
const PIN_ICON = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M16 9V4h1V2H7v2h1v5l-2 2v2h5.2v7h1.6v-7H18v-2z"/></svg>';
// Pozycje menu „przypnij/odepnij” dla folderu
function pinItems(rootId, path, pinArgs) {
  return Object.keys(LISTS).map((list) => isPinned(list, rootId, path)
    ? { label: `Odepnij ${FROM[list]}`, icon: PIN_ICON, run: () => unpinPath(list, rootId, path) }
    : { label: `Przypnij do ${LISTS[list]}`, icon: PIN_ICON, run: () => pinFolder(list, ...pinArgs) });
}
function pinMenu(list, id, x, y) {
  const pin = state[list].find((q) => q.id === id); if (!pin) return;
  const otherList = list === 'pins' ? 'favs' : 'pins';
  showMenu(x, y, [
    { label: 'Otwórz', run: () => openPin(list, id) },
    ...(pin.file ? [{ label: 'Pokaż w folderze', run: () => openPin(list, id, P(), true) }] : []),
    ...(state.dual ? [{ label: 'Otwórz w drugim panelu', run: () => openPin(list, id, other()) }] : []),
    '-',
    { label: 'Zmień nazwę…', run: () => renamePin(list, id) },
    ...(pin.file ? [] : [{ label: 'Kolor…', icon: icon('folder', 20, '', pinColor(pin)), run: () => colorPin(list, id) }]),
    '-',
    isPinned(otherList, pin.rootId, pin.path)
      ? { label: `Odepnij ${FROM[otherList]}`, icon: PIN_ICON, run: () => unpinPath(otherList, pin.rootId, pin.path) }
      : { label: `Przypnij też do ${LISTS[otherList]}`, icon: PIN_ICON, run: () => pinFolder(otherList, null, null, pin) },
    { label: `Odepnij ${FROM[list]}`, run: () => unpin(list, id) },
  ]);
}
async function openPin(list, id, p = P(), reveal = false) {
  const pin = state[list].find((x) => x.id === id); if (!pin) return;
  setActive(p.i);
  if (!pin.file) return navigateTo(p, pin.rootId, pin.path, pin.handle, pin.name);
  const fname = pin.path.at(-1);
  if (!reveal && isGoogle(pin.kind)) return openGoogle({ name: fname, kind: pin.kind, handle: pin.handle });
  await navigateTo(p, pin.rootId, pin.path.slice(0, -1), pin.dir, pin.dirName, fname);
  const e = byName(fname, p);
  if (!e) return toast(`Nie znaleziono pliku „${fname}” – mógł zostać przeniesiony lub usunięty`);
  if (!reveal) openEntry(e, p);
}

// Przejdź do folderu: odbuduj ścieżkę od miejsca głównego (żeby działał przycisk „W górę”)
async function navigateTo(p, rootId, path, fallback, fallbackName, selectName) {
  let stack = null;
  const r = state.roots.find((x) => x.id === rootId);
  if (r) {
    try {
      if (await verify(r.handle)) {
        stack = [{ name: r.name, handle: r.handle }];
        for (const n of path) stack.push({ name: n, handle: await stack.at(-1).handle.getDirectoryHandle(n) });
      }
    } catch { stack = null; }
  }
  if (!stack && fallback) {
    try { if (await verify(fallback)) stack = [{ name: fallbackName || fallback.name, handle: fallback }]; } catch { /* */ }
  }
  if (!stack) return toast('Nie można otworzyć – folder został przeniesiony, usunięty albo brak dostępu');
  p.rootId = stack.length > 1 || r ? rootId : null;
  p.stack = stack;
  p.filter = ''; p.search.value = ''; p.focus = selectName || null;
  $('#sidebar').classList.remove('open');
  renderRoots(); renderPins();
  await loadDir(p, selectName ? [selectName] : []);
}

function goHome(p = P()) {
  p.stack = []; p.rootId = null; p.entries = []; p.sel.clear(); p.focus = null; p.filter = ''; p.search.value = '';
  setActive(p.i);
  renderRoots(); renderPins(); renderPane(p); updateUi(); renderPreview();
}

async function recordRecent(p, e) {
  if (!e || e.isDir) return;
  const path = p.stack.slice(1).map((s) => s.name);
  const key = p.rootId + ':' + [...path, e.name].join('/');
  state.recent = [{ key, name: e.name, kind: e.kind, rootId: p.rootId, path, handle: e.handle, dir: cwd(p), dirName: p.stack.at(-1)?.name, mtime: e.mtime, time: Date.now() },
    ...state.recent.filter((x) => x.key !== key)].slice(0, 16);
  await saveRecent();
}
async function openRecent(i) {
  const r = state.recent[i]; if (!r) return;
  if (isGoogle(r.kind)) return openGoogle({ name: r.name, kind: r.kind, handle: r.handle, mtime: r.mtime });
  await navigateTo(P(), r.rootId, r.path, r.dir, r.dirName, r.name);
  if (byName(r.name)) openPreview(r.name);
}

function homeHtml(p) {
  if (!('showDirectoryPicker' in window)) return welcomeHtml(p);
  const pins = state.favs.map((x) => `<div class="home-tile" role="button" tabindex="0" data-pin="${x.id}" title="${esc(pathLabel(x.rootId, x.path))}">
      ${pinIcon(x, 40)}<div><b>${esc(x.name)}</b><small>${esc(pathLabel(x.rootId, x.path.slice(0, -1)) || (x.file ? 'Przypięty plik' : 'Przypięty folder'))}</small></div></div>`).join('');
  const roots = state.roots.map((r) => `<div class="home-tile" role="button" tabindex="0" data-home-root="${r.id}">
      ${icon('folder', 40, '', rootColor(r.id))}<div><b>${esc(r.name)}</b><small>Miejsce</small></div></div>`).join('') +
    `<div class="home-tile add" role="button" tabindex="0" data-welcome="add"><svg viewBox="0 0 24 24" width="40" height="40"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg><div><b>Dodaj folder</b><small>z Chromebooka</small></div></div>`;
  const recent = state.recent.map((r, i) => `<div class="row home-row" role="button" tabindex="0" data-recent="${i}">
      <div class="name">${icon(r.kind)}<span>${esc(r.name)}</span></div>
      <div class="meta loc">${esc(pathLabel(r.rootId, r.path) || r.dirName || '')}</div>
      <div class="meta">${fmtDate(r.time)}</div></div>`).join('');
  return `<div class="home">
    <section><h2>Przypięte</h2>
      ${pins ? `<div class="home-grid">${pins}</div>` : '<p class="hint">Kliknij folder lub plik prawym przyciskiem i wybierz „Przypnij do Startu”.</p>'}</section>
    <section><h2>Miejsca</h2><div class="home-grid">${roots}</div></section>
    <section><h2>Ostatnie pliki</h2>
      ${recent ? `<div class="home-list">${recent}</div>` : '<p class="hint">Tu pojawią się pliki, które otworzysz lub obejrzysz w podglądzie.</p>'}</section>
  </div>`;
}

function renderPins() {
  const p = P();
  const curKey = p.rootId + ':' + p.stack.slice(1).map((s) => s.name).join('/');
  $('#homeNav').classList.toggle('active', !cwd(p));
  $('#pinsTitle').hidden = !state.pins.length;
  $('#pins').innerHTML = state.pins.map((x) => `<li><div class="nav-item ${cwd(p) && x.rootId + ':' + x.path.join('/') === curKey ? 'active' : ''}" role="button" tabindex="0" data-pinned="${x.id}" title="${esc(pathLabel(x.rootId, x.path))}">
      ${pinIcon(x, 20)}<span class="label">${esc(x.name)}</span>
      <button class="x" data-unpin="${x.id}" title="Odepnij" aria-label="Odepnij">✕</button></div></li>`).join('');
}

/* ---------- sortowanie ---------- */
const SORTS = [['name', 'Nazwa'], ['type', 'Typ'], ['mtime', 'Data modyfikacji'], ['size', 'Rozmiar']];
const sortLabel = () => `${SORTS.find(([k]) => k === state.sortKey)?.[1] || 'Nazwa'} ${state.sortDir > 0 ? '↑' : '↓'}`;
function setSort(key, dir) {
  state.sortKey = key; state.sortDir = dir;
  localStorage.setItem('sortKey', key); localStorage.setItem('sortDir', dir);
  shown().forEach(renderPane);
  updateUi();
}
function sortMenu(x, y) {
  const check = (on) => `<svg viewBox="0 0 24 24" width="20" height="20" style="visibility:${on ? 'visible' : 'hidden'}"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>`;
  showMenu(x, y, [
    ...SORTS.map(([k, l]) => ({ label: l, icon: check(state.sortKey === k), run: () => setSort(k, k === state.sortKey ? state.sortDir : (k === 'mtime' || k === 'size' ? -1 : 1)) })),
    '-',
    { label: 'Rosnąco', icon: check(state.sortDir > 0), run: () => setSort(state.sortKey, 1) },
    { label: 'Malejąco', icon: check(state.sortDir < 0), run: () => setSort(state.sortKey, -1) },
  ]);
}

async function renameRoot(id) {
  const r = state.roots.find((x) => x.id === id); if (!r) return;
  const v = await ask({ title: 'Zmień nazwę miejsca', text: 'Nazwa widoczna tylko w tej aplikacji – folder na dysku pozostanie bez zmian.', label: 'Nazwa', value: r.name, ok: 'Zmień' });
  if (!v || !v.value || v.value === r.name) return;
  r.name = v.value;
  await saveRoots();
  for (const p of panes) if (p.rootId === id && p.stack[0]) p.stack[0].name = r.name;
  renderAll();
}
async function colorRoot(id) {
  const r = state.roots.find((x) => x.id === id); if (!r) return;
  const c = await pickColor(`Kolor miejsca „${r.name}”`, rootColor(id));
  if (c === undefined) return;
  if (c) folderColors[id + ':'] = c; else delete folderColors[id + ':'];
  saveColors();
  renderRoots();
}
function rootMenu(id, x, y) {
  const r = state.roots.find((q) => q.id === id); if (!r) return;
  showMenu(x, y, [
    { label: 'Otwórz', run: () => openRoot(id) },
    ...(state.dual ? [{ label: 'Otwórz w drugim panelu', run: () => { setActive(1 - state.active); openRoot(id); } }] : []),
    '-',
    { label: 'Zmień nazwę…', run: () => renameRoot(id), disabled: !!r.temp },
    { label: 'Kolor…', icon: icon('folder', 20, '', rootColor(id)), run: () => colorRoot(id) },
    '-',
    { label: 'Usuń z listy', run: () => removeRoot(id), disabled: !!r.temp },
  ]);
}

function pickColor(title, current) {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>
    <div class="swatches">${FOLDER_COLORS.map(([c, n]) => `<button class="swatch${(c || null) === (current || null) ? ' on' : ''}" value="${c || 'default'}" title="${n}">${icon('folder', 36, '', c)}<small>${n}</small></button>`).join('')}</div>
    <div class="btns"><button class="btn" value="cancel">Anuluj</button></div></form>`;
  return new Promise((res) => {
    dlg.onclose = () => { const v = dlg.returnValue; res(!v || v === 'cancel' ? undefined : v === 'default' ? null : v); };
    dlg.returnValue = '';
    dlg.showModal();
    dlg.querySelector('.swatch.on, .swatch')?.focus();
  });
}

async function removeRoot(id) {
  state.roots = state.roots.filter((r) => r.id !== id);
  await saveRoots();
  for (const p of panes) if (p.rootId === id) { p.rootId = null; p.stack = []; p.entries = []; p.sel.clear(); p.focus = null; }
  renderAll();
  renderPreview();
}
async function verify(h) {
  const o = { mode: 'readwrite' };
  if (!h.queryPermission || (await h.queryPermission(o)) === 'granted') return true;
  return (await h.requestPermission(o)) === 'granted';
}
async function openRoot(id, p = P()) {
  const r = state.roots.find((x) => x.id === id); if (!r) return;
  try { if (!(await verify(r.handle))) return toast('Bez zgody na dostęp nie można otworzyć folderu'); }
  catch (e) { return toast('Folder jest niedostępny: ' + e.message); }
  p.rootId = id;
  p.stack = [{ name: r.name, handle: r.handle }];
  p.filter = ''; p.search.value = ''; p.focus = null;
  localStorage.setItem(p.i ? 'lastRoot1' : 'lastRoot', id);
  $('#sidebar').classList.remove('open');
  renderRoots();
  await loadDir(p, []);
}

/* ============================================================
   Wczytywanie folderu
   ============================================================ */
// select: tablica nazw do zaznaczenia; brak = zachowaj dotychczasowe zaznaczenie
async function loadDir(p = P(), select) {
  const dir = cwd(p);
  const seq = ++p.seq;
  if (!dir) { p.entries = []; renderPane(p); updateUi(); return; }
  const handles = [];
  try { for await (const h of dir.values()) handles.push(h); }
  catch (e) {
    // Folder mógł zostać usunięty lub przeniesiony (np. z drugiego panelu) – wróć do miejsca głównego
    if (p.stack.length > 1) { p.stack = p.stack.slice(0, 1); return loadDir(p, []); }
    toast('Nie można odczytać folderu: ' + e.message);
  }
  const entries = await Promise.all(handles.map(async (h) => {
    const e = { name: h.name, handle: h, isDir: h.kind === 'directory', kind: h.kind === 'directory' ? 'folder' : kindOf(h.name), size: null, mtime: null, type: '' };
    if (!e.isDir) { try { const f = await h.getFile(); e.file = f; e.size = f.size; e.mtime = f.lastModified; e.type = f.type; } catch { /* plik niedostępny */ } }
    return e;
  }));
  if (seq !== p.seq) return;
  p.entries = entries;
  const want = select ?? [...p.sel];
  p.sel = new Set(want.filter((n) => byName(n, p)));
  if (select) p.anchor = select[0] || null;
  if (!p.focus || !p.sel.has(p.focus)) p.focus = [...p.sel][0] || null;
  renderPane(p);
  updateUi();
  syncTreeFrom(p);
  if (p === P()) { renderPreview(); renderRoots(); revealInTree(p); }
  if (select?.[0]) p.files.querySelector(`[data-name="${CSS.escape(select[0])}"]`)?.scrollIntoView({ block: 'nearest' });
}

// Porównywanie bez wielkości liter i polskich znaków („zdjecia” znajdzie „Zdjęcia”)
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase();
function visible(p = P()) {
  const q = norm(p.filter.trim());
  const list = q ? p.entries.filter((e) => norm(e.name).includes(q)) : [...p.entries];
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
function renderThemeBtn() {
  const sysDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const pref = themePref();
  // W trybie automatycznym pokaż, co zgłasza system/Chrome – łatwiej znaleźć przyczynę „złego” motywu
  $('#themeState').textContent = pref === 'auto' ? `Auto · ${sysDark ? 'ciemny' : 'jasny'}` : THEMES[pref];
  $('#themeBtn').title = pref === 'auto'
    ? `Motyw automatyczny – Chrome zgłasza tryb ${sysDark ? 'ciemny' : 'jasny'}. Kliknij, aby zmienić na jasny lub ciemny.`
    : 'Motyw: automatyczny (jak w systemie), jasny lub ciemny';
}

function renderAll() {
  renderThemeBtn();
  const app = $('#app');
  app.classList.toggle('dual', state.dual);
  panes.forEach((p) => p.root.classList.toggle('active', p.i === state.active));
  renderRoots();
  renderGoogleSide();
  $('#viewBtn').innerHTML = state.view === 'list'
    ? '<svg viewBox="0 0 24 24"><path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M3 5h18v2H3zm0 6h18v2H3zm0 6h18v2H3z"/></svg>';
  $('#viewBtn').title = state.view === 'list' ? 'Widok siatki' : 'Widok listy';
  $('#dualBtn').classList.toggle('on', state.dual);
  $('#sortBtn').title = 'Sortowanie: ' + sortLabel();
  $('#dualBtn').title = state.dual ? 'Jeden panel (Ctrl+D)' : 'Widok dwupanelowy (Ctrl+D)';
  $('#previewBtn').classList.toggle('on', state.preview);
  $('#preview').classList.toggle('off', !state.preview);
  shown().forEach(renderPane);
  updateUi();
}

function renderPane(p) {
  const files = p.files;
  files.className = 'files ' + state.view;
  p.crumbs.innerHTML = `<li><button data-home title="Start" aria-label="Start" class="home-crumb"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>${p.stack.length ? '' : '<span>Start</span>'}</button></li>` +
    p.stack.map((s, i) => `<li><button data-crumb="${i}" title="${esc(s.name)}">${esc(s.name)}</button></li>`).join('');
  p.up.disabled = p.stack.length < 1;

  if (!cwd(p)) { files.className = 'files'; files.innerHTML = p.filter.trim() ? '' : homeHtml(p); return renderDeep(p); }
  const list = visible(p);
  const cut = state.clip?.mode === 'cut' && state.clip.src === cwd(p) ? new Set(state.clip.items.map((h) => h.name)) : null;
  const cls = (e) => (p.sel.has(e.name) ? ' sel' : '') + (cut?.has(e.name) ? ' cut' : '');
  const ic = (e, size = 24) => icon(e.kind, size, '', colorOf(p, e));

  if (!list.length && p.filter.trim()) {
    files.innerHTML = `<p class="hint no-local">Brak wyników w tym folderze${norm(p.filter.trim()).length >= 2 ? ' – szukam w podfolderach' : ''}</p>`;
  } else if (!list.length) {
    files.innerHTML = `<div class="empty">${icon('folder', 72)}<p>${p.filter ? 'Brak wyników w tym folderze' : 'Ten folder jest pusty'}</p><small>${p.filter ? 'Wyniki z podfolderów pojawią się poniżej' : 'Przeciągnij tu pliki albo użyj przycisku „Nowy”'}</small></div>`;
  } else if (state.view === 'list') {
    const h = (key, label, c = '') => `<button data-sort="${key}" class="${c} ${state.sortKey === key ? 'sorted' : ''}" data-arrow="${state.sortDir > 0 ? '↑' : '↓'}">${label}</button>`;
    files.innerHTML = `<div class="row head">${h('name', 'Nazwa')}${h('size', 'Rozmiar')}${h('type', 'Typ', 'type')}${h('mtime', 'Zmodyfikowano', 'date')}</div>` +
      list.map((e) => `<div class="row${cls(e)}" data-name="${esc(e.name)}" draggable="true">
        <div class="name">${ic(e)}<span title="${esc(e.name)}">${esc(e.name)}</span></div>
        <div class="meta">${e.isDir || isGoogle(e.kind) ? '—' : fmtSize(e.size)}</div>
        <div class="meta type">${KIND[e.kind].t}</div>
        <div class="meta date">${fmtDate(e.mtime)}</div></div>`).join('');
  } else {
    // Siatka jak na Dysku Google: foldery jako kompaktowe kafelki, pliki z podglądem zawartości
    const dirs = list.filter((e) => e.isDir), fls = list.filter((e) => !e.isDir);
    const dirHtml = dirs.map((e) => `<div class="tile folder${cls(e)}" data-name="${esc(e.name)}" draggable="true">
        <div class="tname">${ic(e)}<span title="${esc(e.name)}">${esc(e.name)}</span></div></div>`).join('');
    const fileHtml = fls.map((e) => {
      const t = cachedThumb(e);
      return `<div class="tile${cls(e)}" data-name="${esc(e.name)}" draggable="true">
        <div class="tname">${ic(e, 20)}<span title="${esc(e.name)}">${esc(e.name)}</span></div>
        <div class="thumb${t ? ' has' : ''}" data-kind="${e.kind}">${t || ic(e, 64)}</div></div>`;
    }).join('');
    files.innerHTML = (dirs.length ? `<div class="grid-title">Foldery</div><div class="grid-wrap folders">${dirHtml}</div>` : '') +
      (fls.length ? `<div class="grid-title">Pliki <button class="sort-chip" data-sortmenu title="Sortowanie">${sortLabel()}</button></div><div class="grid-wrap">${fileHtml}</div>` : '');
    files.querySelectorAll('.thumb:not(.has)').forEach((el) => thumbObserver.observe(el));
    files.querySelectorAll('.thumb img.remote').forEach(remoteFallback);
  }
  renderDeep(p);
}

/* ---------- wyszukiwanie w podfolderach (lub we wszystkich miejscach na ekranie Start) ---------- */
const DEEP_MAX = 300, DEEP_SCAN = 60000;
function startDeep(p) {
  clearTimeout(p.deepTimer);
  const q = norm(p.filter.trim());
  p.deep = { q, results: [], running: q.length >= 2, capped: false };
  renderDeep(p);
  if (q.length < 2) return;
  const d = p.deep;
  p.deepTimer = setTimeout(() => deepWalk(p, d), 250);
}
async function deepWalk(p, d) {
  const live = () => p.deep === d && norm(p.filter.trim()) === d.q;
  let queue;
  if (cwd(p)) queue = [{ rootId: p.rootId, path: p.stack.slice(1).map((s) => s.name), handle: cwd(p), dirName: p.stack.at(-1).name, top: true }];
  else {
    queue = [];
    for (const r of state.roots) {
      try { if (!r.handle.queryPermission || (await r.handle.queryPermission({ mode: 'readwrite' })) === 'granted') queue.push({ rootId: r.id, path: [], handle: r.handle, dirName: r.name }); } catch { /* */ }
    }
  }
  let scanned = 0, last = performance.now();
  while (queue.length && live()) {
    const dir = queue.shift();
    try {
      for await (const h of dir.handle.values()) {
        if (!live()) return;
        scanned++;
        const isDir = h.kind === 'directory';
        if (isDir) queue.push({ rootId: dir.rootId, path: [...dir.path, h.name], handle: h, dirName: h.name });
        // Wyniki z bieżącego folderu pokazuje już zwykły filtr
        if (!dir.top && norm(h.name).includes(d.q)) {
          d.results.push({ name: h.name, isDir, kind: isDir ? 'folder' : kindOf(h.name), handle: h, rootId: dir.rootId, path: dir.path, dir: dir.handle, dirName: dir.dirName });
        }
        if (d.results.length >= DEEP_MAX || scanned >= DEEP_SCAN) { d.capped = true; queue.length = 0; break; }
      }
    } catch { /* brak dostępu do podfolderu */ }
    if (performance.now() - last > 200) { last = performance.now(); renderDeep(p); }
  }
  if (!live()) return;
  d.running = false;
  renderDeep(p);
}
function renderDeep(p) {
  const d = p.deep;
  let box = p.files.querySelector('.deep');
  if (!d || d.q.length < 2 || d.q !== norm(p.filter.trim())) { box?.remove(); return; }
  if (!box) { box = document.createElement('div'); box.className = 'deep'; p.files.append(box); }
  const rows = d.results.map((r, i) => `<div class="row home-row" role="button" tabindex="0" data-deep="${i}" title="${esc(pathLabel(r.rootId, [...r.path, r.name]) || r.name)}">
      <div class="name">${icon(r.kind, 24, '', r.isDir ? folderColors[r.rootId + ':' + [...r.path, r.name].join('/')] : null)}<span>${esc(r.name)}</span></div>
      <div class="meta loc">${esc(pathLabel(r.rootId, r.path) || r.dirName || '')}</div>
      <div class="meta">${KIND[r.kind].t}</div></div>`).join('');
  const where = cwd(p) ? 'W podfolderach' : 'We wszystkich miejscach';
  const count = d.running ? 'szukam…' : `${d.results.length}${d.capped ? '+' : ''}`;
  box.innerHTML = `<div class="grid-title">${where} · ${count}</div>` +
    (rows ? `<div class="home-list">${rows}</div>` : d.running ? '' : `<p class="hint">Nic nie znaleziono${cwd(p) ? ' w podfolderach' : ''}.</p>`);
}
async function openDeep(p, i, reveal = false) {
  const r = p.deep?.results[i]; if (!r) return;
  setActive(p.i);
  if (r.isDir && !reveal) return navigateTo(p, r.rootId, [...r.path, r.name], r.handle, r.name);
  if (!r.isDir && !reveal && isGoogle(r.kind)) return openGoogle({ name: r.name, kind: r.kind, handle: r.handle });
  await navigateTo(p, r.rootId, r.path, r.dir, r.dirName, r.name);
  const e = byName(r.name, p);
  if (e && !reveal && !e.isDir) openEntry(e, p);
}

/* ---------- miniatury: wczytywane, gdy kafelek pojawi się na ekranie ---------- */
const thumbQueue = [];
let thumbRunning = 0;
const thumbObserver = new IntersectionObserver((items) => {
  for (const it of items) {
    if (!it.isIntersecting) continue;
    thumbObserver.unobserve(it.target);
    const p = panes[+it.target.closest('.pane').dataset.pane];
    thumbQueue.push({ p, seq: p.seq, name: it.target.parentElement.dataset.name });
  }
  pumpThumbs();
}, { rootMargin: '300px' });

function remoteFallback(img) {
  img.addEventListener('error', () => {
    const el = img.closest('.thumb');
    if (!el) return;
    el.classList.remove('has');
    el.innerHTML = icon(el.dataset.kind, 64);
  }, { once: true });
}

async function pumpThumbs() {
  while (thumbRunning < 2 && thumbQueue.length) {
    const job = thumbQueue.shift();
    if (job.seq !== job.p.seq || state.view !== 'grid') continue;
    const e = byName(job.name, job.p);
    if (!e) continue;
    thumbRunning++;
    (async () => {
      try {
        const html = await makeThumb(e, await e.handle.getFile());
        const el = job.p.files.querySelector(`.tile[data-name="${CSS.escape(e.name)}"] .thumb`);
        if (html && el && job.seq === job.p.seq) {
          el.innerHTML = html;
          el.classList.add('has');
          el.querySelectorAll('img.remote').forEach(remoteFallback);
        }
      } catch { /* zostaje ikona */ }
      thumbRunning--;
      pumpThumbs();
    })();
  }
}

function welcomeHtml(p) {
  const supported = 'showDirectoryPicker' in window;
  const roots = state.roots.length
    ? `<div class="roots">${state.roots.map((r) => `<button class="btn" data-welcome-root="${r.id}">${esc(r.name)}</button>`).join('')}</div>` : '';
  if (p.i === 1) {
    return `<div class="welcome"><p>Wybierz miejsce dla tego panelu:</p>${roots}<div class="cta"><button class="btn primary" data-welcome="add">Dodaj folder…</button></div></div>`;
  }
  return `<div class="welcome">
    <img class="big" src="icons/icon.svg" alt="">
    <h1>Witaj w Plikach</h1>
    ${supported
      ? `<p>Dodaj folder z Chromebooka (np. „Pobrane” albo podfolder „Moje pliki”),<br>aby przeglądać, porządkować i edytować pliki.</p>
         <div class="cta"><button class="btn primary" data-welcome="add">Dodaj folder</button></div>${roots}`
      : `<p><b>Ta przeglądarka nie obsługuje dostępu do plików.</b><br>Otwórz aplikację w Chrome na Chromebooku lub komputerze.</p>`}
    <p style="margin-top:28px">Dokumenty Google możesz tworzyć od razu z panelu bocznego.</p>
  </div>`;
}

/* ---------- drzewo folderów w panelu bocznym ---------- */
const tree = {
  open: new Set(JSON.parse(localStorage.getItem('treeOpen') || '[]')),
  kids: new Map(),     // klucz → [nazwy podfolderów]
  handles: new Map(),  // klucz → uchwyt folderu
  loading: new Set(),
};
const treeKey = (rootId, path) => rootId + ':' + path.join('/');
const parseKey = (k) => { const i = k.indexOf(':'); const rest = k.slice(i + 1); return { rootId: k.slice(0, i), path: rest ? rest.split('/') : [] }; };
const saveTreeOpen = () => localStorage.setItem('treeOpen', JSON.stringify([...tree.open]));
const collator = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });

async function treeHandle(rootId, path) {
  const k = treeKey(rootId, path);
  if (tree.handles.has(k)) return tree.handles.get(k);
  const r = state.roots.find((x) => x.id === rootId);
  if (!r) throw new Error('Brak miejsca');
  let h = r.handle;
  for (const n of path) h = await h.getDirectoryHandle(n);
  tree.handles.set(k, h);
  return h;
}
async function loadKids(rootId, path, ask = false) {
  const k = treeKey(rootId, path);
  const r = state.roots.find((x) => x.id === rootId);
  if (!r) return;
  if (r.handle.queryPermission && (await r.handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if (!ask || !(await verify(r.handle))) return;
  }
  tree.loading.add(k);
  try {
    const h = await treeHandle(rootId, path);
    const names = [];
    for await (const c of h.values()) if (c.kind === 'directory') { names.push(c.name); tree.handles.set(treeKey(rootId, [...path, c.name]), c); }
    tree.kids.set(k, names.sort(collator.compare));
  } catch { tree.kids.set(k, []); tree.handles.delete(k); }
  tree.loading.delete(k);
}
// Wczytaj podfoldery wszystkich rozwiniętych węzłów (od najpłytszych), bez pytania o uprawnienia
async function loadOpenTree() {
  const keys = [...tree.open].map((k) => [k, parseKey(k)]).sort((a, b) => a[1].path.length - b[1].path.length);
  for (const [k, { rootId, path }] of keys) if (!tree.kids.has(k)) await loadKids(rootId, path);
  renderRoots();
}
async function toggleTree(k) {
  if (tree.open.has(k)) { tree.open.delete(k); saveTreeOpen(); return renderRoots(); }
  tree.open.add(k); saveTreeOpen();
  renderRoots();
  if (!tree.kids.has(k)) { const { rootId, path } = parseKey(k); await loadKids(rootId, path, true); renderRoots(); }
}
// Rozwiń drzewo do bieżącego folderu aktywnego panelu
async function revealInTree(p = P()) {
  if (!cwd(p) || !p.rootId) return;
  const path = p.stack.slice(1).map((s) => s.name);
  let changed = false;
  for (let i = 0; i < path.length; i++) {
    const k = treeKey(p.rootId, path.slice(0, i));
    if (!tree.open.has(k)) { tree.open.add(k); changed = true; }
    if (!tree.kids.has(k)) { await loadKids(p.rootId, path.slice(0, i)); changed = true; }
  }
  if (changed) { saveTreeOpen(); renderRoots(); }
  document.querySelector('#roots .tree-row.active')?.scrollIntoView({ block: 'nearest' });
}
// Aktualizuj podfoldery w drzewie na podstawie wczytanego folderu
function syncTreeFrom(p) {
  if (!cwd(p) || !p.rootId) return;
  const path = p.stack.slice(1).map((s) => s.name);
  const k = treeKey(p.rootId, path);
  if (!tree.kids.has(k) && !tree.open.has(k)) return;
  const names = p.entries.filter((e) => e.isDir).map((e) => e.name).sort(collator.compare);
  for (const e of p.entries) if (e.isDir) tree.handles.set(treeKey(p.rootId, [...path, e.name]), e.handle);
  const prev = tree.kids.get(k);
  if (prev && prev.join('\n') === names.join('\n')) return;
  tree.kids.set(k, names);
  renderRoots();
}

function treeNode(rootId, path, label, depth, curKey, isRoot) {
  const k = treeKey(rootId, path);
  const open = tree.open.has(k);
  const kids = tree.kids.get(k);
  const leaf = kids && !kids.length;
  const color = isRoot ? rootColor(rootId) : folderColors[k] || null;
  const chev = `<button class="tw ${open ? 'open' : ''}" data-tree-toggle="${esc(k)}" aria-label="${open ? 'Zwiń' : 'Rozwiń'}" ${leaf ? 'style="visibility:hidden"' : ''}><svg viewBox="0 0 24 24" width="18" height="18"><path d="M10 6L8.6 7.4 13.2 12l-4.6 4.6L10 18l6-6z"/></svg></button>`;
  const row = `<div class="nav-item tree-row ${k === curKey ? 'active' : ''}" role="treeitem" aria-expanded="${open}" tabindex="0" style="--d:${depth}"
      data-tree="${esc(k)}" ${isRoot ? `data-root="${rootId}"` : ''} title="${esc(pathLabel(rootId, path) || label)}">
      ${chev}${icon('folder', 20, '', color)}<span class="label">${esc(label)}</span>
      ${isRoot && !state.roots.find((r) => r.id === rootId)?.temp ? `<button class="x" data-unroot="${rootId}" title="Usuń z listy (pliki zostaną)" aria-label="Usuń z listy">✕</button>` : ''}
    </div>`;
  let children = '';
  if (open) {
    if (!kids) children = `<li><div class="nav-item tree-row muted" style="--d:${depth + 1}" data-tree-load="${esc(k)}" tabindex="0"><span class="label">${tree.loading.has(k) ? 'Wczytywanie…' : 'Kliknij, aby wczytać'}</span></div></li>`;
    else children = kids.map((n) => treeNode(rootId, [...path, n], n, depth + 1, curKey, false)).join('');
    children = `<ul role="group">${children}</ul>`;
  }
  return `<li>${row}${children}</li>`;
}

function renderRoots() {
  renderPins();
  const p = P();
  const curKey = cwd(p) && p.rootId ? treeKey(p.rootId, p.stack.slice(1).map((s) => s.name)) : null;
  $('#roots').innerHTML = state.roots.map((r) => treeNode(r.id, [], r.name, 0, curKey, true)).join('');
}

function treeMenu(k, x, y) {
  const { rootId, path } = parseKey(k);
  if (!path.length) return rootMenu(rootId, x, y);
  const name = path.at(-1);
  const loc = { rootId, path, name, handle: tree.handles.get(k) };
  showMenu(x, y, [
    { label: 'Otwórz', run: () => navigateTo(P(), rootId, path, loc.handle, name) },
    ...(state.dual ? [{ label: 'Otwórz w drugim panelu', run: () => { setActive(1 - state.active); navigateTo(P(), rootId, path, loc.handle, name); } }] : []),
    '-',
    ...pinItems(rootId, path, [null, null, loc]),
    { label: 'Kolor folderu…', icon: icon('folder', 20, '', folderColors[k]), run: async () => {
      const c = await pickColor(`Kolor folderu „${name}”`, folderColors[k]);
      if (c === undefined) return;
      if (c) folderColors[k] = c; else delete folderColors[k];
      saveColors(); renderRoots(); shown().forEach(renderPane);
    } },
  ]);
}

/* ---------- odświeżanie ---------- */
async function refreshAll() {
  const btn = $('#refreshBtn');
  btn.classList.add('spin');
  tree.kids.clear(); tree.handles.clear();
  for (const p of shown()) { if (cwd(p)) await loadDir(p); else renderPane(p); }
  await loadOpenTree();
  renderPreview();
  setTimeout(() => btn.classList.remove('spin'), 300);
}

// Odśwież tylko zaznaczenie (bez przebudowy listy – inaczej psuje się podwójne kliknięcie)
function refreshSel(p = P()) {
  p.files.querySelectorAll('[data-name]').forEach((el) => el.classList.toggle('sel', p.sel.has(el.dataset.name)));
  updateUi();
}

function updateUi() {
  const p = P();
  const sel = selected(p);
  const one = sel.length === 1;
  const has = !!cwd(p);
  const stacked = matchMedia('(max-width: 820px)').matches;
  const arrow = state.active === 0 ? (stacked ? '↓' : '→') : (stacked ? '↑' : '←');
  $('[data-act="copyTo"]').textContent = state.active === 0 ? `Kopiuj ${arrow}` : `${arrow} Kopiuj`;
  $('[data-act="moveTo"]').textContent = state.active === 0 ? `Przenieś ${arrow}` : `${arrow} Przenieś`;
  $('[data-act="copyTo"]').title = 'Kopiuj do drugiego panelu (F5)';
  $('[data-act="moveTo"]').title = 'Przenieś do drugiego panelu (F6)';
  document.querySelectorAll('#actions button[data-act]').forEach((b) => {
    const need = b.dataset.need;
    let ok = has;
    if (need === '1') ok = has && sel.length > 0;
    if (need === 'one') ok = has && one;
    if (need === 'files') ok = has && sel.some((e) => !e.isDir);
    if (need === 'convertible') ok = has && one && !!Google.targetFor(sel[0]);
    if (need === 'dual') ok = has && state.dual && sel.length > 0 && !!cwd(other());
    if (b.dataset.act === 'paste') ok = has && !!state.clip;
    b.disabled = !ok;
  });
  const total = sel.reduce((s, e) => s + (e.size || 0), 0);
  const where = state.dual ? `<span>Panel ${state.active === 0 ? 'lewy' : 'prawy'}</span>` : '';
  $('#status').innerHTML = has
    ? `${where}<span>${visible(p).length} elem.</span>${sel.length ? `<span>Zaznaczono: ${sel.length}${total ? ' · ' + fmtSize(total) : ''}</span>` : ''}${state.clip ? `<span class="clip">Schowek: ${state.clip.items.length} (${state.clip.mode === 'cut' ? 'wycięte' : 'skopiowane'})</span>` : ''}`
    : `${where}<span>Start · przypięte: ${state.favs.length} · miejsca: ${state.roots.length}</span>`;
}

/* ============================================================
   Podgląd (dla aktywnego panelu)
   ============================================================ */
let previewUrl = null, previewSeq = 0;
function openPreview(name, edit = false) {
  P().focus = name;
  if (!state.preview) { state.preview = true; localStorage.setItem('preview', '1'); renderAll(); }
  renderPreview(edit);
}
async function renderPreview(edit = false) {
  syncPreviewWindow();
  const pv = $('#preview');
  if (!state.preview) return;
  const seq = ++previewSeq;
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  const p = P();
  const e = p.focus && byName(p.focus, p);
  if (!e) {
    const n = p.sel.size;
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
  if (isGoogle(e.kind)) return renderGooglePreview(e, seq);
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
  else if (isGoogle(e.kind)) {
    const g = await googleInfo(file, e.name, e.kind);
    if (seq !== previewSeq) return;
    if (g.previewUrl) media = `<div class="pv-media"><iframe src="${esc(g.previewUrl)}" title="Podgląd pliku Google"></iframe></div>`;
    body = `<p class="hint">${g.found ? 'Plik na Dysku Google. Jeśli podgląd jest pusty, zaloguj się w Chrome na konto, do którego należy plik.' : 'Nie udało się odczytać adresu – „Otwórz w Google” wyszuka plik na Dysku.'}</p>`;
  } else if (isOffice(e.name)) {
    const c = await officeContent(file, extOf(e.name));
    if (seq !== previewSeq) return;
    body = officeHtml(c) || '';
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
      ${isGoogle(e.kind) ? '' : `<dt>Rozmiar</dt><dd>${fmtSize(file.size)}</dd>`}<dt>Zmieniono</dt><dd>${new Date(file.lastModified).toLocaleString('pl-PL')}</dd></dl>
    <div class="pv-actions">
      <button class="btn" data-pv="window" title="Spacja">Podgląd w oknie</button>
      ${isGoogle(e.kind) ? '<button class="btn primary" data-pv="gopen">Otwórz w Google</button>' : Google.officeTarget(e) ? `<button class="btn primary" data-pv="office">Otwórz w ${Google.officeApp[Google.officeTarget(e)]}</button>` : '<button class="btn primary" data-pv="tab">Otwórz w nowej karcie</button>'}
      ${isText(e) && !edit && file.size < 2e6 ? '<button class="btn" data-pv="edit">Edytuj</button>' : ''}
      <button class="btn" data-pv="download">Pobierz</button>
      ${target ? `<button class="btn" data-pv="convert">${Google.officeTarget(e) ? 'Konwertuj na' : 'Otwórz jako'} ${esc(Google.types[target].short)}</button>` : ''}
    </div>${body}`;
  if (edit) $('#pvEdit')?.focus();
}

async function googlePreviewData(e) {
  let g, error = null;
  try { g = await resolveGoogle(e, false); } catch (err) { error = err.message; g = { found: false, diag: {} }; }
  let pdf = null;
  if (g.id && Google.canRead() && ['gdoc', 'gsheet', 'gslide', 'gdraw'].includes(e.kind)) {
    try { pdf = await Google.exportPdf(g.id); } catch (err) { error = err.message; }
  }
  const needAuth = Google.connected && !Google.canRead();
  return { g, pdf, error, needAuth, connected: Google.connected };
}

function googleHint(d) {
  if (d.pdf) return '';
  if (d.needAuth) return Google.wasGranted() ? 'Sesja Google wygasła – kliknij, aby odświeżyć (bez ponownego wybierania konta).' : 'Aby zobaczyć podgląd i otwierać pliki z Dysku, zezwól aplikacji na odczyt Dysku.';
  if (!d.connected) return 'Połącz aplikację z Google, aby zobaczyć podgląd plików z Dysku.';
  if (d.g.notOnDrive) return `Nie znaleziono „${esc(d.g.base)}” na Twoim Dysku Google.`;
  if (d.error) return esc(d.error);
  return 'Jeśli podgląd jest pusty, zaloguj się w Chrome na konto, do którego należy plik.';
}

async function renderGooglePreview(e, seq) {
  const pv = $('#preview');
  pv.innerHTML = `<div class="pv-media">${icon(e.kind, 72, 'big')}</div><h3>${esc(e.name)}</h3><p class="hint">Wczytywanie…</p>`;
  const d = await googlePreviewData(e);
  if (seq !== previewSeq) return;
  let media = `<div class="pv-media">${icon(e.kind, 72, 'big')}</div>`;
  if (d.pdf) { previewUrl = URL.createObjectURL(d.pdf); media = `<div class="pv-media"><iframe src="${previewUrl}" title="Podgląd"></iframe></div>`; }
  else if (d.g.previewUrl) media = `<div class="pv-media"><iframe src="${esc(d.g.previewUrl)}" title="Podgląd pliku Google"></iframe></div>`;
  const hint = googleHint(d);
  pv.innerHTML = `${media}<h3>${esc(e.name)}</h3>
    <dl><dt>Typ</dt><dd>${KIND[e.kind].t}</dd><dt>Zmieniono</dt><dd>${e.mtime ? new Date(e.mtime).toLocaleString('pl-PL') : '—'}</dd></dl>
    <div class="pv-actions">
      ${d.needAuth ? `<button class="btn primary" data-pv="gauth">${Google.wasGranted() ? 'Pokaż podgląd' : 'Zezwól na odczyt Dysku'}</button>` : ''}
      ${!d.connected ? '<button class="btn primary" data-pv="gsettings">Połącz z Google</button>' : ''}
      <button class="btn ${d.needAuth || !d.connected ? '' : 'primary'}" data-pv="gopen">Otwórz w Google</button>
      <button class="btn" data-pv="window" title="Spacja">Podgląd w oknie</button>
    </div>
    ${hint ? `<p class="hint">${hint}</p>` : ''}
    ${!d.g.found && !d.pdf ? `<details class="hint"><summary>Szczegóły techniczne</summary>Rozmiar pliku: ${d.g.diag?.size ?? '?'} B${d.g.diag?.readError ? `<br>Błąd odczytu: ${esc(d.g.diag.readError)}` : ''}<br>Początek treści: <code>${esc(d.g.diag?.sample || '(pusty)')}</code></details>` : ''}`;
}

async function savePreviewEdit() {
  const p = P();
  const e = byName(p.focus, p), ta = $('#pvEdit');
  if (!e || !ta) return;
  const dir = cwd(p);
  await busy('Zapisywanie', async () => {
    await writeFile(dir, e.name, ta.value);
    toast('Zapisano');
    await reloadDir(dir, [e.name]);
  });
}

async function openEntry(e, p = P()) {
  if (!e) return;
  if (e.isDir) {
    p.stack.push({ name: e.name, handle: e.handle });
    p.filter = ''; p.search.value = '';
    p.focus = null;
    return loadDir(p, []);
  }
  recordRecent(p, e);
  if (isGoogle(e.kind)) return openGoogle(e);
  if (Google.officeTarget(e) && Google.officeAuto()) return Google.openOffice(e);
  openPreview(e.name);
}

/* ---------- osobne okno podglądu (Spacja) ---------- */
const QV = { win: null, name: null, last: null };
const qvOpen = () => QV.win && !QV.win.closed;

function togglePreviewWindow(forceOpen = false) {
  const p = P();
  const e = p.focus && byName(p.focus, p);
  if (!e) return toast('Zaznacz plik, aby zobaczyć podgląd');
  if (qvOpen() && QV.name === e.name && !forceOpen) { QV.win.close(); QV.win = null; return; }
  recordRecent(p, e);
  if (!qvOpen()) {
    QV.win = window.open('preview.html', 'pliki-podglad', 'popup,width=1000,height=760');
    if (!QV.win) return toast('Przeglądarka zablokowała okno podglądu – zezwól na wyskakujące okna dla tej strony');
  }
  QV.win.focus();
  sendPreview();
}

function syncPreviewWindow() { if (qvOpen()) sendPreview(); }

let qvSeq = 0;
async function sendPreview() {
  const my = ++qvSeq;
  const p = P();
  const e = p.focus && byName(p.focus, p);
  if (!e || !qvOpen()) return;
  const list = visible(p);
  const msg = { type: 'show', name: e.name, kind: e.kind, isDir: e.isDir, size: e.size, mtime: e.mtime, color: colorOf(p, e),
    index: list.findIndex((x) => x.name === e.name), total: list.length };
  if (e.isDir) {
    let n = 0;
    try { for await (const _ of e.handle.keys()) n++; } catch { /* */ }
    msg.count = n;
  } else {
    if (isGoogle(e.kind)) {
      const d = await googlePreviewData(e);
      msg.g = d.g; msg.gpdf = d.pdf; msg.ghint = googleHint(d).replace(/<[^>]+>/g, '');
    } else {
      try { msg.file = await e.handle.getFile(); } catch { msg.file = null; }
    }
  }
  if (my !== qvSeq || !qvOpen()) return;
  QV.name = e.name;
  QV.last = msg;
  QV.win.postMessage(msg, location.origin);
}

addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || !qvOpen() || ev.source !== QV.win) return;
  if (ev.data?.type === 'ready' && QV.last) QV.win.postMessage(QV.last, location.origin);
  if (ev.data?.type === 'nav') moveSel(ev.data.step, false);
});

/* ---------- pliki Google: osobne okno zamiast karty przeglądarki ---------- */
// Tryby: 'app' – zwykły link (ChromeOS przekaże go do zainstalowanej aplikacji Dokumenty Google),
//        'window' – osobne okno bez kart, 'tab' – karta przeglądarki
const G_MODES = { app: 'W aplikacji Dokumenty Google (jeśli zainstalowana)', window: 'W osobnym oknie', tab: 'W karcie przeglądarki' };
const gMode = () => ({ '0': 'tab', '1': 'window', app: 'app', window: 'window', tab: 'tab' }[localStorage.getItem('gWindow')] || 'app');
const gWinFeatures = () => (gMode() === 'window' ? 'popup,width=1280,height=880' : undefined);
function openGWin(url) {
  if (gMode() === 'app') {
    // Puste okno „na zapas” zablokowałoby przekazanie linku do aplikacji Dokumenty
    if (url === 'about:blank') return null;
    const a = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener' });
    document.body.append(a); a.click(); a.remove();
    return true;
  }
  return window.open(url, '_blank', gWinFeatures());
}

/* ---------- pliki Google: identyfikator z pliku lub z Dysku ---------- */
const googleResolved = new Map();
async function resolveGoogle(e, interactive = false) {
  const key = e.name + '|' + e.mtime;
  if (googleResolved.has(key)) return googleResolved.get(key);
  let file = null, readError = null;
  try { file = await e.handle.getFile(); } catch (err) { readError = err.message; }
  let g = await googleInfo(file, e.name, e.kind);
  if (readError) g.diag.readError = readError;
  if (!g.id && Google.connected && (interactive || Google.canRead())) {
    const f = await Google.findByName(g.base, e.kind, e.mtime);
    if (f) {
      const u = googleUrls(e.kind, f.id);
      g = { ...g, id: f.id, url: f.webViewLink || u.url, previewUrl: u.previewUrl, found: true, fromApi: true,
        thumbUrl: f.thumbnailLink ? f.thumbnailLink.replace(/=s\d+$/, '=s480') : u.thumbUrl };
    } else g.notOnDrive = true;
  }
  if (g.id || g.notOnDrive) googleResolved.set(key, g);
  return g;
}
setGoogleResolver((e) => resolveGoogle(e, false));

async function openGoogle(e) {
  // Okno otwieramy od razu (w ramach kliknięcia), żeby przeglądarka go nie zablokowała
  const needLogin = Google.connected && !Google.canRead();
  let win = needLogin ? null : openGWin('about:blank');
  try {
    let g = await resolveGoogle(e, false);
    let loggedIn = false;
    if (!g.id && Google.connected && needLogin) { g = await resolveGoogle(e, true); loggedIn = true; }
    if (!g.found) {
      win?.close();
      if (!Google.connected) {
        toast('Nie udało się odczytać adresu pliku. Połącz aplikację z Google, aby otwierać pliki z Dysku.', { label: 'Połącz', run: openSettings });
      } else toast(`Nie znaleziono „${g.base}” na Twoim Dysku Google`);
      return;
    }
    if (win && !win.closed) win.location.href = g.url;
    else if (loggedIn && gMode() === 'app') toast(`Znaleziono „${g.base}”`, { label: 'Otwórz', run: () => openGWin(g.url) });
    else if (!openGWin(g.url)) toast(`Gotowe: „${g.base}”`, { label: 'Otwórz', run: () => openGWin(g.url) });
  } catch (err) {
    win?.close();
    toast(err.message || String(err));
  }
}

async function openInTab(e) {
  const url = URL.createObjectURL(await e.handle.getFile());
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}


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
// Plik Google z Dysku na Chromebooku (.gdoc, .gsheet…) – na dysku to tylko odnośnik, nie da się go skopiować
const isHosted = (name) => !name.toLowerCase().endsWith('.html') && isGoogle(kindOf(name));
async function hasHosted(dir) {
  for await (const c of dir.values()) if (c.kind === 'file' ? isHosted(c.name) : await hasHosted(c)) return true;
  return false;
}
const inside = async (a, b) => (await a.isSameEntry(b)) || (await a.resolve(b)) !== null;
async function sameRoot(a, b) {
  // Upuszczenie do podfolderu (lub folderu nadrzędnego) – na pewno ten sam dysk
  try { if ((await inside(a, b)) || (await inside(b, a))) return true; } catch { /* */ }
  for (const r of state.roots) { try { if ((await inside(r.handle, a)) && (await inside(r.handle, b))) return true; } catch { /* */ } }
  return false;
}
async function moveEntry(h, srcDir, dest, name) {
  const hosted = h.kind === 'file' ? isHosted(h.name) : await hasHosted(h);
  // Pliki Google przenosimy tylko w obrębie jednego miejsca (np. „Mój dysk”) – Dysk zachowuje wtedy dokument
  if (hosted && !(await sameRoot(srcDir, dest))) {
    throw new Error('pliki Google można przenosić tylko między folderami tego samego Dysku Google');
  }
  if (typeof h.move === 'function') {
    try { await h.move(dest, name); return; } catch (e) { if (hosted && h.kind === 'file') throw new Error('Dysk Google nie pozwolił przenieść pliku (' + e.message + ')'); }
  }
  // Folder, którego Chrome nie umie przenieść w całości: utwórz go w miejscu docelowym
  // i przenieś zawartość element po elemencie (pliki Google zostają tymi samymi dokumentami)
  if (h.kind === 'directory') {
    if ((await h.resolve(dest)) !== null || (await h.isSameEntry(dest))) throw new Error('nie można przenieść folderu do jego własnego wnętrza');
    const nd = await dest.getDirectoryHandle(name, { create: true });
    const kids = [];
    for await (const c of h.values()) kids.push(c);
    for (const c of kids) await moveEntry(c, h, nd, c.name);
    await srcDir.removeEntry(h.name); // już pusty
    return;
  }
  // Zapasowo: kopiuj i usuń – nigdy dla plików Google (usunięcie skasowałoby dokument)
  if (hosted) throw new Error('ta przeglądarka nie potrafi przenosić plików Google');
  await copyEntry(h, dest, name);
  await srcDir.removeEntry(h.name, { recursive: true });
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
    drawing: { label: 'Rysunek Google', short: 'Rysunek Google', mime: 'application/vnd.google-apps.drawing', quick: 'https://docs.google.com/drawings/create', suffix: '.gdraw.html', def: 'Rysunek bez tytułu' },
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
  scopes: '',
  // Poziomy dostępu: false – pliki utworzone przez aplikację, true – odczyt Dysku, 'full' – zapis w Twoich folderach
  SC: { file: 'https://www.googleapis.com/auth/drive.file', read: 'https://www.googleapis.com/auth/drive.readonly', full: 'https://www.googleapis.com/auth/drive' },
  hasScope(sc) { return this.scopes.split(' ').includes(sc); },
  hasToken(level = false) {
    if (!this.token || Date.now() >= this.exp - 60000) return false;
    if (level === 'full') return this.hasScope(this.SC.full);
    return !level || this.hasScope(this.SC.read) || this.hasScope(this.SC.full);
  },
  canRead() { return this.connected && this.hasToken(true); },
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
  // read=true: dodatkowo odczyt plików na Dysku (otwieranie i podgląd Twoich Dokumentów Google)
  // Token (ważny ok. godziny) przetrwa zamknięcie aplikacji; później wystarczy szybkie, ciche ponowne logowanie
  save() {
    localStorage.setItem('gTok', JSON.stringify({ t: this.token, e: this.exp, s: this.scopes }));
    const all = new Set([...(localStorage.getItem('gGranted') || '').split(' '), ...this.scopes.split(' ')].filter(Boolean));
    localStorage.setItem('gGranted', [...all].join(' '));
  },
  wasGranted() { return (localStorage.getItem('gGranted') || '').split(' ').includes(this.SC.read); },
  restore() {
    try {
      const j = JSON.parse(localStorage.getItem('gTok') || 'null');
      if (j && j.e > Date.now() + 60000 && this.connected) { this.token = j.t; this.exp = j.e; this.scopes = j.s || ''; }
    } catch { /* */ }
  },
  async getToken(read = false) {
    if (this.hasToken(read)) return this.token;
    const granted = (localStorage.getItem('gGranted') || '').split(' ');
    const had = (sc) => this.hasScope(sc) || granted.includes(sc);
    const full = read === 'full' || had(this.SC.full);
    const want = read === 'full' ? this.SC.full : this.SC.read;
    const scope = this.SC.file + (read || had(this.SC.read) ? ' ' + this.SC.read : '') + (full ? ' ' + this.SC.full : '');
    // Zgoda już udzielona → bez wybierania konta i bez ekranu zgody (okno tylko mignie i samo się zamknie)
    const silent = scope.split(' ').every((sc) => granted.includes(sc));
    await this.loadGis();
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope,
        include_granted_scopes: true,
        ...(silent ? { prompt: '' } : {}),
        ...(localStorage.getItem('gHint') ? { hint: localStorage.getItem('gHint') } : {}),
        callback: (r) => {
          if (r.error) return rej(new Error('Google: ' + (r.error_description || r.error)));
          if (read && !google.accounts.oauth2.hasGrantedAllScopes(r, want)) {
            return rej(new Error(read === 'full'
              ? 'Bez zgody na zapis na Dysku nie można utworzyć pliku w tym folderze – zaznacz zgodę w oknie logowania'
              : 'Bez zgody na odczyt Dysku nie można otworzyć tego pliku – zaznacz zgodę w oknie logowania'));
          }
          this.token = r.access_token;
          this.scopes = r.scope || '';
          this.exp = Date.now() + r.expires_in * 1000;
          this.save();
          googleResolved.clear();
          res(this.token);
          if (!localStorage.getItem('gHint')) {
            fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: 'Bearer ' + this.token } })
              .then((x) => x.json()).then((j) => j.user?.emailAddress && localStorage.setItem('gHint', j.user.emailAddress)).catch(() => {});
          }
        },
        error_callback: (err) => rej(new Error(err.type === 'popup_closed' ? 'Logowanie zostało przerwane' : 'Logowanie Google nie powiodło się (' + (err.type || err.message) + ')')),
      });
      tc.requestAccessToken();
    });
  },
  async api(url, opts = {}, read = false, raw = false) {
    const token = await this.getToken(read);
    const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
    if (r.status === 401) { this.token = null; localStorage.removeItem('gTok'); throw new Error('Sesja Google wygasła – spróbuj ponownie'); }
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).error.message; } catch { /* */ }
      throw new Error('Dysk Google: ' + msg);
    }
    return raw ? r : r.json();
  },
  // Otwórz kartę: jeśli przeglądarka zablokuje okno, pokaż przycisk
  show(url, name, win) {
    if (win && !win.closed) { win.location.href = url; return; }
    if (gMode() === 'app') { toast(`Utworzono „${name}”`, { label: 'Otwórz', run: () => openGWin(url) }); return; }
    const w = openGWin(url);
    if (!w) toast(`Utworzono „${name}”`, { label: 'Otwórz', run: () => openGWin(url) });
  },

  async create(type) {
    const t = this.types[type];
    if (!this.connected) {
      // Tryb szybki: bez konfiguracji, nowy plik w Dokumentach Google na Twoim koncie
      openGWin(t.quick);
      if (!localStorage.getItem('gHintShown')) {
        localStorage.setItem('gHintShown', '1');
        toast('Otwarto nową kartę. Połącz z Google, by nadawać nazwy i zapisywać skróty w folderach.', { label: 'Połącz', run: () => openSettings() });
      }
      return;
    }
    const dir = cwd();
    const r = await ask({
      title: 'Nowy: ' + t.label, label: 'Nazwa', value: t.def, ok: 'Utwórz',
      checkbox: dir ? { label: `Zapisz w bieżącym folderze („${P().stack.at(-1).name}”)`, checked: localStorage.getItem('gShortcut') !== '0' } : null,
    });
    if (!r) return;
    const name = r.value || t.def;
    if (dir) localStorage.setItem('gShortcut', r.checked ? '1' : '0');
    const win = this.hasToken() ? openGWin('about:blank') : null;
    const p = P();
    await busy('Tworzenie w Google', async () => {
      try {
        // Folder na Dysku Google → prawdziwy plik w tym folderze (bez skrótu .html)
        const driveDir = dir && r.checked ? await this.driveFolderFor(p).catch(() => null) : null;
        const parent = driveDir || this.folderId || null;
        const meta = { name, mimeType: t.mime, ...(parent ? { parents: [parent] } : {}) };
        const f = await this.createIn('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true', () => ({
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta),
        }), driveDir);
        this.addRecent({ id: f.id, name: f.name, url: f.webViewLink, type });
        if (driveDir) this.waitForSync(dir, f.name + t.suffix.replace(/\.html$/, ''));
        else if (dir && r.checked) await this.saveShortcut(dir, f.name, f.webViewLink, t.suffix);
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
      label: 'Nazwa na Dysku', value: base, ok: 'Prześlij i otwórz', checkbox: { label: 'Zapisz obok oryginału', checked: localStorage.getItem('gShortcut') !== '0' } });
    if (!r) return;
    const win = this.hasToken() ? openGWin('about:blank') : null;
    const p = P();
    await busy('Przesyłanie na Dysk Google', async () => {
      try {
        const file = await e.handle.getFile();
        const blob = file.type ? file : new Blob([file], { type: this.srcMime[extOf(e.name)] || 'application/octet-stream' });
        const driveDir = r.checked ? await this.driveFolderFor(p).catch(() => null) : null;
        const parent = driveDir || this.folderId || null;
        const meta = { name: r.value || base, mimeType: t.mime, ...(parent ? { parents: [parent] } : {}) };
        const f = await this.createIn('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true', () => {
          const form = new FormData();
          form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
          form.append('file', blob);
          return { method: 'POST', body: form };
        }, driveDir);
        this.addRecent({ id: f.id, name: f.name, url: f.webViewLink, type });
        if (driveDir) this.waitForSync(dir, f.name + t.suffix.replace(/\.html$/, ''));
        else if (r.checked) await this.saveShortcut(dir, f.name, f.webViewLink, t.suffix);
        this.show(f.webViewLink, f.name, win);
      } catch (err) { win?.close(); throw err; }
    });
  },

  // Pliki Office, które Dokumenty/Arkusze/Prezentacje Google edytują bez konwersji (tryb zgodności z Office)
  officeEdit: { docx: 'document', doc: 'document', dotx: 'document', xlsx: 'spreadsheet', xls: 'spreadsheet', xlsm: 'spreadsheet', pptx: 'presentation', ppt: 'presentation' },
  officeApp: { document: 'Dokumentach Google', spreadsheet: 'Arkuszach Google', presentation: 'Prezentacjach Google' },
  officeTarget(e) { return e && !e.isDir ? this.officeEdit[extOf(e.name)] || null : null; },
  officeAuto() { return this.connected && localStorage.getItem('officeInGoogle') !== '0'; },
  officeUrl(f, type) {
    if (f.webViewLink && f.webViewLink.includes('docs.google.com')) return f.webViewLink;
    const base = { document: 'document', spreadsheet: 'spreadsheets', presentation: 'presentation' }[type];
    return `https://docs.google.com/${base}/d/${f.id}/edit`;
  },
  officeFound: new Map(),
  // Znajdź oryginalny plik Office na Dysku (ta sama nazwa, najbliższa data i rozmiar)
  async findOffice(e, file) {
    const key = e.name + '|' + file.lastModified + '|' + file.size;
    if (this.officeFound.has(key)) return this.officeFound.get(key);
    const q = `name = '${e.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false and not mimeType contains 'application/vnd.google-apps'`;
    const res = await this.api('https://www.googleapis.com/drive/v3/files?pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives' +
      '&fields=files(id,name,mimeType,webViewLink,modifiedTime,size)&q=' + encodeURIComponent(q), {}, true);
    const files = res.files || [];
    const score = (f) => (+f.size === file.size ? 0 : 1e12) + Math.abs(Date.parse(f.modifiedTime) - file.lastModified);
    files.sort((a, b) => score(a) - score(b));
    const f = files[0] || null;
    if (f) this.officeFound.set(key, f);
    return f;
  },
  // Otwórz plik Office bezpośrednio w Dokumentach/Arkuszach/Prezentacjach Google – bez konwersji
  async openOffice(e) {
    const type = this.officeTarget(e); if (!type) return;
    if (!this.connected) {
      const ok = await ask({ title: 'Połącz z Google', input: false, ok: 'Konfiguruj',
        text: `Aby otwierać pliki Office w ${this.officeApp[type]}, połącz aplikację z kontem Google.` });
      if (ok) openSettings();
      return;
    }
    const needLogin = !this.canRead();
    let win = needLogin ? null : openGWin('about:blank');
    try {
      const file = await e.handle.getFile();
      const f = await this.findOffice(e, file);
      if (f) {
        const url = this.officeUrl(f, type);
        if (win && !win.closed) win.location.href = url;
        else if (needLogin || !openGWin(url)) toast(`Znaleziono „${e.name}” na Dysku`, { label: 'Otwórz', run: () => openGWin(url) });
        return;
      }
      win?.close(); win = null;
      // Pliku nie ma na Dysku – zaproponuj przesłanie kopii w oryginalnym formacie
      const r = await ask({ title: `Otwórz w ${this.officeApp[type]}`, input: false, ok: 'Prześlij i otwórz',
        text: `Pliku „${e.name}” nie ma na Twoim Dysku Google. Przesłać jego kopię na Dysk (bez konwersji, nadal jako .${extOf(e.name)}) i otworzyć?` });
      if (!r) return;
      if (gMode() !== 'app') win = openGWin('about:blank');
      await busy('Przesyłanie na Dysk Google', async () => {
        const blob = file.type ? file : new Blob([file], { type: this.srcMime[extOf(e.name)] || 'application/octet-stream' });
        const meta = { name: e.name, ...(this.folderId ? { parents: [this.folderId] } : {}) };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
        form.append('file', blob);
        const up = await this.api('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType,size,modifiedTime&supportsAllDrives=true', { method: 'POST', body: form });
        this.show(this.officeUrl(up, type), up.name, win);
      });
    } catch (err) {
      win?.close();
      toast(err.message || String(err));
    }
  },

  // Czy bieżący folder leży na Dysku Google (Chromebook)? Zwraca identyfikator tego folderu na Dysku albo null.
  folderCache: new Map(),
  async driveFolderFor(p) {
    const root = state.roots.find((x) => x.id === p.rootId);
    if (!root || !cwd(p)) return null;
    const names = [root.handle.name, ...p.stack.slice(1).map((x) => x.name)];
    const key = p.rootId + ':' + names.join('/');
    if (this.folderCache.has(key)) return this.folderCache.get(key);
    const qs = (v) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const FOLDER = "mimeType = 'application/vnd.google-apps.folder' and trashed = false";
    const list = async (q, fields = 'id,name') => (await this.api('https://www.googleapis.com/drive/v3/files?pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives' +
      `&fields=files(${fields})&q=` + encodeURIComponent(q), {}, true)).files || [];
    // Szczyt ścieżki: „Mój dysk” albo folder o tej nazwie gdziekolwiek na Dysku
    const tops = /^(root|mój dysk|my drive)$/i.test(names[0]) ? ['root'] : (await list(`name = '${qs(names[0])}' and ${FOLDER}`)).slice(0, 5).map((f) => f.id);
    const found = [];
    for (const t of tops) {
      let id = t;
      for (const n of names.slice(1)) {
        const k = await list(`'${id}' in parents and name = '${qs(n)}' and ${FOLDER}`);
        if (k.length !== 1) { id = null; break; }
        id = k[0].id;
      }
      if (id) found.push(id);
    }
    let res = found.length === 1 ? found[0] : null;
    // Potwierdzenie: zawartość folderu lokalnego musi zgadzać się z zawartością folderu na Dysku
    if (res) {
      const strip = (n) => (isHosted(n) ? n.replace(/\.[^.]+$/, '') : n);
      const remote = new Set((await list(`'${res}' in parents and trashed = false`, 'name')).map((f) => f.name));
      const local = p.entries.map((e) => strip(e.name));
      const hit = local.filter((n) => remote.has(n)).length;
      if (local.length ? hit < Math.ceil(local.length * 0.6) : remote.size > 0) res = null;
    }
    this.folderCache.set(key, res);
    return res;
  },
  // Utwórz na Dysku; gdy zakres drive.file nie pozwala pisać w Twoim folderze – poproś o pełny dostęp i spróbuj ponownie
  async createIn(url, opts, parent) {
    try { return await this.api(url, opts(), parent ? !!this.hasToken('full') && 'full' : false); }
    catch (e) {
      if (!parent || !/permission|insufficient|uprawnie/i.test(e.message)) throw e;
      return this.api(url, opts(), 'full');
    }
  },
  // Po utworzeniu pliku na Dysku Chromebook pokazuje go w folderze po kilku sekundach
  async waitForSync(dir, fname) {
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try { await dir.getFileHandle(fname); await reloadDir(dir, [fname]); return true; } catch { /* jeszcze nie ma */ }
    }
    await reloadDir(dir);
    return false;
  },

  // Znajdź plik Google na Dysku po nazwie (gdy plik lokalny nie zawiera identyfikatora)
  async findByName(base, kind, mtime) {
    const q = `name = '${base.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false` + (GMIME[kind] ? ` and mimeType = '${GMIME[kind]}'` : '');
    const res = await this.api('https://www.googleapis.com/drive/v3/files?pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives' +
      '&fields=files(id,name,mimeType,webViewLink,thumbnailLink,modifiedTime)&q=' + encodeURIComponent(q), {}, true);
    const files = res.files || [];
    if (!files.length) return null;
    // Kilka plików o tej samej nazwie: wybierz ten o najbliższej dacie modyfikacji
    if (mtime) files.sort((a, b) => Math.abs(Date.parse(a.modifiedTime) - mtime) - Math.abs(Date.parse(b.modifiedTime) - mtime));
    return files[0];
  },
  pdfCache: new Map(),
  async exportPdf(id) {
    if (this.pdfCache.has(id)) return this.pdfCache.get(id);
    const r = await this.api(`https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=application/pdf`, {}, true, true);
    const blob = await r.blob();
    this.pdfCache.set(id, blob);
    if (this.pdfCache.size > 15) this.pdfCache.delete(this.pdfCache.keys().next().value);
    return blob;
  },

  async saveShortcut(dir, name, url, suffix) {
    const safe = name.replace(/[\\/:*?"<>|]/g, '_');
    const fname = uniqueName(await namesIn(dir), safe + suffix);
    const html = `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>${esc(name)}</title>` +
      `<meta http-equiv="refresh" content="0; url=${esc(url)}"></head><body>` +
      `<p>Przekierowanie do <a href="${esc(url)}" data-gurl="${esc(url)}">${esc(name)}</a>…</p></body></html>`;
    await writeFile(dir, fname, html);
    await reloadDir(dir, [fname]);
  },

  disconnect() {
    ['gTok', 'gGranted', 'gHint'].forEach((k) => localStorage.removeItem(k));
    if (this.token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(this.token, () => {});
    this.token = null; this.exp = 0; this.scopes = '';
  },
};

function renderGoogleSide() {
  const st = $('#gState');
  st.textContent = Google.connected ? 'połączone' : 'szybki';
  st.classList.toggle('on', Google.connected);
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
    <label for="gWin">Otwieraj pliki Google</label>
    <select id="gWin" class="select">${Object.entries(G_MODES).map(([k, l]) => `<option value="${k}" ${gMode() === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="gOffice" ${localStorage.getItem('officeInGoogle') === '0' ? '' : 'checked'}> Pliki Word, Excel i PowerPoint otwieraj dwuklikiem w Dokumentach Google (bez konwersji)</label>
    <p style="margin-top:10px;font-size:12px">Tworzenie plików wymaga zakresu <code>drive.file</code>. Otwieranie i podgląd Twoich plików z Dysku – zgody na odczyt Dysku (aplikacja poprosi o nią przy pierwszym użyciu).</p>`;
  const r = await ask({ title: 'Połączenie z Google', html, input: false, ok: 'Zapisz' });
  if (!r) return;
  const cid = $('#gCid').value.trim(), fid = $('#gFid').value.trim();
  localStorage.setItem('gWindow', $('#gWin').value);
  localStorage.setItem('officeInGoogle', $('#gOffice').checked ? '1' : '0');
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
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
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
    { label: 'Rysunek Google', icon: gi('gdraw'), run: () => Google.create('drawing') },
    '-',
    { label: 'Prześlij pliki…', icon: icon('file', 20), run: actions.upload, disabled: !has },
  ];
}

// Systemowe udostępnianie (ChromeOS: Udostępnianie w pobliżu, Gmail, OneDrive, Dysk…)
const canShareSel = (sel) => sel.length > 0 && sel.every((e) => !e.isDir && e.file) && !!navigator.canShare?.({ files: sel.map((e) => e.file) });
async function shareSel(sel) {
  try {
    const files = await Promise.all(sel.map((e) => e.handle.getFile()));
    await navigator.share({ files });
  } catch (e) { if (e.name !== 'AbortError') toast('Nie udało się udostępnić: ' + e.message); }
}
function contextItems() {
  const sel = selected();
  const dualOk = state.dual && !!cwd(other());
  if (!sel.length) return [...newMenuItems(), '-', { label: 'Wklej', run: actions.paste, disabled: !state.clip, kbd: 'Ctrl+V' }, { label: 'Zaznacz wszystko', run: actions.selectAll, kbd: 'Ctrl+A' },
    { label: 'Sortuj według…', run: () => { const r = P().files.getBoundingClientRect(); sortMenu(r.left + 40, r.top + 40); } },
    ...(cwd() ? ['-', ...pinItems(P().rootId, P().stack.slice(1).map((s) => s.name), [P(), null])] : [])];
  const one = sel.length === 1 ? sel[0] : null;
  const target = one && Google.targetFor(one);
  return [
    { label: 'Otwórz', run: () => openEntry(one), disabled: !one, kbd: 'Enter' },
    { label: 'Podgląd w oknie', run: () => togglePreviewWindow(true), disabled: !one, kbd: 'Spacja' },
    ...(one && !one.isDir && !isGoogle(one.kind) && !Google.officeTarget(one) ? [{ label: 'Otwórz w nowej karcie', run: () => openInTab(one) }] : []),
    ...(one?.isDir && state.dual ? [{ label: 'Otwórz w drugim panelu', run: () => openInOther(one) }] : []),
    ...(one ? pinItems(P().rootId, [...P().stack.slice(1).map((s) => s.name), one.name], [P(), one.name]) : []),
    ...(one && Google.officeTarget(one) ? [{ label: 'Otwórz w ' + Google.officeApp[Google.officeTarget(one)], icon: icon(one.kind, 20), run: () => Google.openOffice(one) }] : []),
    ...(target ? [{ label: (Google.officeTarget(one) ? 'Konwertuj na ' : 'Otwórz jako ') + Google.types[target].short, icon: icon(target === 'document' ? 'gdoc' : target === 'spreadsheet' ? 'gsheet' : 'gslide', 20), run: () => Google.convert(one) }] : []),
    ...(canShareSel(sel) ? [{ label: 'Udostępnij…', run: () => shareSel(sel) }] : []),
    '-',
    { label: 'Kopiuj', run: actions.copy, kbd: 'Ctrl+C' },
    { label: 'Wytnij', run: actions.cut, kbd: 'Ctrl+X' },
    { label: 'Wklej', run: actions.paste, disabled: !state.clip, kbd: 'Ctrl+V' },
    ...(state.dual ? [
      { label: 'Kopiuj do drugiego panelu', run: actions.copyTo, disabled: !dualOk, kbd: 'F5' },
      { label: 'Przenieś do drugiego panelu', run: actions.moveTo, disabled: !dualOk, kbd: 'F6' },
    ] : []),
    { label: 'Zmień nazwę', run: actions.rename, disabled: !one, kbd: 'F2' },
    ...(sel.some((e) => e.isDir) ? [{ label: 'Kolor folderu…', icon: icon('folder', 20, '', colorOf(P(), sel.find((e) => e.isDir))), run: actions.color }] : []),
    { label: 'Pobierz', run: actions.download, disabled: !sel.some((e) => !e.isDir) },
    '-',
    { label: 'Usuń', run: actions.delete, kbd: 'Delete' },
  ];
}

function openInOther(e) {
  const q = other();
  q.rootId = P().rootId;
  q.stack = [...P().stack, { name: e.name, handle: e.handle }];
  q.filter = ''; q.search.value = ''; q.focus = null;
  loadDir(q, []);
}

/* ============================================================
   Zdarzenia
   ============================================================ */
function selectClick(p, name, ev) {
  setActive(p.i);
  const list = visible(p).map((e) => e.name);
  if (ev.shiftKey && p.anchor && list.includes(p.anchor)) {
    const [a, b] = [list.indexOf(p.anchor), list.indexOf(name)].sort((x, y) => x - y);
    if (!(ev.ctrlKey || ev.metaKey)) p.sel.clear();
    list.slice(a, b + 1).forEach((n) => p.sel.add(n));
  } else if (ev.ctrlKey || ev.metaKey) {
    p.sel.has(name) ? p.sel.delete(name) : p.sel.add(name);
    p.anchor = name;
  } else {
    p.sel = new Set([name]);
    p.anchor = name;
  }
  p.focus = p.sel.has(name) ? name : [...p.sel][0] || null;
  refreshSel(p);
  renderPreview();
}

function clearDropMarks() {
  document.querySelectorAll('.drop-target, .drop-into, .dragover').forEach((el) => el.classList.remove('drop-target', 'drop-into', 'dragover'));
  $('#dropHint').hidden = true;
}

function bindPane(p) {
  const files = p.files;
  p.root.addEventListener('pointerdown', () => setActive(p.i));
  p.root.addEventListener('focusin', () => setActive(p.i));

  files.addEventListener('click', (ev) => {
    const dp = ev.target.closest('[data-deep]');
    if (dp) return openDeep(p, +dp.dataset.deep);
    const pinT = ev.target.closest('[data-pin]');
    if (pinT) return openPin('favs', pinT.dataset.pin, p);
    const hr = ev.target.closest('[data-home-root]');
    if (hr) return openRoot(hr.dataset.homeRoot, p);
    const rc = ev.target.closest('[data-recent]');
    if (rc) { setActive(p.i); return openRecent(+rc.dataset.recent); }
    const sm = ev.target.closest('[data-sortmenu]');
    if (sm) { const r = sm.getBoundingClientRect(); ev.stopPropagation(); return sortMenu(r.left, r.bottom + 4); }
    const wr = ev.target.closest('[data-welcome-root]');
    if (wr) return openRoot(wr.dataset.welcomeRoot, p);
    const w = ev.target.closest('[data-welcome]');
    if (w) return addRoot();
    const s = ev.target.closest('[data-sort]');
    if (s) {
      const k = s.dataset.sort;
      state.sortDir = state.sortKey === k ? -state.sortDir : 1;
      state.sortKey = k;
      localStorage.setItem('sortKey', k); localStorage.setItem('sortDir', state.sortDir);
      return shown().forEach(renderPane);
    }
    const item = ev.target.closest('[data-name]');
    if (item) return selectClick(p, item.dataset.name, ev);
    if (p.sel.size) { p.sel.clear(); p.focus = null; refreshSel(p); renderPreview(); }
  });
  files.addEventListener('dblclick', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (item) openEntry(byName(item.dataset.name, p), p);
  });
  files.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.closest('[data-deep]')) { ev.preventDefault(); ev.stopPropagation(); return ev.target.closest('[data-deep]').click(); }
    if (cwd(p) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    const t = ev.target.closest('[data-pin], [data-home-root], [data-recent], [data-welcome]');
    if (t) { ev.preventDefault(); ev.stopPropagation(); t.click(); }
  });
  files.addEventListener('contextmenu', (ev) => {
    setActive(p.i);
    const pinT = ev.target.closest('[data-pin]');
    if (pinT) { ev.preventDefault(); return pinMenu('favs', pinT.dataset.pin, ev.clientX, ev.clientY); }
    const hr = ev.target.closest('[data-home-root]');
    if (hr) { ev.preventDefault(); return rootMenu(hr.dataset.homeRoot, ev.clientX, ev.clientY); }
    const dp = ev.target.closest('[data-deep]');
    if (dp) {
      ev.preventDefault();
      const i = +dp.dataset.deep;
      return showMenu(ev.clientX, ev.clientY, [{ label: 'Otwórz', run: () => openDeep(p, i) }, { label: 'Pokaż w folderze', run: () => openDeep(p, i, true) }]);
    }
    if (!cwd(p)) return;
    ev.preventDefault();
    const item = ev.target.closest('[data-name]');
    if (item && !p.sel.has(item.dataset.name)) selectClick(p, item.dataset.name, {});
    if (!item && p.sel.size) { p.sel.clear(); refreshSel(p); }
    showMenu(ev.clientX, ev.clientY, contextItems());
  });

  // Długie przytrzymanie na ekranie dotykowym = menu kontekstowe (tryb tabletu)
  let pressTimer;
  files.addEventListener('touchstart', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (!item) return;
    const t = ev.touches[0];
    pressTimer = setTimeout(() => {
      if (!p.sel.has(item.dataset.name)) selectClick(p, item.dataset.name, {});
      showMenu(t.clientX, t.clientY, contextItems());
    }, 550);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach((n) => files.addEventListener(n, () => clearTimeout(pressTimer), { passive: true }));

  // Przeciąganie:
  //  - w obrębie panelu na folder → przeniesienie
  //  - do drugiego panelu → kopiowanie (z Shift → przeniesienie)
  //  - z innej aplikacji → kopiowanie
  // Odśwież migawkę pliku tuż przed ewentualnym przeciąganiem (plik mógł się zmienić na dysku)
  files.addEventListener('pointerdown', (ev) => {
    const e = byName(ev.target.closest('[data-name]')?.dataset.name, p);
    if (e && !e.isDir) e.handle.getFile().then((f) => { e.file = f; }).catch(() => {});
  });
  files.addEventListener('dragstart', (ev) => {
    const item = ev.target.closest('[data-name]');
    if (!item) return;
    if (!p.sel.has(item.dataset.name)) selectClick(p, item.dataset.name, {});
    state.drag = { pane: p, names: [...p.sel] };
    ev.dataTransfer.effectAllowed = 'copyMove';
    ev.dataTransfer.setData('text/plain', state.drag.names.join('\n'));
  });
  files.addEventListener('dragend', () => { state.drag = null; clearDropMarks(); });
  files.addEventListener('dragover', (ev) => {
    if (!cwd(p)) return;
    const d = state.drag;
    const target = ev.target.closest('[data-name]');
    const tEntry = target && byName(target.dataset.name, p);
    const intoFolder = tEntry?.isDir && !(d?.pane === p && d.names.includes(tEntry.name));
    let effect;
    if (!d) effect = 'copy';
    else if (d.pane === p) effect = intoFolder ? 'move' : null;
    else effect = ev.shiftKey ? 'move' : 'copy';
    if (!effect) { ev.dataTransfer.dropEffect = 'none'; return; }
    ev.preventDefault();
    ev.dataTransfer.dropEffect = effect;
    clearDropMarks();
    if (intoFolder) target.classList.add('drop-into');
    else files.classList.add('drop-target');
    const hint = $('#dropHint');
    hint.textContent = `Upuść, aby ${effect === 'move' ? 'przenieść' : 'skopiować'}${intoFolder ? ` do „${tEntry.name}”` : ''}${d && d.pane !== p && effect === 'copy' ? ' (Shift – przenieś)' : ''}`;
    hint.hidden = false;
  });
  files.addEventListener('dragleave', (ev) => { if (!files.contains(ev.relatedTarget)) clearDropMarks(); });
  files.addEventListener('drop', async (ev) => {
    ev.preventDefault();
    clearDropMarks();
    setActive(p.i);
    const here = cwd(p); if (!here) return;
    const tEntry = byName(ev.target.closest('[data-name]')?.dataset.name, p);
    const d = state.drag;
    state.drag = null;

    if (d) {
      const intoFolder = tEntry?.isDir && !(d.pane === p && d.names.includes(tEntry.name));
      if (d.pane === p && !intoFolder) return;
      const dest = intoFolder ? tEntry.handle : here;
      const src = cwd(d.pane);
      const mode = d.pane === p ? 'move' : ev.shiftKey ? 'move' : 'copy';
      const handles = d.names.map((n) => byName(n, d.pane)?.handle).filter(Boolean);
      return busy(mode === 'move' ? 'Przenoszenie' : 'Kopiowanie', async () => {
        const added = await transfer(handles, src, dest, mode);
        await loadDir(p, intoFolder ? undefined : added);
        if (d.pane !== p) await loadDir(d.pane, mode === 'move' ? [] : undefined);
        toast(`${mode === 'move' ? 'Przeniesiono' : 'Skopiowano'}${intoFolder ? ` do „${tEntry.name}”` : ''}: ${added.length}`);
      });
    }
    // Z innej aplikacji: najpierw zbierz uchwyty synchronicznie (lista znika po zdarzeniu)
    const items = [...ev.dataTransfer.items].filter((i) => i.kind === 'file');
    const handlePromises = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null));
    const plainFiles = [...ev.dataTransfer.files];
    const dest = tEntry?.isDir ? tEntry.handle : here;
    await busy('Kopiowanie', async () => {
      const names = await namesIn(dest);
      const added = [];
      const handles = await Promise.all(handlePromises);
      if (handles.length && handles.every(Boolean)) {
        for (const h of handles) { const n = uniqueName(names, h.name); names.add(n); await copyEntry(h, dest, n); added.push(n); }
      } else {
        for (const f of plainFiles) { const n = uniqueName(names, f.name); names.add(n); await writeFile(dest, n, f); added.push(n); }
      }
      await reloadDir(dest, added);
      if (dest !== here) await loadDir(p);
      toast(`Dodano: ${added.length}`);
    });
  });

  p.up.onclick = () => { setActive(p.i); actions.up(p); };
  p.crumbs.onclick = (ev) => {
    if (ev.target.closest('[data-home]')) return goHome(p);
    const b = ev.target.closest('[data-crumb]');
    if (!b) return;
    const i = +b.dataset.crumb;
    if (i === p.stack.length - 1) return;
    const from = p.stack[i + 1].name;
    p.stack = p.stack.slice(0, i + 1);
    loadDir(p, [from]);
  };
  p.crumbs.addEventListener('contextmenu', (ev) => {
    const b = ev.target.closest('[data-crumb="0"]');
    if (!b || !p.rootId) return;
    ev.preventDefault();
    setActive(p.i);
    rootMenu(p.rootId, ev.clientX, ev.clientY);
  });
  p.search.addEventListener('input', () => { p.filter = p.search.value; renderPane(p); startDeep(p); updateUi(); });
}

function bind() {
  panes.forEach(bindPane);

  $('#uploadInput').addEventListener('change', async (ev) => {
    const list = [...ev.target.files];
    ev.target.value = '';
    const dir = cwd();
    if (!list.length || !dir) return;
    await busy('Przesyłanie', async () => {
      const names = await namesIn(dir);
      const added = [];
      for (const f of list) { const n = uniqueName(names, f.name); names.add(n); await writeFile(dir, n, f); added.push(n); }
      await reloadDir(dir, added);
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
    const p = P();
    const e = byName(p.focus, p);
    if (!e) return;
    ({
      open: () => openEntry(e),
      tab: () => openInTab(e),
      edit: () => renderPreview(true),
      save: savePreviewEdit,
      cancel: () => renderPreview(false),
      download: () => { p.sel = new Set([e.name]); refreshSel(p); actions.download(); },
      convert: () => Google.convert(e),
      office: () => Google.openOffice(e),
      gopen: () => openEntry(e),
      window: () => togglePreviewWindow(true),
      gsettings: openSettings,
      gauth: async () => {
        try { await Google.getToken(true); googleResolved.clear(); renderPreview(); shown().forEach(renderPane); syncPreviewWindow(); }
        catch (err) { toast(err.message); }
      },
    })[b.dataset.pv]?.();
  });

  $('#sidebar').addEventListener('click', (ev) => {
    const un = ev.target.closest('[data-unroot]');
    if (un) { ev.stopPropagation(); return removeRoot(un.dataset.unroot); }
    const tt = ev.target.closest('[data-tree-toggle]');
    if (tt) { ev.stopPropagation(); return toggleTree(tt.dataset.treeToggle); }
    const tl = ev.target.closest('[data-tree-load]');
    if (tl) { const { rootId, path } = parseKey(tl.dataset.treeLoad); return loadKids(rootId, path, true).then(renderRoots); }
    const r = ev.target.closest('[data-root]');
    if (r) return openRoot(r.dataset.root);
    const tn = ev.target.closest('[data-tree]');
    if (tn) {
      const { rootId, path } = parseKey(tn.dataset.tree);
      return navigateTo(P(), rootId, path, tree.handles.get(tn.dataset.tree), path.at(-1));
    }
    const up = ev.target.closest('[data-unpin]');
    if (up) { ev.stopPropagation(); return unpin('pins', up.dataset.unpin); }
    const pn = ev.target.closest('[data-pinned]');
    if (pn) return openPin('pins', pn.dataset.pinned);
    if (ev.target.closest('#homeNav')) { $('#sidebar').classList.remove('open'); return goHome(); }
  });
  $('#sidebar').addEventListener('contextmenu', (ev) => {
    const pn = ev.target.closest('[data-pinned]');
    if (pn) { ev.preventDefault(); return pinMenu('pins', pn.dataset.pinned, ev.clientX, ev.clientY); }
    const tn = ev.target.closest('[data-tree]');
    if (!tn) return;
    ev.preventDefault();
    treeMenu(tn.dataset.tree, ev.clientX, ev.clientY);
  });
  $('#themeBtn').onclick = () => {
    const order = ['auto', 'light', 'dark'];
    localStorage.setItem('theme', order[(order.indexOf(themePref()) + 1) % order.length]);
    applyTheme();
    renderThemeBtn();
  };
  $('#sidebar').addEventListener('keydown', (ev) => {
    const r = ev.target.closest('[data-tree], [data-pinned]');
    if (r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); r.click(); }
    // Strzałki w prawo/lewo rozwijają i zwijają gałęzie drzewa
    if (r?.dataset.tree && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) {
      ev.preventDefault();
      const open = tree.open.has(r.dataset.tree);
      if ((ev.key === 'ArrowRight') !== open) toggleTree(r.dataset.tree);
    }
  });
  $('#addRoot').onclick = addRoot;
  $('#settingsBtn').onclick = openSettings;
  $('#newBtn').onclick = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, newMenuItems()); ev.stopPropagation(); };
  $('#menuBtn').onclick = (ev) => { $('#sidebar').classList.toggle('open'); ev.stopPropagation(); };
  $('#viewBtn').onclick = () => { state.view = state.view === 'list' ? 'grid' : 'list'; localStorage.setItem('view', state.view); renderAll(); };
  $('#dualBtn').onclick = toggleDual;
  $('#refreshBtn').onclick = refreshAll;
  $('#sortBtn').onclick = (ev) => { const r = ev.currentTarget.getBoundingClientRect(); ev.stopPropagation(); sortMenu(r.right - 220, r.bottom + 4); };
  $('#previewBtn').onclick = togglePreview;

  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('#menu')) hideMenu();
    if (!ev.target.closest('#sidebar') && !ev.target.closest('#menuBtn')) $('#sidebar').classList.remove('open');
  });
  window.addEventListener('blur', hideMenu);
  window.addEventListener('resize', () => { hideMenu(); updateUi(); });
  document.addEventListener('keydown', onKey);
}

function togglePreview() {
  state.preview = !state.preview;
  localStorage.setItem('preview', state.preview ? '1' : '0');
  renderAll();
  renderPreview();
}

function onKey(ev) {
  if ($('#dlg').open) return;
  const ctrl = ev.ctrlKey || ev.metaKey;
  const k = ev.key;
  const lk = k.toLowerCase();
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
  const p = P();
  if (ev.target.id === 'pvEdit') {
    if (ctrl && lk === 's') { ev.preventDefault(); savePreviewEdit(); }
    if (k === 'Escape') renderPreview(false);
    return;
  }
  // Skróty działające zawsze
  if (ctrl && lk === 'f') { ev.preventDefault(); p.search.focus(); p.search.select(); return; }
  if (ctrl && lk === 'd') { ev.preventDefault(); return toggleDual(); }
  if ((ctrl && lk === 'r' && !ev.shiftKey) || (k === 'F5' && !state.dual)) { ev.preventDefault(); return refreshAll(); }
  if (ctrl && lk === 'p') { ev.preventDefault(); return togglePreview(); }
  if (ctrl && ev.shiftKey && lk === 'n') { ev.preventDefault(); return actions.newFolder(); }
  if (k === 'Tab' && state.dual && !ev.target.matches('input, textarea, button, [contenteditable]') && !ev.altKey && !ctrl) {
    ev.preventDefault();
    setActive(1 - state.active);
    P().files.focus();
    return;
  }
  if (k === 'F5' && state.dual) { ev.preventDefault(); return actions.copyTo(); }
  if (k === 'F6' && state.dual) { ev.preventDefault(); return actions.moveTo(); }

  const inField = ev.target.matches('input, textarea, [contenteditable]');
  if (inField) {
    const pane = panes.find((x) => x.search === ev.target);
    if (pane && k === 'Escape') { ev.target.value = ''; pane.filter = ''; startDeep(pane); renderPane(pane); updateUi(); pane.files.focus(); }
    if (pane && k === 'ArrowDown') { ev.preventDefault(); pane.files.focus(); moveSel(1, false); }
    return;
  }
  if (!cwd(p)) return;
  if (ctrl && lk === 'a') { ev.preventDefault(); return actions.selectAll(); }
  if (ctrl && lk === 'c') return actions.copy();
  if (ctrl && lk === 'x') return actions.cut();
  if (ctrl && lk === 'v') return actions.paste();
  if (k === 'Delete' || (ev.altKey && k === 'Backspace')) { ev.preventDefault(); return actions.delete(); }
  if (k === 'F2' || (ctrl && k === 'Enter')) { ev.preventDefault(); return actions.rename(); }
  if ((ev.altKey && k === 'ArrowUp') || (k === 'Backspace' && !ev.altKey)) { ev.preventDefault(); return actions.up(); }
  if (k === 'Enter') { const [e] = selected(); if (e) { ev.preventDefault(); openEntry(e); } return; }
  if (k === ' ') { ev.preventDefault(); togglePreviewWindow(); return; }
  if (k === 'Escape') { p.sel.clear(); p.focus = null; refreshSel(p); renderPreview(); return; }
  if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowLeft') {
    ev.preventDefault();
    let step = k === 'ArrowDown' || k === 'ArrowRight' ? 1 : -1;
    if (state.view === 'grid' && (k === 'ArrowDown' || k === 'ArrowUp')) {
      const wrap = (p.focus && p.files.querySelector(`[data-name="${CSS.escape(p.focus)}"]`)?.parentElement) || p.files.querySelector('.grid-wrap');
      const cols = wrap ? getComputedStyle(wrap).gridTemplateColumns.split(' ').length : 1;
      step *= cols;
    } else if (state.view === 'list' && (k === 'ArrowLeft' || k === 'ArrowRight')) return;
    return moveSel(step, ev.shiftKey);
  }
  if (k.length === 1 && !ctrl && !ev.altKey) {
    // Skok do pliku po pierwszej literze
    const list = visible(p);
    const start = list.findIndex((e) => p.sel.has(e.name));
    const hit = [...list.slice(start + 1), ...list.slice(0, start + 1)].find((e) => e.name.toLowerCase().startsWith(lk));
    if (hit) selectAndShow(hit.name);
  }
}

function moveSel(step, extend) {
  const p = P();
  const list = visible(p);
  if (!list.length) return;
  const cur = p.focus ? list.findIndex((e) => e.name === p.focus) : -1;
  const next = list[Math.max(0, Math.min(list.length - 1, cur < 0 ? 0 : cur + step))];
  if (extend) { p.sel.add(next.name); p.focus = next.name; refreshSel(p); renderPreview(); }
  else selectAndShow(next.name);
  p.files.querySelector(`[data-name="${CSS.escape(next.name)}"]`)?.scrollIntoView({ block: 'nearest' });
}
function selectAndShow(name) {
  const p = P();
  p.sel = new Set([name]); p.anchor = name; p.focus = name;
  refreshSel(p); renderPreview();
  p.files.querySelector(`[data-name="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'nearest' });
}

/* ============================================================
   Start
   ============================================================ */
async function tryOpen(id, p) {
  const r = state.roots.find((x) => x.id === id);
  if (!r) return false;
  try {
    const perm = r.handle.queryPermission ? await r.handle.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (perm !== 'granted') return false;
    await openRoot(r.id, p);
    return true;
  } catch { return false; }
}

async function init() {
  initTheme(renderThemeBtn);
  Google.restore();
  bind();
  await loadRoots();
  if (state.dual) state.preview = false;
  renderAll();
  renderPreview();
  // Aplikacja zaczyna od ekranu Start (tryb demo – od razu folder testowy)
  if (DEMO && state.roots[0]) {
    await tryOpen(state.roots[0].id, panes[0]);
    if (state.dual) await tryOpen(state.roots[0].id, panes[1]);
  }
  loadOpenTree();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadWorker = !!navigator.serviceWorker.controller; // pierwsza instalacja to nie „nowa wersja”
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // Nowa wersja aplikacji: zaproponuj odświeżenie
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'activated' && hadWorker) {
            toast('Dostępna jest nowa wersja aplikacji', { label: 'Odśwież', run: () => location.reload() });
          }
        });
      });
      reg.update().catch(() => {});
    }).catch(() => {});
  }
}
init();
window.__pliki = { state, panes, actions, Google }; // do diagnostyki w konsoli
