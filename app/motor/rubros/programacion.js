// Rubro programacion y datos: fuentes, prefiltro barato (sin IA) y consigna de puntaje.
import { readFileSync } from 'node:fs';
import { deAshby, deGetonbrd, deGreenhouse, deLever, deRemoteok, deWwr } from '../fuentes/ats.js';

const leer = (f) => JSON.parse(readFileSync(new URL(`./programacion/${f}`, import.meta.url), 'utf8'));
export const EMPRESAS = leer('empresas.json');
export const CONSULTORAS = leer('consultoras.json');
export const PERFIL_EJEMPLO = leer('perfil.example.json');

export const ROLES_OK = new RegExp(
  'full[\\s-]?stack|front[\\s-]?end|back[\\s-]?end|software (engineer|developer)|web developer|'
  + 'react|node|typescript|javascript|django|python developer|nestjs|'
  + '\\bqa\\b|quality assurance|test automation|automation engineer|sdet|desarrollador|programador|'
  + 'analista qa|developer|engineer|ingenier|database|base de datos|\\bsql\\b|\\bdba\\b|data analyst|analista de datos', 'i');
export const ROLES_NO = new RegExp(
  '\\b(lead|l[ií]der|principal|staff|head of|director|manager|vp|architect|intern|internship|pasant|'
  + 'developer advocate|developer relations|devrel|sales|account executive|account manager|marketing)', 'i');
