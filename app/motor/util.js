// Utilidades compartidas por todas las fuentes y rubros.
import { Parser } from 'htmlparser2';
import { decodeHTML } from 'entities';

export const HEADERS = { 'User-Agent': 'job-search-agent/0.1 (personal use)' };

export function limpiarHtml(texto) {
  const sinTags = decodeHTML(String(texto ?? '')).replace(/<[^>]+>/g, ' ');
  return sinTags.replace(/\s+/g, ' ').trim();
}

export function oferta(fuente, empresa, id, titulo, ubicacion, url, descripcion, { remoto = null, extra = {} } = {}) {
  return {
    id: `${fuente}:${empresa}:${id}`,
    fuente,
    empresa,
    titulo: titulo || '',
    ubicacion: ubicacion || '',
    url: url || '',
    descripcion: limpiarHtml(descripcion).slice(0, 8000),
    remoto,
    extra: extra || {},
  };
}

// Igual que _norm en Python: sin tildes, minusculas, solo letras/numeros/puntos.
export function norm(t) {
  return String(t ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x00-\x7f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
}

export async function getJson(url, params = {}, { timeout = 20000 } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} (${u.host})`);
  return r.json();
}

export async function getTexto(url, { timeout = 20000, headers = HEADERS } = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} (${new URL(url).host})`);
  return r.text();
}

const BLOQUE = new Set(['br', 'p', 'div', 'tr', 'td', 'li', 'table', 'h1', 'h2', 'h3']);
const SALTEAR = new Set(['style', 'script', 'head']);

// Convierte HTML a texto y recuerda donde aparece cada link: [{href, texto, pos}].
export function htmlATexto(html) {
  let texto = '';
  const links = [];
  let skip = 0;
  let href = null;
  let ini = 0;
  const p = new Parser({
    onopentag(tag, attrs) {
      if (SALTEAR.has(tag)) skip += 1;
      if (BLOQUE.has(tag)) texto += '\n';
      if (tag === 'a') { href = attrs.href || ''; ini = texto.length; }
    },
    onclosetag(tag) {
      if (SALTEAR.has(tag)) skip = Math.max(0, skip - 1);
      if (tag === 'a' && href !== null) {
        links.push({ href, texto: texto.slice(ini).trim(), pos: ini });
        href = null;
      }
    },
    ontext(data) { if (!skip) texto += data; },
  }, { decodeEntities: true, lowerCaseTags: true });
  p.write(html || '');
  p.end();
  return { texto, links };
}

export const hoyISO = () => new Date().toLocaleDateString('sv-SE');
export const ahoraISO = () => new Date().toLocaleString('sv-SE').replace(' ', 'T');

// Ultima fecha escrita en el texto (dd/mm/aaaa o "16 de diciembre de 2026"), como 'AAAA-MM-DD', o null.
const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

function fechaValida(y, m, d) {
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return f.toISOString().slice(0, 10);
}

export function ultimaFecha(texto) {
  const fechas = [];
  for (const m of String(texto || '').matchAll(/(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/g)) {
    const f = fechaValida(+m[3], +m[2], +m[1]);
    if (f) fechas.push(f);
  }
  for (const m of String(texto || '').matchAll(/(?<!\d)(\d{1,2})\s+de\s+([a-zA-ZáéíóúÁÉÍÓÚ]+)\s+(?:de|del|al)\s+(\d{4})/g)) {
    const mes = MESES[norm(m[2])];
    if (mes) {
      const f = fechaValida(+m[3], mes, +m[1]);
      if (f) fechas.push(f);
    }
  }
  return fechas.length ? fechas.sort().at(-1) : null;
}

export function jsonDeRespuesta(texto) {
  const m = String(texto || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('la IA no devolvió un JSON');
  return JSON.parse(m[0]);
}
