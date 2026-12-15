// Leer el CV (PDF) y armar el perfil que usa cada rubro.
import { readFileSync } from 'node:fs';
import { extractText, getDocumentProxy } from 'unpdf';
import { rubro } from './agente.js';
import { jsonDeRespuesta } from './util.js';
import { rellenar } from './postular.js';

export async function textoPdf(ruta) {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(ruta)));
  const { text } = await extractText(pdf, { mergePages: true });
  return String(text || '').trim();
}

// Idioma de un CV por sus palabras mas comunes: 'es' o 'en'
const PAL_ES = /\b(de|la|el|los|las|que|en|con|para|por|una?|experiencia|años|desarrollo|gestión|conocimientos|habilidades|educación|idiomas|actualidad)\b/gi;
const PAL_EN = /\b(the|and|of|to|in|with|for|an?|experience|years|development|management|skills|education|languages|present|developed|worked)\b/gi;
export function detectarIdioma(texto) {
  const t = String(texto || '').slice(0, 20000);
  return (t.match(PAL_EN) || []).length > (t.match(PAL_ES) || []).length ? 'en' : 'es';
}

const PROMPT_SUGERIR = `Leé este CV y respondé SOLO un JSON valido:
{"nombre": str, "carrera": una de {carreras}, "carrera_otra": str (solo si carrera es "otro": el nombre de su carrera),
 "puestos": [hasta 6 puestos concretos a los que esta persona deberia postularse, en castellano, cortos]}

CV:
{cv}`;

export async function sugerir(ia, cvTexto, carreras = []) {
  const lista = carreras.map((c) => `"${c.motor}" (${c.nombre})`).join(', ');
  return jsonDeRespuesta(await ia.preguntar(rellenar(PROMPT_SUGERIR, { cv: cvTexto.slice(0, 12000), carreras: lista }), 2000));
}

const PROMPT_PERFIL = `Armá el perfil de búsqueda laboral de esta persona, con EXACTAMENTE la misma estructura (mismas claves)
que el EJEMPLO. Usá solo datos reales del CV: no inventes experiencia, proyectos, títulos ni links.
Si un dato no está en el CV, dejalo vacío ("" o []). Respetá las preferencias que te paso en "target".
Puestos que busca: {puestos}
Preferencias: {preferencias}

EJEMPLO (solo para la estructura; sus datos son ficticios):
{ejemplo}

CV:
{cv}

Respondé SOLO el JSON.`;

export async function generar(ia, motor, { cvTexto, cvArchivo, puestos = [], nombre = '', preferencias = {} }) {
  const p = jsonDeRespuesta(await ia.preguntar(rellenar(PROMPT_PERFIL, {
    puestos: puestos.join(', ') || '(los del CV)', preferencias: JSON.stringify(preferencias),
    ejemplo: JSON.stringify(rubro(motor).PERFIL_EJEMPLO, null, 1), cv: cvTexto.slice(0, 15000),
  }), 8000));
  delete p._comment;
  p.identity = { ...(p.identity || {}), cv_files: { es: cvArchivo, en: cvArchivo } };
  if (nombre) p.identity.name = nombre;
  return p;
}