const STACK_NO = /\b(ios|android|mobile|flutter|golang|go|ruby|\.net|c#|liferay|quarkus|salesforce|sap)\b|\.net\b|c#/i;
const LUGAR_OK = /argentina|buenos aires|caba|latam|latin america|am[eé]rica latina|south america|americas|anywhere|worldwide|global|international/i;
const SOLO_REMOTO = /^\s*(remote|remoto|fully remote|100% remote)?\s*$/i;
const STACK = ['react', 'typescript', 'javascript', 'node', 'nestjs', 'express', 'python', 'django',
  'postgres', 'sql', 'mongodb', 'aws', 'docker', 'selenium', 'cucumber', 'playwright',
  'cypress', 'jest', 'vitest', 'terraform', 'prisma', 'rest', 'api'].map((k) => new RegExp(`\\b${k}\\b`, 'i'));
const ANIOS = /(\d{1,2})\s*\+?\s*(?:years|year|yrs|años|anos)/gi;
const PRESENCIAL = /\bon[\s-]?site\b|\bin[\s-]office\b|presencial/i;
const SOLO_US = new RegExp(
  'us citizens? only|security clearance|green card|'
  + '(?:eligible|authori[sz]ed|legally able) to work in the (?:u\\.?s\\.?a?|united states)|'
  + '(?:u\\.?s\\.?|united states)[- ](?:based|located) (?:candidates|applicants) only|'
  + '(?:us|u\\.s\\.) residents only|must (?:currently )?(?:reside|live) in the (?:u\\.?s\\.?|united states)|'
  + 'within the (?:u\\.?s\\.?|united states) only|w-?2 (?:only|employees? only)', 'i');
const PAISES = 'chile|m[eé]xico|mexico|colombia|per[uú]|uruguay|brasil|brazil|espa[nñ]a|spain|'
  + '(?:the )?(?:us|u\\.s\\.a?\\.?|usa|united states|canad[aá]|uk|united kingdom|europe|eu|europa)';
const P = `(?:${PAISES})(?![\\p{L}\\p{N}_])`;
const W = '[\\p{L}\\p{N}_]+';
export const RESIDENCIA = new RegExp(
  `(resid(?:ir|encia|ente|entes|a|an)|radicad[oa]s?|domiciliad[oa]s?|vivir|viviendo|ubicad[oa]s?)\\s+(?:${W}\\s+){0,3}?en\\s+${P}`
  + `|(must|need to|required to|should)\\s+(?:be\\s+)?(?:based|located|resid(?:e|ing)|live)\\s+in\\s+${P}`
  + `|(?:work authorization|right to work|work permit|permiso de trabajo)\\s+(?:${W}\\s+){0,3}?(?:in|en)\\s+${P}`
  + `|only (?:candidates|applicants) (?:based |located )?in ${P}`, 'iu');

export const CLAVE = ROLES_OK;

export function crearPrefiltro(perfil) {
  const siempre = perfil?.prefiltro?.siempre_incluir || [];
  const rolEspecial = siempre.length ? new RegExp(siempre.map((x) => `(?:${x})`).join('|'), 'i') : /(?!x)x/;
  const maxAnios = perfil?.target?.experience_filter?.max_years_required ?? 99;

  return function prefiltro(o) {
    const t = o.titulo;
    const d = o.descripcion;
    const especial = rolEspecial.test(t);
    if (!(ROLES_OK.test(t) || especial)) return [false, 'rol no relacionado'];
    if (ROLES_NO.test(t) && !(especial && !/sales|account|marketing|director|\bvp\b|head of|chief|principal/i.test(t))) {
      return [false, 'seniority o tipo de rol no buscado'];
    }
    if (STACK_NO.test(t)) return [false, 'stack principal fuera del perfil'];
    const ubi = o.ubicacion || '';
    if (!(LUGAR_OK.test(ubi) || (SOLO_REMOTO.test(ubi) && o.remoto !== false))) {
      return [false, `ubicacion fuera de zona (${ubi.slice(0, 40)})`];
    }
    const anios = [...d.slice(0, 4000).matchAll(ANIOS)].map((m) => +m[1]).filter((x) => x < 30);
    if (anios.length && Math.min(...anios) > maxAnios) return [false, `pide ${Math.min(...anios)}+ anos`];
    if (SOLO_US.test(d)) return [false, 'solo para EE. UU. (ciudadania/permiso de trabajo)'];
    let m = d.match(RESIDENCIA);
    if (m && /argentina|latam|latin america|am[eé]rica latina/i.test(d.slice(m.index, m.index + m[0].length + 60))) m = null;
    if (m) return [false, `exige residencia fuera de Argentina (${m[0].slice(0, 50)})`];
    if (o.remoto === false && PRESENCIAL.test(`${t} ${o.ubicacion}`)) return [false, 'presencial'];
    if (especial) return [true, 'rol de interes especial (siempre_incluir)'];
    if (o.fuente.startsWith('mail-')) return [true, 'alerta por mail (descripcion parcial, la evalua la IA)'];
    const hits = STACK.filter((r) => r.test(d)).length;
    if (hits < 2) return [false, 'stack sin coincidencias'];
    return [true, `${hits} coincidencias de stack`];
  };
}

export function fuentes() {
  const f = [];
  for (const t of EMPRESAS.greenhouse || []) f.push([`greenhouse/${t}`, () => deGreenhouse(t)]);
  for (const t of EMPRESAS.lever || []) f.push([`lever/${t}`, () => deLever(t)]);
  for (const t of EMPRESAS.ashby || []) f.push([`ashby/${t}`, () => deAshby(t)]);
  for (const q of EMPRESAS.getonbrd_queries || []) f.push([`getonbrd/${q}`, () => deGetonbrd(q)]);
  for (const c of EMPRESAS.weworkremotely_categorias || []) f.push([`weworkremotely/${c}`, () => deWwr(c)]);
  for (const t of EMPRESAS.remoteok_tags || []) f.push([`remoteok/${t}`, () => deRemoteok(t)]);
  return f;
}

export const CAMPOS_PERFIL = ['target', 'skills', 'evidence', 'experience', 'differentiators', 'scoring_hints'];

export const PROMPT = `Sos un reclutador tecnico evaluando si vale la pena que este candidato se postule a esta oferta.

PERFIL DEL CANDIDATO (JSON):
{perfil}

OFERTA:
Empresa: {empresa}
Puesto: {titulo}
Ubicacion: {ubicacion}
Datos extra: {extra}
Descripcion:
{descripcion}

Reglas generales:
- Puntua de 0 a 100 que tan buena oportunidad es PARA ESTE candidato (encaje tecnico, seniority, modalidad, mercado, salario).
- Modalidad, mercados, salario minimo y residencia: respeta lo que dice "target" en el perfil.
- Si la oferta exige residir o tener permiso de trabajo en un pais distinto del de "target.residency": puntaje maximo 10.
- Si el salario publicado esta debajo del minimo del perfil para ese mercado, baja el puntaje. Si no hay salario, no penalices.
- Juzga el encaje por el stack central y el tipo de trabajo. Tecnologias vecinas o que se aprenden rapido (ver "transferable")
  y los "nice to have" no son faltantes graves. En "faltantes" lista solo los 5 mas importantes.
- No inventes experiencia: lo que no esta en el perfil es un requisito faltante.
- Si la descripcion es parcial (viene de un mail de alerta), puntua con lo que hay, no la castigues por falta de datos
  y agrega en alertas "descripcion parcial: revisar la oferta completa".

Reglas propias de este candidato (de su perfil):
{reglas_perfil}

Responde SOLO un JSON valido, sin texto extra:
{"puntaje": int, "mercado": "internacional"|"argentina"|"desconocido", "modalidad": "remoto"|"hibrido"|"presencial"|"desconocido",
 "seniority_pedida": str, "motivos": [str, str, str], "faltantes": [str], "alertas": [str],
 "proyecto_a_destacar": str, "idioma_cv": "en"|"es",
 "es_intermediario": bool, "cliente_final": str|null}

"es_intermediario" = true si la empresa que publica es consultora, staffing, reclutadora o plataforma de talento
que contrata para un cliente (no para si misma). "cliente_final" = el cliente si la oferta lo menciona.`;
