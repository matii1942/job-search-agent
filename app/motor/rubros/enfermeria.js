// Rubro Salud (el id interno sigue siendo 'enfermeria' para no romper búsquedas guardadas):
// concursos publicos, paginas de hospitales, boletines municipales y alertas por mail.
// Qué profesiones busca sale de los puestos de la búsqueda (Enfermero/a, Médico/a, Técnico/a radiólogo/a, ...).
import { readFileSync } from 'node:fs';
import { concursosGcaba, ENF, paginasExtra } from '../fuentes/concursos.js';
import { boletinesMunicipales } from '../fuentes/boletines.js';
import { hoyISO, ultimaFecha } from '../util.js';

const leer = (f) => JSON.parse(readFileSync(new URL(`./enfermeria/${f}`, import.meta.url), 'utf8'));
export const EMPRESAS = leer('empresas.json');
export const CONSULTORAS = leer('consultoras.json');
export const PERFIL_EJEMPLO = leer('perfil.example.json');

// Cada profesión: cómo reconocerla en los puestos elegidos (detecta) y en el título de un aviso o llamado (clave)
export const PROFESIONES = [
  { id: 'enfermeria', nombre: 'Enfermería', detecta: /enfermer|nurs/i, clave: /enfermer|nurse|nursing/i },
  { id: 'medicina', nombre: 'Medicina', detecta: /m[eé]dic|doctor|pediatr|cardi[oó]log|anestesi|cirujan|traumat|ginec|neonat|neur[oó]log|psiquiatr|intensivista|emergent[oó]log|cl[ií]nico|generalista|residen/i,
    clave: /m[eé]dic[oa]s?\b|physician|\bdoctor(?:a|es)?\b|residencia|pediatr|cardi[oó]log|anestesi|cirujan|traumat[oó]log|ginec[oó]log|neonat[oó]log|neur[oó]log|psiquiatr|intensivista|emergent[oó]log|cl[ií]nica m[eé]dica|generalista/i },
  { id: 'imagenes', nombre: 'Diagnóstico por imágenes', detecta: /radi[oó]log|im[aá]gen|tomograf|resonanc|ecograf|mamograf|rayos|radioterap/i,
    clave: /radi[oó]log|diagn[oó]stico por im[aá]genes|t[eé]cnic[oa]s? (?:en|de) im[aá]genes|tomograf|resonancia|ecograf|mamograf|rayos x|radioterap/i },
  { id: 'kinesiologia', nombre: 'Kinesiología', detecta: /kinesi|fisioterap/i, clave: /kinesi[oó]log|fisioterap/i },
  { id: 'instrumentacion', nombre: 'Instrumentación quirúrgica', detecta: /instrumentad/i, clave: /instrumentad/i },
  { id: 'laboratorio', nombre: 'Laboratorio y bioquímica', detecta: /bioqu[ií]m|laborator|hemoter/i, clave: /bioqu[ií]mic|t[eé]cnic[oa]s? (?:en|de) laboratorio|hemoterap/i },
  { id: 'farmacia', nombre: 'Farmacia', detecta: /farmac/i, clave: /farmac[eé]utic/i },
  { id: 'obstetricia', nombre: 'Obstetricia', detecta: /obst[eé]tric|parter/i, clave: /obst[eé]tric|parter[oa]/i },
  { id: 'nutricion', nombre: 'Nutrición', detecta: /nutrici/i, clave: /nutricionist|licenciad[oa]s? en nutrici/i },
  { id: 'psicologia', nombre: 'Psicología', detecta: /psic[oó]log/i, clave: /psic[oó]log/i },
  { id: 'odontologia', nombre: 'Odontología', detecta: /odont/i, clave: /odont[oó]log/i },
  { id: 'fonoaudiologia', nombre: 'Fonoaudiología', detecta: /fonoaud/i, clave: /fonoaudi[oó]log/i },
  { id: 'emergencias', nombre: 'Emergencias prehospitalarias', detecta: /param[eé]dic|emergencias m[eé]dicas|t[eé]cnic[oa]s? en emergencias/i,
    clave: /param[eé]dic|t[eé]cnic[oa]s? en emergencias/i },
  { id: 'terapia_ocupacional', nombre: 'Terapia ocupacional', detecta: /ocupacional/i, clave: /terap[a-z]* ocupacional/i },
];
// Áreas de trabajo de enfermería y medicina que muchas veces aparecen sin nombrar la profesión
const AREAS_CRITICAS = /terapia intensiva|\buti\b|\buci\b|unidad coronaria|cuidados cr[ií]ticos|areas? cerradas?/i;

// Profesiones que corresponden a los puestos elegidos (y al título del perfil, si se pasa)
export function profesionesDe(textos) {
  const t = (textos || []).filter(Boolean).join(' | ');
  const ps = PROFESIONES.filter((p) => p.detecta.test(t));
  return ps.length ? ps : [PROFESIONES[0]];
}
const unir = (res) => new RegExp(res.map((r) => r.source).join('|'), 'i');
const AUXILIAR = /ayudante|auxiliar|asistente geri|cuidador|acompa[nñ]ante/i;
const LIC_EXCLUYENTE = /licenciad[oa]s?\s+en\s+enfermer[ií]a[^.\n]{0,120}excluyente|licenciatura[^.\n]{0,120}excluyente|excluyente[^.\n]{0,40}licenciatura/i;
const ACEPTA_PROFESIONAL = /enfermer[oa]s?(?:\/as?)?\s+profesional/i;
const PROVINCIAS_LEJOS = new RegExp(
  '(?<![\\p{L}\\p{N}_])(c[oó]rdoba|rosario|santa fe|mendoza|tucum[aá]n|neuqu[eé]n|salta|jujuy|chubut|mar del plata|bah[ií]a blanca|'
  + 'r[ií]o negro|misiones|corrientes|entre r[ií]os|san juan|san luis|santa cruz|tierra del fuego|la pampa|'
  + 'catamarca|la rioja|santiago del estero|formosa|chaco|bariloche|ushuaia)(?![\\p{L}\\p{N}_])', 'iu');

