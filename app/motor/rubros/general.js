// Motor general: sirve para cualquier carrera a partir de su definicion (ver carreras.js) o de los puestos
// que escribio la persona ("otra carrera").
import { readFileSync } from 'node:fs';
import { deGetonbrd, deRemoteok, deWwr } from '../fuentes/ats.js';
import { paginasExtra } from '../fuentes/concursos.js';
import { hoyISO, ultimaFecha } from '../util.js';
import { RESIDENCIA, CONSULTORAS } from './programacion.js';
import { CARRERAS } from './carreras.js';

export const PERFIL_EJEMPLO = JSON.parse(readFileSync(new URL('./general/perfil.example.json', import.meta.url), 'utf8'));

const EXCLUIR = /director|vice ?president|\bvp\b|head of|chief|\bc[eft]o\b|gerente general|pasant|\bintern(ship)?\b/i;
const SOLO_US = /us citizens? only|security clearance|green card|(?:eligible|authori[sz]ed|legally able) to work in the (?:u\.?s\.?a?|united states)|w-?2 (?:only|employees? only)/i;
const OTRO_PAIS = /\b(chile|m[eé]xico|colombia|per[uú]|uruguay|paraguay|bolivia|ecuador|venezuela|brasil|brazil|espa[nñ]a|spain|united states|usa|canad[aá]|united kingdom|uk|europe|europa)\b/i;
const PROVINCIAS_LEJOS = new RegExp(
  '(?<![\\p{L}\\p{N}_])(c[oó]rdoba|rosario|santa fe|mendoza|tucum[aá]n|neuqu[eé]n|salta|jujuy|chubut|mar del plata|'
  + 'r[ií]o negro|misiones|corrientes|entre r[ií]os|san juan|san luis|santa cruz|tierra del fuego|la pampa|'
  + 'catamarca|la rioja|santiago del estero|formosa|chaco|bariloche|ushuaia)(?![\\p{L}\\p{N}_])', 'iu');
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Palabras significativas de los puestos que escribio la persona ("Analista de compras" -> analista, compras)
function regexDePuestos(puestos) {
  const palabras = new Set();
  for (const p of puestos || []) {
    for (const w of String(p).toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (w.length >= 4 && !['para', 'with', 'como', 'senior', 'junior'].includes(w)) palabras.add(escapar(w.replace(/(es|s)$/, '')));
    }
  }
  return palabras.size ? new RegExp([...palabras].join('|'), 'i') : null;
}

export function definicion(motor, busqueda = null) {
  if (CARRERAS[motor]) return { id: motor, ...CARRERAS[motor] };
  const puestos = busqueda?.puestos || [];
  return { id: 'otro', nombre: busqueda?.nombre || 'Otra carrera', puestos, roles: null, getonbrd: puestos.slice(0, 4),
    fuentes: 'Get on Board y tus alertas de mail, con los puestos que escribiste.' };
}

