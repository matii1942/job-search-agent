// Boletines oficiales municipales de la Provincia de Buenos Aires (SIBOM, sibom.slyt.gba.gob.ar).
// Los municipios publican ahí sus decretos, incluidos los llamados a concurso del hospital municipal.
// Por cada municipio se leen los últimos boletines (en PDF) y se buscan llamados que mencionen la palabra clave.
import { createHash } from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { HEADERS, oferta } from '../util.js';
import { extraerLlamados } from './concursos.js';

const BASE = 'https://sibom.slyt.gba.gob.ar';
// Solo llamados de verdad (no designaciones ni bajas, que también nombran cargos)
export const LLAMADO_BOLETIN = /ll[aá]m[ae]se a (concurso|selecci)|convoca(toria)? (a|para) (concurso|selecci|cubrir)|concurso (p[uú]blico|abierto|cerrado|de antecedentes)|selecci[oó]n de (personal|aspirantes)|inscripci[oó]n (de|para) aspirantes/i;

export function idsDeBoletines(html) {
  // La página del municipio enlaza cada boletín con un botón (<form action="/bulletins/123">), no con <a href>
  const ids = new Set();
  for (const m of String(html).matchAll(/\/bulletins\/(\d+)(?=["'?#])/g)) ids.add(Number(m[1]));
  return [...ids].sort((a, b) => b - a);
}

async function traer(url, tipo = 'text') {
  const r = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return tipo === 'bytes' ? new Uint8Array(await r.arrayBuffer()) : r.text();
}

export async function textoDePdf(bytes) {
  const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
  return String(text || '');
}

// municipios: [{ nombre, ciudad }]  (ciudad = número de municipio en SIBOM)
// memoria: objeto que se guarda entre corridas, para no volver a leer boletines ya revisados
export async function boletinesMunicipales(municipios, { claveRe, log, memoria = {}, cuantos = 2 } = {}) {
  const vistos = new Set(memoria.boletinesVistos || []);
  const salida = [];
  for (const m of municipios) {
    let ids;
    try {
      ids = idsDeBoletines(await traer(`${BASE}/cities/${m.ciudad}`)).slice(0, cuantos);
    } catch (e) {
      log?.(`    ${m.nombre}: ERROR ${e.message}`);
      continue;
    }
    if (!ids.length) { log?.(`    ${m.nombre}: sin boletines publicados`); continue; }
    let encontrados = 0;
    for (const id of ids.filter((x) => !vistos.has(x))) {
      try {
        const texto = await textoDePdf(await traer(`${BASE}/bulletins/${id}.pdf`, 'bytes'));
        const url = `${BASE}/bulletins/${id}`;
        for (const ll of extraerLlamados(texto, [], url, true, claveRe, LLAMADO_BOLETIN)) {
          const clave = createHash('sha1').update(`${id}:${ll.clave}`).digest('hex').slice(0, 12);
          salida.push(oferta('pagina', `Municipio de ${m.nombre}`, clave, ll.titulo, `${m.nombre} (Provincia de Buenos Aires)`, url,
            `Boletín Oficial Municipal de ${m.nombre}.\n${ll.descripcion}`, { remoto: false, extra: { tipo: 'boletín oficial municipal' } }));
          encontrados += 1;
        }
        vistos.add(id);
      } catch (e) {
        log?.(`    ${m.nombre}, boletín ${id}: ERROR ${e.message}`);
      }
    }
    log?.(`    ${m.nombre}: ${encontrados} llamados en boletines nuevos`);
  }
  memoria.boletinesVistos = [...vistos].sort((a, b) => b - a).slice(0, 300);
  return salida;
}
