// Una busqueda completa: recolectar, prefiltrar, guardar, puntuar con IA.
import * as programacion from './rubros/programacion.js';
import * as enfermeria from './rubros/enfermeria.js';
import { crearRubro, definicion } from './rubros/general.js';
import { CARRERAS } from './rubros/carreras.js';
import { leerAlertas } from './fuentes/mail.js';
import { paginasExtra } from './fuentes/concursos.js';
import * as DB from './db.js';
import { mailsDeContacto as mailsDe, rellenar } from './postular.js';
import { ahoraISO, hoyISO, jsonDeRespuesta, norm } from './util.js';

export const RUBROS = { programacion, enfermeria };
const GENERALES = new Map();

// motor: 'programacion', 'enfermeria' (Salud), una carrera de carreras.js o 'otro' (usa los puestos de la busqueda)
export function rubro(motor, busqueda = null) {
  if (motor === 'enfermeria') return busqueda ? enfermeria.paraBusqueda(busqueda) : enfermeria;
  if (RUBROS[motor]) return RUBROS[motor];
  if (motor !== 'otro' && !CARRERAS[motor]) throw new Error(`motor desconocido: ${motor}`);
  const clave = motor === 'otro' ? `otro:${JSON.stringify(busqueda?.puestos || [])}` : motor;
  if (!GENERALES.has(clave)) GENERALES.set(clave, crearRubro(definicion(motor, busqueda)));
  return GENERALES.get(clave);
}

// ------------------------------------------------------------------ consultoras / intermediarios
export function esIntermediario(motor, empresa, analisis = null) {
  const c = rubro(motor).CONSULTORAS;
  const nombres = new Set(['reclutadoras_y_staffing', 'staff_augmentation_y_nearshore', 'plataformas_de_talento']
    .flatMap((k) => c[k] || []).map(norm));
  const claves = (c.palabras_clave || []).map(norm);
  const e = norm(empresa);
  if ([...nombres].some((n) => e === n || e.startsWith(`${n} `))) return true;
  if (claves.some((k) => e.includes(k))) return true;
  return Boolean(analisis?.es_intermediario);
}

// ------------------------------------------------------------------ puntaje
export async function puntuar(ia, motor, perfil, o, busqueda = null, idioma = 'es') {
  const r = rubro(motor, busqueda);
  const corto = Object.fromEntries(r.CAMPOS_PERFIL.filter((k) => k in perfil).map((k) => [k, perfil[k]]));
  let reglas = (perfil.reglas_puntaje || []).map((x) => `- ${x}`).join('\n') || '- (sin reglas extra)';
  if (idioma === 'en') reglas += '\n- Escribi motivos, faltantes, alertas, proyecto_a_destacar y como_postular en ingles.';
  const texto = await ia.preguntar(rellenar(r.PROMPT, {
    hoy: hoyISO(), reglas_perfil: reglas, perfil: JSON.stringify(corto), empresa: o.empresa, titulo: o.titulo,
    ubicacion: o.ubicacion, extra: JSON.stringify(o.extra || {}), descripcion: (o.descripcion || '').slice(0, 6000),
  }), 6000);
  return jsonDeRespuesta(texto);
}