export function crearRubro(def) {
  const rolesDef = def.roles ? new RegExp(def.roles, 'i') : null;
  const palabras = def.palabras ? new RegExp(def.palabras, 'i') : rolesDef;
  const EMPRESAS = { alertas_mail: { activo: true, dias: 3 } };

  function crearPrefiltro(perfil) {
    const siempre = perfil?.prefiltro?.siempre_incluir || [];
    const especial = siempre.length ? new RegExp(siempre.map((x) => `(?:${x})`).join('|'), 'i') : null;
    const dePerfil = regexDePuestos([...(perfil?.target?.roles || []), ...(def.id === 'otro' ? def.puestos : [])]);
    return function prefiltro(o) {
      const t = o.titulo;
      const d = o.descripcion || '';
      const ubi = o.ubicacion || '';
      const esPagina = o.fuente === 'pagina';
      const rolOk = (rolesDef && rolesDef.test(t)) || (dePerfil && dePerfil.test(t)) || (especial && especial.test(t))
        || (esPagina && palabras && palabras.test(`${t} ${d}`));
      if (!rolOk) return [false, 'rol no relacionado'];
      if (EXCLUIR.test(t) && !(especial && especial.test(t))) return [false, 'cargo jerárquico o pasantía'];
      if (!esPagina && o.remoto !== true && OTRO_PAIS.test(ubi) && !/argentina|latam|latin america/i.test(ubi)) return [false, `ubicación fuera de Argentina (${ubi.slice(0, 40)})`];
      if (o.remoto !== true && PROVINCIAS_LEJOS.test(`${ubi} ${esPagina ? '' : t}`)) return [false, `lejos de AMBA (${ubi.slice(0, 40)})`];
      if (SOLO_US.test(d)) return [false, 'solo para EE. UU.'];
      let m = d.match(RESIDENCIA);
      if (m && /argentina|latam|latin america|am[eé]rica latina/i.test(d.slice(m.index, m.index + m[0].length + 60))) m = null;
      if (m) return [false, `exige residencia fuera de Argentina (${m[0].slice(0, 50)})`];
      if (esPagina) {
        const f = ultimaFecha(d);
        if (f && f < hoyISO()) return [false, `inscripción cerrada (${f.split('-').reverse().join('/')})`];
        return [true, 'llamado público'];
      }
      if (o.fuente.startsWith('mail-')) return [true, 'alerta por mail (descripción parcial)'];
      return [true, 'puesto relacionado'];
    };
  }

  function fuentes({ log } = {}) {
    const f = [];
    for (const q of def.getonbrd || []) f.push([`getonbrd/${q}`, () => deGetonbrd(q)]);
    for (const t of def.remoteok || []) f.push([`remoteok/${t}`, () => deRemoteok(t)]);
    for (const c of def.wwr || []) f.push([`weworkremotely/${c}`, () => deWwr(c)]);
    if ((def.paginas || []).length) {
      f.push(['páginas de concursos', () => paginasExtra(def.paginas, { log, claveRe: palabras, exigeLlamado: true, tipo: 'concurso o llamado público' })]);
    }
    return f;
  }

  const PROMPT = `Sos un reclutador con experiencia en ${def.nombre}, evaluando si a esta persona le conviene postularse a esta oferta.
Hoy es {hoy}.

PERFIL DEL CANDIDATO (JSON):
{perfil}

OFERTA:
Empresa o institucion: {empresa}
Puesto: {titulo}
Ubicacion: {ubicacion}
Datos extra: {extra}
Descripcion:
{descripcion}

Reglas generales:
- Puntua de 0 a 100 que tan buena oportunidad es PARA ESTA persona: encaje con su formacion y experiencia, seniority,
  modalidad, zona y salario (respeta lo que dice "target").
- Si la oferta exige un titulo, matricula o experiencia excluyente que el perfil no tiene: puntaje maximo 20 y decilo en faltantes.
- Si exige residir o tener permiso de trabajo en otro pais que el de "target.residency": puntaje maximo 10.
- Concursos y llamados publicos: son buenas oportunidades (estabilidad). Si la inscripcion ya cerro respecto de hoy: puntaje 0
  y "alertas": ["inscripcion cerrada"]. Si cierra en 3 dias o menos, avisalo en alertas.
- Si la descripcion es parcial (viene de un mail de alerta), puntua con lo que hay sin castigar la falta de datos
  y agrega en alertas "descripcion parcial: revisar la oferta completa".
- No inventes experiencia. En "faltantes" lista solo los 5 requisitos mas importantes que no tiene.

Reglas propias de esta persona (de su perfil):
{reglas_perfil}

Responde SOLO un JSON valido, sin texto extra:
{"puntaje": int, "mercado": "argentina"|"internacional"|"desconocido", "modalidad": "remoto"|"hibrido"|"presencial"|"desconocido",
 "seniority_pedida": str, "motivos": [str, str, str], "faltantes": [str], "alertas": [str],
 "proyecto_a_destacar": str, "idioma_cv": "es"|"en", "fecha_limite": "AAAA-MM-DD"|null, "como_postular": str,
 "es_intermediario": bool, "cliente_final": str|null}

"proyecto_a_destacar" = la experiencia, formacion o logro del perfil que mas conviene resaltar para esta oferta.
"fecha_limite" = ultimo dia para postularse o inscribirse, si la oferta lo dice.
"es_intermediario" = true si la empresa que publica es consultora o agencia que busca para un tercero.`;

  return {
    EMPRESAS, CONSULTORAS, PERFIL_EJEMPLO, PROMPT, crearPrefiltro, fuentes, CLAVE: palabras || regexDePuestos(def.puestos) || /(?!x)x/,
    CAMPOS_PERFIL: ['identity', 'target', 'skills', 'experience', 'education', 'certifications', 'differentiators'],
  };
}
