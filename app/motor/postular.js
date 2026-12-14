// Carta de postulacion (la escribe la IA solo con datos del perfil) y envio por Gmail con el CV adjunto.
import { basename } from 'node:path';
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { jsonDeRespuesta } from './util.js';

const MAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const MAIL_NO = /no-?reply|example\.|sentry|wixpress|\.(png|jpe?g|gif|svg|webp)$|@(?:2x|3x)/i;

export function mailsDeContacto(texto) {
  const vistos = [];
  for (const crudo of String(texto || '').match(MAIL_RE) || []) {
    const m = crudo.replace(/^\.+|\.+$/g, '').toLowerCase();
    if (!MAIL_NO.test(m) && !vistos.includes(m)) vistos.push(m);
  }
  return vistos;
}

const REGLAS_DEV = 'Describi la experiencia exactamente como figura en el perfil, sin exagerar anos ni cargos. '
  + 'No inventes nada que no este en el perfil.';

const PROMPT_CARTA = `Escribi un mail de postulacion para esta oferta, en {idioma}.

PERFIL DEL CANDIDATO (JSON, es la UNICA fuente de datos sobre el):
{perfil}

OFERTA:
Empresa: {empresa}
Puesto: {titulo}
Descripcion:
{descripcion}

ANALISIS PREVIO (motivos, faltantes, proyecto a destacar):
{analisis}

Reglas:
- 120 a 180 palabras en el cuerpo. Tono profesional y directo, sin frases de relleno ni adulacion.
- Primer parrafo: el puesto y por que encaja, conectado con 1 o 2 requisitos concretos de la oferta.
- Segundo parrafo: lo que conviene destacar (ver analisis) con 1 o 2 datos concretos y reales del perfil.
- {reglas_experiencia}
- No menciones los requisitos que le faltan.
- {extra_consultora}
- Cierre: disponibilidad para una entrevista, y que adjunta el CV.
- Firma: nombre completo, telefono, LinkedIn, GitHub y portfolio del perfil.
- Sin placeholders del tipo [Nombre] ni corchetes.

Responde SOLO un JSON valido: {"asunto": str, "cuerpo": str}`;

export function rellenar(plantilla, valores) {
  return plantilla.replace(/\{(\w+)\}/g, (todo, k) => (k in valores ? String(valores[k]) : todo));
}

export async function escribirCarta(ia, perfil, oferta, analisis, esConsultora) {
  const idioma = (analisis.idioma_cv || 'en') === 'en' ? 'ingles' : 'castellano profesional y neutro';
  const extra = esConsultora
    ? 'Es una consultora: agrega una linea diciendo que esta abierto a otras busquedas suyas que encajen con su perfil.'
    : 'No hace falta mencionar otras busquedas.';
  const corto = Object.fromEntries(['identity', 'skills', 'evidence', 'experience', 'education', 'differentiators']
    .filter((k) => k in perfil).map((k) => [k, perfil[k]]));
  const texto = await ia.preguntar(rellenar(PROMPT_CARTA, {
    idioma, perfil: JSON.stringify(corto), empresa: oferta.empresa, titulo: oferta.titulo,
    descripcion: (oferta.descripcion || '').slice(0, 6000), analisis: JSON.stringify(analisis),
    extra_consultora: extra, reglas_experiencia: perfil.carta_reglas || REGLAS_DEV,
  }), 6000);
  const c = jsonDeRespuesta(texto);
  if (!c.asunto || !c.cuerpo) throw new Error('la carta vino incompleta');
  return { asunto: c.asunto, cuerpo: c.cuerpo };
}

export function armarMail(remitente, destino, asunto, cuerpo, cvPath) {
  return {
    from: remitente, to: destino, subject: asunto, text: cuerpo,
    attachments: [{ filename: basename(cvPath), content: readFileSync(cvPath), contentType: 'application/pdf' }],
  };
}

export async function enviar(mail, { usuario, clave }) {
  if (!usuario || !clave) throw new Error('falta conectar Gmail');
  const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: usuario, pass: String(clave).replace(/\s/g, '') } });
  await t.sendMail(mail);
}
