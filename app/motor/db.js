// Base SQLite de ofertas: mismo esquema que los agentes de Python, asi se puede traer el historial.
import { DatabaseSync } from 'node:sqlite';
import { ahoraISO, norm } from './util.js';

export function abrir(ruta) {
  const db = new DatabaseSync(ruta);
  db.exec(`CREATE TABLE IF NOT EXISTS ofertas (
    id TEXT PRIMARY KEY, fuente TEXT, empresa TEXT, titulo TEXT, ubicacion TEXT, url TEXT,
    prefiltro TEXT, puntaje INTEGER, analisis TEXT, estado TEXT DEFAULT 'nueva', visto_en TEXT,
    descripcion TEXT, extra TEXT, remoto INTEGER)`);
  const cols = new Set(db.prepare('PRAGMA table_info(ofertas)').all().map((c) => c.name));
  for (const col of ['fecha_postulacion', 'carta', 'seguimiento', 'via', 'proximo_paso']) {
    if (!cols.has(col)) db.exec(`ALTER TABLE ofertas ADD COLUMN ${col} TEXT`);
  }
  return db;
}

export function idsVistos(db) {
  return new Set(db.prepare('SELECT id FROM ofertas').all().map((r) => r.id));
}

export function insertar(db, o, pasa, motivo, ahora = ahoraISO()) {
  db.prepare(`INSERT OR IGNORE INTO ofertas (id, fuente, empresa, titulo, ubicacion, url, prefiltro, visto_en,
    descripcion, extra, remoto) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    o.id, o.fuente, o.empresa, o.titulo, o.ubicacion, o.url, `${pasa ? 'OK: ' : 'NO: '}${motivo}`, ahora,
    o.descripcion, JSON.stringify(o.extra || {}), o.remoto === null || o.remoto === undefined ? null : Number(Boolean(o.remoto)));
}

const aOferta = (f) => ({
  id: f.id, fuente: f.fuente, empresa: f.empresa, titulo: f.titulo, ubicacion: f.ubicacion, url: f.url,
  descripcion: f.descripcion || '', extra: JSON.parse(f.extra || '{}'), remoto: f.remoto === null ? null : Boolean(f.remoto),
});

// Ofertas que pasaron el prefiltro pero todavia no tienen puntaje (incluye corridas anteriores)
export function pendientes(db) {
  return db.prepare(`SELECT * FROM ofertas WHERE prefiltro LIKE 'OK%' AND puntaje IS NULL ORDER BY visto_en DESC`).all().map(aOferta);
}

export function guardarPuntaje(db, id, analisis) {
  db.prepare('UPDATE ofertas SET puntaje=?, analisis=? WHERE id=?')
    .run(Math.trunc(Number(analisis.puntaje) || 0), JSON.stringify(analisis), id);
}

export function fila(db, n) {
  const f = db.prepare('SELECT rowid AS n, * FROM ofertas WHERE rowid=?').get(n);
  if (!f) throw new Error(`no existe la oferta #${n}`);
  return f;
}

function tituloBase(t) {
  return norm(t).replace(/\b(remote|remoto|hibrido|hybrid|latam|argentina|sr|ssr|jr|semi|senior|junior|ii|iii)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Parecido de textos como SequenceMatcher.ratio() de Python (Ratcliff/Obershelp)
export function parecido(a, b) {
  if (!a.length && !b.length) return 1;
  const coincidencias = (s1, s2) => {
    if (!s1.length || !s2.length) return 0;
    let mejor = 0; let i1 = 0; let i2 = 0;
    const prev = new Array(s2.length + 1).fill(0);
    for (let i = 1; i <= s1.length; i += 1) {
      let diag = 0;
      for (let j = 1; j <= s2.length; j += 1) {
        const tmp = prev[j];
        prev[j] = s1[i - 1] === s2[j - 1] ? diag + 1 : 0;
        if (prev[j] > mejor) { mejor = prev[j]; i1 = i - mejor; i2 = j - mejor; }
        diag = tmp;
      }
    }
    if (!mejor) return 0;
    return mejor + coincidencias(s1.slice(0, i1), s2.slice(0, i2)) + coincidencias(s1.slice(i1 + mejor), s2.slice(i2 + mejor));
  };
  return (2 * coincidencias(a, b)) / (a.length + b.length);
}

// Postulaciones anteriores a la misma empresa con un puesto igual o muy parecido (reposteos)
export function postulacionesPrevias(db, empresa, titulo, excluirId = null) {
  return db.prepare("SELECT id, empresa, titulo, fecha_postulacion FROM ofertas WHERE estado='postulada'").all()
    .filter((p) => p.id !== excluirId && norm(p.empresa) === norm(empresa)
      && parecido(tituloBase(p.titulo), tituloBase(titulo)) >= 0.85)
    .map((p) => ({ titulo: p.titulo, fecha: (p.fecha_postulacion || '').slice(0, 10) }));
}

export function postulacionesAEmpresa(db, empresa, dias = 30) {
  const desde = new Date(Date.now() - dias * 86400000).toLocaleString('sv-SE').replace(' ', 'T');
  return db.prepare("SELECT empresa FROM ofertas WHERE estado='postulada' AND fecha_postulacion >= ?").all(desde)
    .filter((r) => norm(r.empresa) === norm(empresa)).length;
}

export function marcar(db, n, estado, via = null) {
  fila(db, n);
  if (estado === 'postulada') {
    db.prepare(`UPDATE ofertas SET estado='postulada', fecha_postulacion=COALESCE(fecha_postulacion, ?),
      seguimiento=COALESCE(seguimiento, 'enviada'), via=COALESCE(?, via) WHERE rowid=?`).run(ahoraISO(), via, n);
  } else if (estado === 'descartada' || estado === 'nueva') {
    db.prepare('UPDATE ofertas SET estado=? WHERE rowid=?').run(estado, n);
  } else {
    throw new Error(`estado desconocido: ${estado}`);
  }
}

export function registrarExterna(db, empresa, titulo, via = 'Otro', url = '') {
  const ahora = ahoraISO();
  const id = `manual:${norm(empresa)}:${ahora}:${Math.random().toString(16).slice(2, 8)}`;
  db.prepare(`INSERT INTO ofertas (id, fuente, empresa, titulo, url, prefiltro, estado, fecha_postulacion, visto_en, seguimiento, via)
    VALUES (?, 'manual', ?, ?, ?, 'manual', 'postulada', ?, ?, 'enviada', ?)`).run(id, empresa, titulo, url, ahora, ahora, via);
}

export const ESTADOS_SEGUIMIENTO = ['enviada', 'sin', 'respondieron', 'entrevista', 'descartada'];

export function postulaciones(db) {
  const hoy = Date.now();
  return db.prepare(`SELECT rowid AS n, empresa, titulo, url, fuente, fecha_postulacion, seguimiento, via, proximo_paso
    FROM ofertas WHERE estado='postulada' ORDER BY fecha_postulacion DESC`).all().map((f) => {
    const fecha = f.fecha_postulacion || '';
    const t = Date.parse(fecha);
    const dias = Number.isNaN(t) ? null : Math.floor((hoy - t) / 86400000);
    let estado = f.seguimiento || 'enviada';
    if (estado === 'enviada' && dias !== null && dias > 7) estado = 'sin';
    return { n: f.n, empresa: f.empresa, titulo: f.titulo, url: f.url || '', fecha: fecha.slice(0, 10), dias, estado,
      via: f.via || (f.fuente === 'manual' ? 'Manual' : 'Formulario'), paso: f.proximo_paso || '' };
  });
}

export function actualizarPostulacion(db, n, { estado, paso } = {}) {
  fila(db, n);
  if (estado !== undefined) {
    if (!ESTADOS_SEGUIMIENTO.includes(estado)) throw new Error(`estado desconocido: ${estado}`);
    db.prepare('UPDATE ofertas SET seguimiento=? WHERE rowid=?').run(estado, n);
  }
  if (paso !== undefined) db.prepare('UPDATE ofertas SET proximo_paso=? WHERE rowid=?').run(String(paso).slice(0, 300), n);
}
