// Concursos publicos de salud: hospitales de la Ciudad (CAPE) y paginas extra (Provincia, municipios).
// Cada llamado tiene un id estable (numero de disposicion o hash del texto): se avisa una sola vez.
import { createHash } from 'node:crypto';
import { getTexto, htmlATexto, oferta } from '../util.js';

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (agente personal de busqueda de empleo)' };
const ENF = /enfermer/i;
const LLAMADO = /ll[aá]m(?:ese|ado)|selecci[oó]n|concurso|convoca|cobertura|vacante|cargo/i;
const CANTIDAD = /\(\s*\d+\s*\)|\bcargos?\b|\bvacantes?\b|\bpuestos?\b/i;
const FECHA = /(?<!\d)\d{1,2}\/\d{1,2}\/\d{4}(?!\d)|(?<!\d)\d{1,2}\s+de\s+[a-záéíóú]+\s+(?:de|del|al)\s+\d{4}/i;
const DISPOSICION = /(?:DI|Disposici[oó]n\s*N?[°º]?)\s*-?\s*(\d{4}-\d+-GCABA-[A-Z]+)/i;

async function pagina(url) {
  let html;
  for (let intento = 0; intento < 2; intento += 1) {
    try {
      html = await getTexto(url, { headers: HEADERS, timeout: 60000 });
      break;
    } catch (e) {
      if (intento || e.name !== 'TimeoutError') throw e;
    }
  }
  return htmlATexto(html);
}

function lineasConOffset(texto) {
  const salida = [];
  let pos = 0;
  for (const l of texto.split('\n')) {
    if (l.trim()) salida.push([l.trim(), pos]);
    pos += l.length + 1;
  }
  return salida;
}

// Devuelve [{clave, titulo, descripcion, pdfs}] por cada llamado que menciona la palabra clave (por defecto, enfermeria).
export function extraerLlamados(texto, links, baseUrl, exigeLlamado = true, claveRe = ENF, llamadoRe = LLAMADO) {
  const lineas = lineasConOffset(texto);
  const crudas = lineas.map(([l], i) => i).filter((i) => {
    const l = lineas[i][0];
    return claveRe.test(l) && (llamadoRe.test(l) || !exigeLlamado) && l.length > 25;
  });
  // titulo + subtitulo del mismo llamado (2 lineas seguidas o casi) = un solo llamado
  const marcas = [];
  for (const i of crudas) {
    const previo = marcas.length ? lineas[marcas.at(-1)][0] : '';
    if (marcas.length && i - marcas.at(-1) <= 2 && !CANTIDAD.test(previo)) continue;
    marcas.push(i);
  }
  return marcas.map((i, n) => {
    const ini = Math.max(0, i - 10, n ? marcas[n - 1] + 1 : 0);
    const fin = Math.min(lineas.length, i + 9, n + 1 < marcas.length ? marcas[n + 1] : lineas.length);
    const ventana = lineas.slice(ini, fin);
    let desc = ventana.map(([l]) => l).join('\n');
    // fechas compartidas: a veces el periodo de inscripcion esta arriba o abajo de varios llamados juntos
    if (!FECHA.test(desc)) {
      const cerca = lineas.slice(Math.max(0, i - 15), Math.min(lineas.length, i + 12)).map(([l]) => l).filter((l) => FECHA.test(l));
      if (cerca.length) desc += `\nFechas publicadas cerca de este llamado: ${cerca.slice(0, 4).join(' | ')}`;
    }
    const c0 = ventana[0][1];
    const c1 = ventana.at(-1)[1] + ventana.at(-1)[0].length + 200;
    const pdfs = [...new Set(links
      .filter(({ href, pos }) => href && href.toLowerCase().split('?')[0].endsWith('.pdf') && pos >= c0 && pos <= c1)
      .map(({ href }) => new URL(href, baseUrl).href))].slice(0, 4);
    const m = desc.match(DISPOSICION);
    const clave = m ? m[1].toUpperCase()
      : createHash('sha1').update(lineas[i][0].toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '')).digest('hex').slice(0, 12);
    return { clave, titulo: lineas[i][0].slice(0, 160), descripcion: desc.slice(0, 5000), pdfs };
  });
}

export async function concursosGcaba(indiceUrl, { log, claveRe = ENF } = {}) {
  const { texto, links } = await pagina(indiceUrl);
  const paginas = new Map();
  for (const { href, pos } of links) {
    if (href && /\/node\/\d+/.test(href)) {
      const url = new URL(href, indiceUrl).href;
      const previo = texto.slice(0, pos).split('\n').map((l) => l.trim())
        .filter((l) => l && !l.toLowerCase().includes('datos del concurso'));
      if (!paginas.has(url)) paginas.set(url, previo.length ? previo.at(-1).slice(0, 80) : 'Hospital GCBA');
    }
  }
  log?.(`    índice CAPE: ${paginas.size} hospitales/efectores`);
  const salida = [];
  for (const [url, nombre] of paginas) {
    let p;
    try {
      p = await pagina(url);
    } catch (e) {
      log?.(`    ${nombre}: ERROR ${e.message}`);
      continue;
    }
    for (const ll of extraerLlamados(p.texto, p.links, url, true, claveRe)) {
      salida.push(oferta('concurso-gcaba', nombre, ll.clave, ll.titulo, `CABA - ${nombre}`, url,
        ll.descripcion + (ll.pdfs.length ? `\nDocumentos: ${ll.pdfs.join(' ')}` : ''),
        { remoto: false, extra: { tipo: 'concurso publico GCABA', pdfs: ll.pdfs } }));
    }
  }
  return salida;
}

export { ENF };

export async function paginasExtra(paginas, { log, claveRe = ENF, exigeLlamado = false, tipo = 'pagina monitoreada' } = {}) {
  const salida = [];
  for (const pg of paginas) {
    let p;
    try {
      p = await pagina(pg.url);
    } catch (e) {
      log?.(`    ${pg.nombre}: ERROR ${e.message}`);
      continue;
    }
    const llamados = extraerLlamados(p.texto, p.links, pg.url, exigeLlamado, claveRe);
    log?.(`    ${pg.nombre}: ${llamados.length} llamados encontrados`);
    for (const ll of llamados) {
      salida.push(oferta('pagina', pg.nombre, ll.clave, ll.titulo, pg.ubicacion || '', pg.url,
        ll.descripcion + (ll.pdfs.length ? `\nDocumentos: ${ll.pdfs.join(' ')}` : ''),
        { remoto: false, extra: { tipo, pdfs: ll.pdfs } }));
    }
  }
  return salida;
}
