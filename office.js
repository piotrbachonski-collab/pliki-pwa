// Odczyt treści plików Office (docx, xlsx, pptx) i OpenDocument (odt) bez zewnętrznych bibliotek.
// Pliki te są archiwami ZIP z plikami XML – czytamy je i rozpakowujemy przez DecompressionStream.

const MAX = 40e6;

async function readZip(file) {
  const buf = await file.arrayBuffer();
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('To nie jest archiwum ZIP');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = new Map();
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    entries.set(name, { method, csize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    async text(name) {
      const e = entries.get(name);
      if (!e) return null;
      const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
      const data = new Uint8Array(buf, start, e.csize);
      if (e.method === 0) return dec.decode(data);
      if (e.method !== 8) return null;
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    },
  };
}

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');

function docxParas(xml, limit) {
  const out = [];
  for (const p of xml.split(/<\/w:p>/)) {
    const texts = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map((m) => (m[1] !== undefined ? m[1] : m[0] === '<w:tab/>' ? '\t' : '\n'));
    const text = decode(texts.join(''));
    const style = (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    const h = /heading|nagł|title|tytu/i.test(style) ? (/title|tytu|1$/i.test(style) ? 1 : 2) : 0;
    if (text.trim() || out.length) out.push({ text, h });
    if (out.length >= limit) break;
  }
  return out;
}

function odtParas(xml, limit) {
  const out = [];
  for (const m of xml.matchAll(/<text:(p|h)\b[^>]*>([\s\S]*?)<\/text:\1>/g)) {
    const text = decode(m[2].replace(/<text:tab\/>/g, '\t').replace(/<text:line-break\/>/g, '\n').replace(/<[^>]+>/g, ''));
    if (text.trim() || out.length) out.push({ text, h: m[1] === 'h' ? 2 : 0 });
    if (out.length >= limit) break;
  }
  return out;
}

const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

async function xlsxRows(zip, maxRows, maxCols) {
  const ssXml = (await zip.text('xl/sharedStrings.xml')) || '';
  const shared = [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join('')));
  const sheetName = zip.names.find((n) => n === 'xl/worksheets/sheet1.xml') || zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  const xml = sheetName ? await zip.text(sheetName) : '';
  const rows = [];
  for (const r of xml.matchAll(/<row\b[^>]*?(?:r="(\d+)")?[^>]*>([\s\S]*?)<\/row>/g)) {
    const ri = (r[1] ? +r[1] : rows.length + 1) - 1;
    if (ri >= maxRows) break;
    const row = rows[ri] = rows[ri] || [];
    for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1];
      const ci = ref ? colIndex(ref) : row.length;
      if (ci >= maxCols) continue;
      const t = (attrs.match(/t="(\w+)"/) || [])[1];
      const v = ((c[2] || '').match(/<v>([^<]*)<\/v>/) || [])[1];
      let val = '';
      if (t === 's' && v != null) val = shared[+v] ?? '';
      else if (t === 'inlineStr') val = decode([...(c[2] || '').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(''));
      else if (v != null) val = decode(v);
      if (/^-?\d+\.\d{5,}$/.test(val)) val = String(+(+val).toFixed(4));
      row[ci] = val;
    }
  }
  const width = Math.min(maxCols, Math.max(0, ...rows.map((r) => (r ? r.length : 0))));
  return Array.from({ length: rows.length }, (_, i) => Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? ''));
}

async function pptxSlides(zip, maxSlides) {
  const names = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1]).slice(0, maxSlides);
  const slides = [];
  for (const n of names) {
    const xml = await zip.text(n);
    const lines = xml.split(/<\/a:p>/).map((p) => decode([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(''))).filter((t) => t.trim());
    slides.push(lines);
  }
  return slides;
}

// full=false – mało treści (na miniatury), full=true – do okna podglądu
export async function officeContent(file, ext, full = false) {
  if (!file || file.size > MAX) return null;
  try {
    const zip = await readZip(file);
    if (ext === 'docx') return { type: 'doc', paras: docxParas((await zip.text('word/document.xml')) || '', full ? 2000 : 25) };
    if (ext === 'odt') return { type: 'doc', paras: odtParas((await zip.text('content.xml')) || '', full ? 2000 : 25) };
    if (ext === 'xlsx') return { type: 'sheet', rows: await xlsxRows(zip, full ? 200 : 12, full ? 26 : 6) };
    if (ext === 'pptx') return { type: 'slides', slides: await pptxSlides(zip, full ? 200 : 1) };
  } catch (e) { console.warn('Nie udało się odczytać pliku Office', e); }
  return null;
}
