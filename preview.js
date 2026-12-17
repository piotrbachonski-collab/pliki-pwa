// Okno podglądu (otwierane spacją). Dane przychodzą z głównego okna przez postMessage.
import { $, esc, KIND, extOf, kindOf, isText, isOffice, isGoogle, icon, fmtSize, initTheme, googleInfo } from './common.js';
import { officeContent } from './office.js';
import { officeHtml } from './thumbs.js';

initTheme();
let url = null, seq = 0, current = null;
// Tryb „Otwórz za pomocą → Pliki”: pliki przychodzą z systemu, nie z głównego okna
const launch = { files: [], index: 0 };
const send = (msg) => {
  if (launch.files.length) { if (msg.type === 'nav') showLaunched(launch.index + msg.step); return; }
  window.opener?.postMessage(msg, location.origin);
};

async function showLaunched(i) {
  const n = launch.files.length;
  if (!n) return;
  launch.index = (i + n) % n;
  const h = launch.files[launch.index];
  let file = null;
  try { file = await h.getFile(); } catch { /* brak dostępu */ }
  const kind = kindOf(h.name);
  const d = { type: 'show', name: h.name, kind, isDir: false, size: file?.size, mtime: file?.lastModified, file, index: launch.index, total: n };
  if (isGoogle(kind)) d.g = await googleInfo(file, h.name, kind);
  show(d);
}

if ('launchQueue' in window) {
  window.launchQueue.setConsumer((params) => {
    if (!params.files?.length) return;
    launch.files = [...params.files];
    document.body.classList.add('launched');
    showLaunched(0);
  });
}

addEventListener('message', (ev) => {
  if (ev.origin !== location.origin || ev.source !== window.opener) return;
  if (ev.data?.type === 'show') show(ev.data);
});
if (window.opener) send({ type: 'ready' });
else if (!new URLSearchParams(location.search).has('launch')) location.replace('./');

async function show(d) {
  const my = ++seq;
  current = d;
  if (url) { URL.revokeObjectURL(url); url = null; }
  document.title = d.name + ' – podgląd';
  $('#qvIcon').innerHTML = icon(d.kind, 24, '', d.color);
  $('#qvName').textContent = d.name;
  $('#qvMeta').textContent = [KIND[d.kind]?.t, d.isDir ? `${d.count ?? 0} elem.` : (isGoogle(d.kind) ? '' : fmtSize(d.size))].filter(Boolean).join(' · ');
  $('#qvPos').textContent = d.total > 1 ? `${d.index + 1} / ${d.total}` : '';
  const body = $('#qvBody');
  const actions = [];
  let html = '';
  const f = d.file;
  if (d.isDir) {
    html = `<div class="qv-center">${icon('folder', 120, '', d.color)}<p>Folder · ${d.count ?? 0} elem.</p></div>`;
  } else if (isGoogle(d.kind)) {
    const g = d.g || {};
    if (g.found) actions.push(`<a class="btn primary" href="${esc(g.url)}" target="_blank" rel="noopener">Otwórz w Google</a>`);
    if (d.gpdf) {
      url = URL.createObjectURL(d.gpdf);
      html = `<iframe class="qv-frame" src="${url}" title="Podgląd"></iframe>`;
    } else if (d.ghint && !g.previewUrl) {
      html = `<div class="qv-center">${icon(d.kind, 120)}<p>${esc(d.ghint)}</p><p>Użyj przycisku w panelu podglądu głównego okna.</p></div>`;
    } else html = g.previewUrl
      ? `<iframe class="qv-frame" src="${esc(g.previewUrl)}" title="Podgląd pliku Google" allow="fullscreen"></iframe>
         <p class="qv-note">Nie widzisz podglądu? Zaloguj się w Chrome na konto Google, do którego należy plik, albo kliknij „Otwórz w Google”.</p>`
      : `<div class="qv-center">${icon(d.kind, 120)}<p>${g.found ? 'Ten plik Google otworzysz w przeglądarce.' : 'Nie udało się odczytać adresu pliku – wyszukaj go na Dysku.'}</p></div>`;
  } else if (f) {
    url = URL.createObjectURL(f);
    actions.push(`<a class="btn" href="${url}" target="_blank">Otwórz w nowej karcie</a>`);
    if (d.kind === 'image') html = `<img class="qv-media" src="${url}" alt="">`;
    else if (d.kind === 'video') html = `<video class="qv-media" src="${url}" controls autoplay></video>`;
    else if (d.kind === 'audio') html = `<div class="qv-center">${icon('audio', 120)}<audio src="${url}" controls autoplay></audio></div>`;
    else if (d.kind === 'pdf') html = `<iframe class="qv-frame" src="${url}" title="PDF"></iframe>`;
    else if (isOffice(d.name)) {
      body.innerHTML = `<div class="empty">Wczytywanie…</div>`;
      const c = await officeContent(f, extOf(d.name), true);
      if (my !== seq) return;
      html = officeHtml(c, true) || noPreview(d);
    } else if (isText({ kind: d.kind, name: d.name, type: f.type }) && f.size < 5e6) {
      const text = await f.text();
      if (my !== seq) return;
      html = `<pre class="qv-text">${esc(text)}</pre>`;
    } else html = noPreview(d);
  } else html = noPreview(d);
  if (my !== seq) return;
  if (launch.files.length) actions.push('<a class="btn" href="./" target="_blank">Otwórz menedżer Pliki</a>');
  $('#qvActions').innerHTML = actions.join('');
  body.innerHTML = html;
  body.scrollTop = 0;
}

const noPreview = (d) => `<div class="qv-center">${icon(d.kind, 120)}<p>Brak podglądu dla tego typu pliku.</p></div>`;

// Pliki Google: osobne okno zamiast karty (ustawienie z „Połączenia z Google”)
$('#qvActions').addEventListener('click', (ev) => {
  const a = ev.target.closest('a[href^="https://"]');
  const mode = localStorage.getItem('gWindow');
  if (!a || !(mode === '1' || mode === 'window')) return; // w trybie aplikacji/karty – zwykły link
  ev.preventDefault();
  window.open(a.href, '_blank', 'popup,width=1280,height=880');
});
$('#qvPrev').onclick = () => send({ type: 'nav', step: -1 });
$('#qvNext').onclick = () => send({ type: 'nav', step: 1 });
$('#qvClose').onclick = () => close();
addEventListener('keydown', (ev) => {
  if (ev.target.matches('input, textarea')) return;
  if (ev.key === ' ' || ev.key === 'Escape') { ev.preventDefault(); close(); }
  else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); send({ type: 'nav', step: 1 }); }
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); send({ type: 'nav', step: -1 }); }
});
// Zamknij podgląd razem z głównym oknem (nie dotyczy plików otwartych z systemu)
const hadOpener = !!window.opener;
setInterval(() => { if (hadOpener && (!window.opener || window.opener.closed)) close(); }, 2000);
