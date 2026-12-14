// Alertas de empleo que llegan a Gmail (LinkedIn, ZonaJobs, Bumeran, Computrabajo, Indeed, Torre).
// No entra a ningun sitio: solo lee tus mails, en modo lectura (no marca nada como leido).
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { htmlATexto, oferta } from '../util.js';

export const PORTALES = {
  linkedin: ['linkedin', /linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)/, (m) => [m[1], `https://www.linkedin.com/jobs/view/${m[1]}`]],
  zonajobs: ['zonajobs', /(zonajobs\.com\.ar\/empleos\/[\w-]+?-(\d+)\.html)/, (m) => [m[2], `https://www.${m[1]}`]],
  bumeran: ['bumeran', /(bumeran\.com\.ar\/empleos\/[\w-]+?-(\d+)\.html)/, (m) => [m[2], `https://www.${m[1]}`]],
  indeed: ['indeed', /indeed\.com\/[^\s"'<>]*?[?&](?:jk|vjk)=([0-9a-f]{16})/i, (m) => [m[1], `https://ar.indeed.com/viewjob?jk=${m[1]}`]],
  torre: ['torre', /torre\.(?:ai|co)\/(?:[a-z]{2}\/)?post\/([A-Za-z0-9]{6,12})(?:-[\w-]*)?/i, (m) => [m[1], `https://torre.ai/post/${m[1]}`]],
  computrabajo: ['computrabajo', /(computrabajo\.com[^\s"'<>?#]*?oferta-de-trabajo-de-[\w-]+?-([0-9A-F]{20,}))/i,
    (m) => [m[2], `https://${m[1].split('//').at(-1)}`]],
};

function textoPlanoAHtml(txt) {
  return txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')
    .replace(/(https?:\/\/\S+)/g, '<a href="$1">$1</a>');
}

// msg = { from, subject, html, text } (lo que devuelve mailparser, simplificado)
export function ofertasDeMail(msg, { log } = {}) {
  const remitente = String(msg.from || '').toLowerCase();
  const asunto = String(msg.subject || '');
  const clave = Object.keys(PORTALES).find((k) => remitente.includes(k));
  if (!clave) return [];
  const [fuente, patron, canon] = PORTALES[clave];
  const html = msg.html || (msg.text ? textoPlanoAHtml(msg.text) : '');
  const { texto, links } = htmlATexto(html);
  const vistas = new Set();
  const salida = [];
  for (const { href, texto: ancla, pos } of links) {
    const m = String(href).match(patron) || String(ancla).match(patron);
    if (!m) continue;
    const [id, url] = canon(m);
    if (vistas.has(id)) continue;
    vistas.add(id);
    const contexto = texto.slice(pos, pos + 400).replace(/[ \t]+/g, ' ');
    const lineas = contexto.split('\n').map((l) => l.trim()).filter(Boolean);
    const titulo = ancla.length > 4 && ancla.length < 140 ? ancla : (lineas[0] || asunto);
    const resto = lineas.filter((l) => l !== titulo);
    const empresa = resto[0] || '';
    const ubicacion = resto[1] || '';
    salida.push(oferta(`mail-${fuente}`, empresa.slice(0, 80) || fuente, id, titulo, ubicacion, url,
      `[Descripcion parcial tomada del mail de alerta: ${asunto}] ${lineas.slice(0, 8).join(' | ')}`,
      { remoto: /remot/i.test(contexto) ? true : null, extra: { origen: 'alerta por mail', descripcion_parcial: true } }));
  }
  log?.(`    [${fuente}] '${asunto.slice(0, 60)}': ${links.length} links, ${salida.length} ofertas`);
  return salida;
}

export async function conectarGmail(usuario, clave) {
  const c = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, logger: false,
    auth: { user: usuario, pass: String(clave).replace(/\s/g, '') } });
  await c.connect();
  return c;
}

export async function probarGmail(usuario, clave) {
  const c = await conectarGmail(usuario, clave);
  await c.logout();
  return true;
}

export async function leerAlertas({ usuario, clave, dias = 3, log } = {}) {
  if (!usuario || !clave) throw new Error('falta conectar Gmail');
  const desde = new Date(Date.now() - dias * 86400000);
  const c = await conectarGmail(usuario, clave);
  const ofertas = [];
  try {
    const lock = await c.getMailboxLock('INBOX', { readOnly: true });
    try {
      for (const remitente of Object.keys(PORTALES)) {
        const uids = (await c.search({ since: desde, from: remitente }, { uid: true })) || [];
        log?.(`  mails de ${remitente}: ${uids.length}`);
        if (!uids.length) continue;
        for await (const m of c.fetch(uids, { source: true }, { uid: true })) {
          const p = await simpleParser(m.source);
          ofertas.push(...ofertasDeMail({ from: p.from?.text, subject: p.subject, html: p.html || '', text: p.text || '' }));
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await c.logout().catch(() => {});
  }
  return ofertas;
}