const aDMY = (iso) => iso.split('-').reverse().join('/');

function crearPrefiltroCon(puestos) {
  return function crearPrefiltro(perfil) {
  const tieneLic = Boolean(perfil?.identity?.tiene_licenciatura);
  const ps = profesionesDe([...(puestos || []), perfil?.identity?.titulo, ...(perfil?.target?.roles || [])]);
  const conEnf = ps.some((p) => p.id === 'enfermeria');
  const criticas = conEnf || ps.some((p) => p.id === 'medicina');
  const CLAVE_RE = unir(ps.map((p) => p.clave).concat(criticas ? [AREAS_CRITICAS] : []));
  return function prefiltro(o) {
    const t = o.titulo;
    const d = o.descripcion || '';
    const u = o.ubicacion || '';
    const esConcurso = o.fuente === 'concurso-gcaba' || o.fuente === 'pagina';
    if (!(CLAVE_RE.test(t) || (esConcurso && CLAVE_RE.test(d)))) return [false, 'no es de la profesión buscada'];
    if (AUXILIAR.test(t) && !/profesional|licenciad|m[eé]dic|t[eé]cnic/i.test(t)) return [false, 'puesto de auxiliar/ayudante/cuidador'];
    // la Licenciatura en Enfermería excluyente solo descarta a quien busca enfermería y no la tiene
    const deEnf = conEnf && /enfermer/i.test(`${t} ${d}`);
    if (deEnf && !tieneLic && LIC_EXCLUYENTE.test(d) && !ACEPTA_PROFESIONAL.test(`${t} ${d}`)) {
      return [false, 'exige Licenciatura en Enfermeria (excluyente)'];
    }
    if (PROVINCIAS_LEJOS.test(`${u} ${t}`)) return [false, `fuera de AMBA (${u.slice(0, 40)})`];
    if (deEnf && !tieneLic && esConcurso && /licenciad\S* en enfermer/i.test(t)
      && !/enfermer[oa](?:\/[oa])?s?(?:\/as)?\s+(?:profesional|o\s|y\/o)/i.test(t)) {
      return [false, 'concurso solo para Licenciados en Enfermeria'];
    }
    if (esConcurso) {
      const f = ultimaFecha(d);
      if (f && f < hoyISO()) return [false, `inscripcion cerrada (${aDMY(f)})`];
    }
    if (o.fuente.startsWith('mail-')) return [true, 'alerta por mail (descripcion parcial)'];
    return [true, esConcurso ? 'concurso publico' : 'salud'];
  };
  };
}

export const CLAVE = ENF;
export const crearPrefiltro = crearPrefiltroCon([]);
// Lo que la app no puede revisar sola: se muestra en Ajustes > Fuentes
export const NO_CUBRE = 'Los hospitales municipales de Almirante Brown, Lomas de Zamora y Esteban Echeverría no publican sus llamados online '
  + '(ni en el Boletín Oficial Municipal): conviene crear alertas de tu profesión (por ejemplo "enfermero" o "médico") en Bumeran, ZonaJobs, LinkedIn e Indeed con esas '
  + 'localidades, que la app lee desde tu Gmail, y consultar en Recursos Humanos de cada hospital.';

function fuentesCon(claveRe) {
  return function fuentes({ log, memoria } = {}) {
    const f = [];
    const cg = EMPRESAS.concursos_gcaba || {};
    if (cg.activo) f.push(['Hospitales de la Ciudad de Buenos Aires (CAPE)', () => concursosGcaba(cg.indice, { log, claveRe })]);
    for (const p of EMPRESAS.paginas_extra || []) f.push([p.nombre, () => paginasExtra([p], { log, claveRe })]);
    const muni = EMPRESAS.boletines_municipales || [];
    if (muni.length) {
      f.push([`Boletines oficiales municipales (${muni.map((m) => m.nombre).join(', ')})`,
        () => boletinesMunicipales(muni, { claveRe, log, memoria })]);
    }
    return f;
  };
}
export const fuentes = fuentesCon(ENF);

export const CAMPOS_PERFIL = ['identity', 'target', 'skills', 'experience', 'differentiators'];

export const PROMPT = `Sos jefe de servicio en un hospital y evaluas si a este profesional de la salud (su titulo esta en el perfil) le conviene postularse a esta oferta.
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
  (por ejemplo Licenciatura excluyente o una especialidad medica que no figura en el perfil): puntaje maximo 10
  y, si lo que falta es una Licenciatura, "requiere_licenciatura": true.
- Profesion: si la oferta es para otra profesion de la salud distinta de la del candidato (por ejemplo busca medicos
  y el candidato es enfermero), puntaje maximo 5.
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

// El rubro para una búsqueda concreta: las palabras clave salen de sus puestos
const CACHE = new Map();
export function paraBusqueda(busqueda) {
  const puestos = busqueda?.puestos || [];
  const k = JSON.stringify(puestos);
  if (!CACHE.has(k)) {
    const ps = profesionesDe(puestos);
    const claveRe = unir(ps.map((p) => p.clave));
    CACHE.set(k, { EMPRESAS, CONSULTORAS, PERFIL_EJEMPLO, NO_CUBRE, CAMPOS_PERFIL, PROMPT, PROFESIONES: ps,
      CLAVE: claveRe, crearPrefiltro: crearPrefiltroCon(puestos), fuentes: fuentesCon(claveRe) });
  }
  return CACHE.get(k);
}
