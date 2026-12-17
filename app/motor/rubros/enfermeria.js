// Rubro enfermeria: concursos publicos, paginas de hospitales y alertas por mail.
import { readFileSync } from 'node:fs';
import { concursosGcaba, ENF, paginasExtra } from '../fuentes/concursos.js';
import { boletinesMunicipales } from '../fuentes/boletines.js';
import { hoyISO, ultimaFecha } from '../util.js';

const leer = (f) => JSON.parse(readFileSync(new URL(`./enfermeria/${f}`, import.meta.url), 'utf8'));
export const EMPRESAS = leer('empresas.json');
export const CONSULTORAS = leer('consultoras.json');
export const PERFIL_EJEMPLO = leer('perfil.example.json');

const ENF_RE = /enfermer|nurse|nursing|terapia intensiva|\buti\b|\buci\b|unidad coronaria|cuidados cr[ií]ticos|areas? cerradas?/i;
const AUXILIAR = /ayudante|auxiliar|asistente geri|cuidador|acompa[nñ]ante/i;
const LIC_EXCLUYENTE = /licenciad[oa]s?\s+en\s+enfermer[ií]a[^.\n]{0,120}excluyente|licenciatura[^.\n]{0,120}excluyente|excluyente[^.\n]{0,40}licenciatura/i;
const ACEPTA_PROFESIONAL = /enfermer[oa]s?(?:\/as?)?\s+profesional/i;
const PROVINCIAS_LEJOS = new RegExp(
  '(?<![\\p{L}\\p{N}_])(c[oó]rdoba|rosario|santa fe|mendoza|tucum[aá]n|neuqu[eé]n|salta|jujuy|chubut|mar del plata|bah[ií]a blanca|'
  + 'r[ií]o negro|misiones|corrientes|entre r[ií]os|san juan|san luis|santa cruz|tierra del fuego|la pampa|'
  + 'catamarca|la rioja|santiago del estero|formosa|chaco|bariloche|ushuaia)(?![\\p{L}\\p{N}_])', 'iu');

const aDMY = (iso) => iso.split('-').reverse().join('/');

export function crearPrefiltro(perfil) {
  const tieneLic = Boolean(perfil?.identity?.tiene_licenciatura);
  return function prefiltro(o) {
    const t = o.titulo;
    const d = o.descripcion;
    const u = o.ubicacion || '';
    const esConcurso = o.fuente === 'concurso-gcaba' || o.fuente === 'pagina';
    if (!(ENF_RE.test(t) || (esConcurso && ENF_RE.test(d)))) return [false, 'no es de enfermeria'];
    if (AUXILIAR.test(t) && !/enfermer[oa]s?\s+profesional|licenciad/i.test(t)) return [false, 'puesto de auxiliar/ayudante/cuidador'];
    if (!tieneLic && LIC_EXCLUYENTE.test(d) && !ACEPTA_PROFESIONAL.test(`${t} ${d}`)) {
      return [false, 'exige Licenciatura en Enfermeria (excluyente)'];
    }
    if (PROVINCIAS_LEJOS.test(`${u} ${t}`)) return [false, `fuera de AMBA (${u.slice(0, 40)})`];
    if (!tieneLic && esConcurso && /licenciad/i.test(t)
      && !/enfermer[oa](?:\/[oa])?s?(?:\/as)?\s+(?:profesional|o\s|y\/o)/i.test(t)) {
      return [false, 'concurso solo para Licenciados en Enfermeria'];
    }
    if (esConcurso) {
      const f = ultimaFecha(d);
      if (f && f < hoyISO()) return [false, `inscripcion cerrada (${aDMY(f)})`];
    }
    if (o.fuente.startsWith('mail-')) return [true, 'alerta por mail (descripcion parcial)'];
    return [true, esConcurso ? 'concurso publico' : 'enfermeria'];
  };
}

export const CLAVE = ENF;
// Lo que la app no puede revisar sola: se muestra en Ajustes > Fuentes
export const NO_CUBRE = 'Los hospitales municipales de Almirante Brown, Lomas de Zamora y Esteban Echeverría no publican sus llamados online '
  + '(ni en el Boletín Oficial Municipal): conviene crear alertas de "enfermero" en Bumeran, ZonaJobs, LinkedIn e Indeed con esas '
  + 'localidades, que la app lee desde tu Gmail, y consultar en Recursos Humanos de cada hospital.';

export function fuentes({ log, memoria } = {}) {
  const f = [];
  const cg = EMPRESAS.concursos_gcaba || {};
  if (cg.activo) f.push(['Hospitales de la Ciudad de Buenos Aires (CAPE)', () => concursosGcaba(cg.indice, { log })]);
  for (const p of EMPRESAS.paginas_extra || []) f.push([p.nombre, () => paginasExtra([p], { log })]);
  const muni = EMPRESAS.boletines_municipales || [];
  if (muni.length) {
    f.push([`Boletines oficiales municipales (${muni.map((m) => m.nombre).join(', ')})`,
      () => boletinesMunicipales(muni, { claveRe: ENF, log, memoria })]);
  }
  return f;
}

export const CAMPOS_PERFIL = ['identity', 'target', 'skills', 'experience', 'differentiators'];

export const PROMPT = `Sos un jefe de enfermeria evaluando si a este enfermero le conviene postularse a esta oferta.
Hoy es {hoy}.

PERFIL DEL CANDIDATO (JSON):
{perfil}

OFERTA:
Institucion: {empresa}
Puesto: {titulo}
Ubicacion: {ubicacion}
Datos extra: {extra}
Descripcion:
{descripcion}

Reglas generales:
- Puntua de 0 a 100 que tan buena oportunidad es PARA ESTE candidato.
- Titulo: comparalo con "identity.titulo" y "target.titulo_requerido_ok". Si la oferta exige un titulo que no tiene
  (por ejemplo Licenciatura excluyente): puntaje maximo 10 y "requiere_licenciatura": true.
- Area: las de "target.roles" y "skills.areas" suman mucho; otras areas suman menos, pero no las descartes.
- Zona: usa "target.zona" (preferida / aceptable / lejos).
- Contrato: usa "target.contrato" (preferido / aceptable).
- Concursos publicos: son muy buenos (estabilidad). Si la fecha de cierre de inscripcion ya paso respecto de hoy: puntaje 0
  y "alertas": ["inscripcion cerrada"]. Si cierra en 3 dias o menos, avisalo en alertas.
- Si la descripcion es parcial (alerta por mail), puntua con lo que hay sin castigar la falta de datos.
- No inventes experiencia.

Reglas propias de este candidato (de su perfil):
{reglas_perfil}

Responde SOLO un JSON valido, sin texto extra:
{"puntaje": int, "zona": str, "contrato": "dependencia"|"concurso publico"|"monotributo"|"eventual"|"desconocido",
 "turno": str, "area": str, "requiere_licenciatura": bool,
 "fecha_limite": "AAAA-MM-DD"|null, "como_postular": str,
 "motivos": [str, str, str], "faltantes": [str], "alertas": [str],
 "proyecto_a_destacar": str, "idioma_cv": "es",
 "es_intermediario": bool, "cliente_final": str|null}

"fecha_limite" = ultimo dia de inscripcion o de recepcion de CV si la oferta lo dice.
"como_postular" = como y donde inscribirse (por ej. "presencial en RRHH, Pi y Margal 750, 8 a 10:30 hs" o "por el portal").
"proyecto_a_destacar" = la experiencia o certificacion del perfil que mas conviene resaltar para esta oferta.
"es_intermediario" = true si es una agencia o consultora que busca para un tercero.`;