// ------------------------------------------------------------------ corrida
// opciones: { motor, perfil, db, ia (o null = sin IA), gmail: {usuario, clave}, maxIA, log }
export async function correr({ motor, perfil, db, ia = null, gmail = null, maxIA = 40, log = console.log, fuentes: fuentesFijas = null, busqueda = null, idioma = 'es', memoria = {} }) {
  const r = rubro(motor, busqueda);
  const prefiltro = r.crearPrefiltro(perfil);
  log('Buscando ofertas...');
  const fuentes = fuentesFijas || r.fuentes({ log, memoria });
  // páginas que agregó la persona en Ajustes para esta búsqueda
  for (const p of busqueda?.paginas || []) {
    fuentes.push([p.nombre, () => paginasExtra([p], { log, claveRe: r.CLAVE, tipo: 'página agregada por vos' }), true]);
  }
  const mailCfg = r.EMPRESAS.alertas_mail || {};
  if (fuentesFijas) {
    // pruebas: solo las fuentes indicadas
  } else if (mailCfg.activo && gmail?.usuario && gmail?.clave) {
    fuentes.push(['alertas de Gmail', () => leerAlertas({ ...gmail, dias: mailCfg.dias || 3 })]);
  } else if (mailCfg.activo) {
    log('  alertas de Gmail: no conectado (se saltea)');
  }
  const vistas = new Map();
  const registro = []; // qué se revisó y cómo salió: lo muestra Ajustes > Fuentes
  if (mailCfg.activo && !(gmail?.usuario && gmail?.clave)) {
    registro.push({ nombre: 'alertas de Gmail', cantidad: 0, error: 'Gmail no está conectado' });
  }
  for (const [nombre, fn, propia] of fuentes) {
    try {
      const ofs = await fn();
      for (const o of ofs) vistas.set(o.id, o);
      registro.push({ nombre, cantidad: ofs.length, error: null, propia: Boolean(propia) });
      log(`  ${nombre}: ${ofs.length}`);
    } catch (e) { // una fuente caida no frena el resto
      const causa = e.cause?.code ? ` (${e.cause.code})` : '';
      const error = `${e.message === 'fetch failed' ? 'no se pudo conectar' : e.message}${causa}`;
      registro.push({ nombre, cantidad: 0, error, propia: Boolean(propia) });
      log(`  ${nombre}: ERROR ${error}`);
    }
  }
  const ya = DB.idsVistos(db);
  const nuevas = [...vistas.values()].filter((o) => !ya.has(o.id));
  log(`${vistas.size} ofertas, ${nuevas.length} nuevas`);
  const ahora = ahoraISO();
  let nOk = 0;
  for (const o of nuevas) {
    const [pasa, motivo] = prefiltro(o);
    nOk += pasa;
    DB.insertar(db, o, pasa, motivo, ahora);
  }
  const candidatas = DB.pendientes(db);
  log(`${nOk} nuevas pasan el filtro; ${candidatas.length} esperan puntaje`);
  const resumen = { total: vistas.size, nuevas: nuevas.length, pasan: nOk, puntuadas: 0, errores: 0, puntajes: [], fuentes: registro };
  if (!ia) {
    log('Sin IA configurada: no se calculan puntajes.');
    return resumen;
  }
  const lote = candidatas.slice(0, maxIA);
  for (let i = 0; i < lote.length; i += 1) {
    const o = lote[i];
    try {
      const a = await puntuar(ia, motor, perfil, o, busqueda, idioma);
      DB.guardarPuntaje(db, o.id, a);
      resumen.puntuadas += 1;
      resumen.puntajes.push(Number(a.puntaje) || 0);
      log(`  [${i + 1}/${lote.length}] ${String(a.puntaje).padStart(3)}  ${o.empresa}: ${o.titulo}`);
    } catch (e) {
      resumen.errores += 1;
      log(`  [${i + 1}/${lote.length}] ERROR puntuando ${o.titulo}: ${e.message}`);
      if (/429|límite/.test(e.message)) {
        log('Se alcanzó el límite de la IA: el resto se puntúa en la próxima búsqueda.');
        resumen.cortada = true;
        return resumen;
      }
      if (resumen.errores >= 3 && resumen.errores === i + 1) {
        log('Las primeras 3 fallaron: corto para no gastar crédito. Revisá la API key en Configuración.');
        resumen.cortada = true;
        return resumen;
      }
    }
  }
  if (candidatas.length > maxIA) log(`${candidatas.length - maxIA} ofertas quedan para la próxima corrida (tope ${maxIA}).`);
  return resumen;
}

// ------------------------------------------------------------------ vistas para la app
export function ofertasRecomendadas(db, motor, { puntajeMin = 70, topes = { consultora: 3, empresa: 3 }, avisarRepetidas = true } = {}) {
  const hoy = hoyISO();
  // "recuperada" = la persona la sacó de Descartadas: se muestra aunque no llegue al puntaje mínimo
  const filas = db.prepare(`SELECT rowid AS n, * FROM ofertas WHERE puntaje IS NOT NULL
    AND (puntaje >= ? OR estado = 'recuperada')
    AND (estado IS NULL OR estado NOT IN ('postulada', 'descartada')) ORDER BY puntaje DESC, visto_en DESC`).all(puntajeMin);
  return filas.map((f) => {
    const a = JSON.parse(f.analisis || '{}');
    const inter = esIntermediario(motor, f.empresa, a);
    const fechaLimite = /^\d{4}-\d{2}-\d{2}$/.test(a.fecha_limite || '') ? a.fecha_limite : null;
    return {
      n: f.n, empresa: f.empresa, titulo: f.titulo, ubicacion: f.ubicacion || '', url: f.url || '', fuente: f.fuente,
      puntaje: f.puntaje, visto: (f.visto_en || '').slice(0, 10),
      motivos: a.motivos || [], faltantes: a.faltantes || [], alertas: a.alertas || [],
      destacar: a.proyecto_a_destacar || '', modalidad: a.modalidad || a.contrato || '', mercado: a.mercado || a.zona || '',
      comoPostular: a.como_postular || '', recuperada: f.estado === 'recuperada',
      mails: mailsDe(f.descripcion), consultora: inter,
      tope: { usadas: DB.postulacionesAEmpresa(db, f.empresa, 30), maximo: inter ? topes.consultora : topes.empresa },
      previas: avisarRepetidas ? DB.postulacionesPrevias(db, f.empresa, f.titulo, f.id) : [],
      cierre: fechaLimite,
      diasCierre: fechaLimite ? Math.round((Date.parse(fechaLimite) - Date.parse(hoy)) / 86400000) : null,
      carta: f.carta ? JSON.parse(f.carta) : null,
      descripcion: (f.descripcion || '').slice(0, 4000),
    };
  });
}


// ------------------------------------------------------------------ descartadas (para revisarlas y recuperarlas)
// Motivo corto para agrupar: "inscripcion cerrada (30/11/2026)" -> "inscripcion cerrada"
const categoria = (m) => m.replace(/\s*\(.*$/, '').replace(/^\d+ /, '').trim();

export function ofertasDescartadas(db, { puntajeMin = 70, dias = 60, limite = 400 } = {}) {
  const desde = new Date(Date.now() - dias * 86400000).toLocaleString('sv-SE').replace(' ', 'T');
  const filas = db.prepare(`SELECT rowid AS n, empresa, titulo, ubicacion, url, fuente, prefiltro, puntaje, analisis, estado, visto_en
    FROM ofertas WHERE fuente != 'manual' AND (visto_en >= ? OR estado = 'descartada')
    AND (estado IS NULL OR estado NOT IN ('postulada', 'recuperada'))
    AND (prefiltro LIKE 'NO%' OR estado = 'descartada' OR (puntaje IS NOT NULL AND puntaje < ?))
    ORDER BY visto_en DESC LIMIT ?`).all(desde, puntajeMin, limite);
  const salida = filas.map((f) => {
    let motivo;
    let tipo;
    if (f.estado === 'descartada') { motivo = 'la descartaste vos'; tipo = 'vos'; }
    else if (String(f.prefiltro).startsWith('NO')) { motivo = String(f.prefiltro).replace(/^NO:\s*/, ''); tipo = 'filtro'; }
    else { motivo = `puntaje ${f.puntaje} (mínimo ${puntajeMin})`; tipo = 'puntaje'; }
    // por qué la IA le puso poco: lo que falta y las alertas de su análisis (los motivos a favor no explican un puntaje bajo)
    let porque = [];
    if (tipo === 'puntaje' && f.analisis) {
      try {
        const a = JSON.parse(f.analisis);
        porque = [...(a.alertas || []), ...(a.faltantes || [])].map(String).filter(Boolean).slice(0, 4);
      } catch { /* análisis viejo o roto */ }
    }
    return { n: f.n, empresa: f.empresa, titulo: f.titulo, ubicacion: f.ubicacion || '', url: f.url || '', fuente: f.fuente,
      visto: (f.visto_en || '').slice(0, 10), puntaje: f.puntaje, motivo, tipo, porque,
      categoria: tipo === 'puntaje' ? 'puntaje bajo' : categoria(motivo) };
  });
  const resumen = {};
  for (const o of salida) resumen[o.categoria] = (resumen[o.categoria] || 0) + 1;
  return { descartadas: salida, resumen: Object.entries(resumen).sort((a, b) => b[1] - a[1]) };
}

// Devuelve una descartada a Ofertas. Si nunca pasó por la IA, queda para puntuar (ahora o en la próxima búsqueda).
export function recuperar(db, n) {
  const f = db.prepare('SELECT rowid AS n, * FROM ofertas WHERE rowid=?').get(n);
  if (!f) throw new Error(`no existe la oferta #${n}`);
  if (String(f.prefiltro).startsWith('NO')) {
    db.prepare("UPDATE ofertas SET prefiltro=?, estado='recuperada' WHERE rowid=?").run(`OK: recuperada (${String(f.prefiltro).slice(4)})`, n);
  } else {
    db.prepare("UPDATE ofertas SET estado='recuperada' WHERE rowid=?").run(n);
  }
  return db.prepare('SELECT rowid AS n, * FROM ofertas WHERE rowid=?').get(n);
}
