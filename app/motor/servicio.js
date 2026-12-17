// Todo lo que la ventana le puede pedir al motor. Lo usan el proceso principal de Electron (por IPC) y la linea de comandos.
// secretos: { leer(nombre) -> string|null, guardar(nombre, valor) }   agenda: { aplicar(auto) -> string }
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import * as DB from './db.js';
import { correr, esIntermediario, ofertasDescartadas, ofertasRecomendadas, puntuar, recuperar, rubro, RUBROS } from './agente.js';
import { crearIA, PROVEEDORES } from './ia.js';
import { probarGmail } from './fuentes/mail.js';
import { armarMail, enviar, escribirCarta } from './postular.js';
import { detectarIdioma, generar, sugerir, textoPdf } from './perfil.js';
import { hoyISO } from './util.js';
import { CARRERAS } from './rubros/carreras.js';

export class ErrorUsuario extends Error {}

export const MOTORES = [
  { motor: 'programacion', nombre: 'Programación y datos',
    puestos: ['Desarrollador web', 'Full-stack', 'Analista de datos', 'SQL y bases de datos'],
    fuentes: 'Get on Board, We Work Remotely, RemoteOK, páginas de empleo de empresas y tus alertas de LinkedIn, Bumeran, ZonaJobs, Computrabajo, Indeed y Torre.' },
  { motor: 'enfermeria', nombre: 'Salud',
    puestos: ['Enfermero/a profesional', 'Terapia intensiva', 'Guardia'],
    // otras profesiones de la salud: aparecen para tildar, sin marcar
    puestosExtra: ['Médico/a', 'Técnico/a radiólogo/a', 'Kinesiólogo/a', 'Instrumentador/a quirúrgico/a', 'Bioquímico/a', 'Farmacéutico/a', 'Obstétrica/o', 'Psicólogo/a'],
    fuentes: 'Concursos de los hospitales de la Ciudad y de la Provincia, boletines oficiales de municipios de Zona Sur (Quilmes, Lanús, Avellaneda, Berazategui, Florencio Varela) y tus alertas de mail.' },
];
for (const [motor, c] of Object.entries(CARRERAS)) MOTORES.push({ motor, nombre: c.nombre, puestos: c.puestos, fuentes: c.fuentes, nota: c.nota || '' });
MOTORES.push({ motor: 'otro', nombre: 'Otra carrera', puestos: [], fuentes: 'Get on Board y tus alertas de mail, con los puestos que escribas.', otro: true });
export const PROXIMAMENTE = [];

const POR_DEFECTO = {
  nombre: '', idioma: 'es', proveedor: 'claude', gmailUser: '', cv: null, busquedas: [],
  auto: { activa: true, hora1: '09:00', hora2: '15:00', dias: [true, true, true, true, true, true, true] },
  limites: { consultora: 3, empresa: 3, puntaje: 70 },
  avisarRepetidas: true, maxIA: 40, ultimaCorrida: null,
};

export function crearServicio({ datos, secretos, agenda = { aplicar: () => null }, crearIAFn = crearIA, fuentesFn = null }) {
  mkdirSync(datos, { recursive: true });
  const archivoCfg = join(datos, 'config.json');
  const carpetaBusqueda = (id) => {
    if (!/^[a-z]+-[0-9a-f]{6}$/.test(id)) throw new ErrorUsuario('Búsqueda inválida.');
    const d = join(datos, 'busquedas', id);
    mkdirSync(d, { recursive: true });
    return d;
  };

  function leerCfg() {
    const guardada = existsSync(archivoCfg) ? JSON.parse(readFileSync(archivoCfg, 'utf8')) : {};
    const cfg = structuredClone(POR_DEFECTO);
    for (const [k, v] of Object.entries(guardada)) {
      cfg[k] = v && typeof v === 'object' && !Array.isArray(v) && cfg[k] && typeof cfg[k] === 'object' ? { ...cfg[k], ...v } : v;
    }
    // Enfermería pasó a llamarse Salud (abarca médicos, técnicos, kinesiólogos, etc.)
    for (const b of cfg.busquedas || []) if (b.motor === 'enfermeria' && b.nombre === 'Enfermería') b.nombre = 'Salud';
    return cfg;
  }
  function guardarCfg(cfg) {
    writeFileSync(`${archivoCfg}.tmp`, JSON.stringify(cfg, null, 2));
    renameSync(`${archivoCfg}.tmp`, archivoCfg);
  }
  const busqueda = (cfg, id) => {
    const b = cfg.busquedas.find((x) => x.id === id);
    if (!b) throw new ErrorUsuario('No existe esa búsqueda.');
    return b;
  };
  const perfilDe = (b) => {
    const f = join(carpetaBusqueda(b.id), 'perfil.json');
    if (!existsSync(f)) throw new ErrorUsuario('Esta búsqueda todavía no tiene perfil: cargá tu CV en Configuración.');
    return JSON.parse(readFileSync(f, 'utf8'));
  };
  // CVs de una búsqueda por idioma: { es: 'archivo.pdf', en: 'archivo.pdf' } (uno o los dos)
  const leerPerfil = (b) => {
    const f = join(carpetaBusqueda(b.id), 'perfil.json');
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  };
  function cvsDe(b, perfil = leerPerfil(b)) {
    if (b.cvs) return b.cvs;
    if (b.cv) return { es: b.cv };
    const f = perfil?.identity?.cv_files || {};
    if (f.es && f.en && f.es !== f.en) return { es: f.es, en: f.en };
    return f.es || f.en ? { es: f.es || f.en } : {};
  }
  // Idioma de la carta y del CV adjunto: si hay un solo CV, ese; con los dos, el de la oferta
  function idiomaPara(b, perfil, analisis) {
    const hay = ['es', 'en'].filter((l) => cvsDe(b, perfil)[l]);
    if (hay.length === 1) return hay[0];
    return ['es', 'en'].includes(analisis?.idioma_cv) ? analisis.idioma_cv : 'es';
  }
  function sincronizarPerfil(b) {
    const f = join(carpetaBusqueda(b.id), 'perfil.json');
    if (!existsSync(f)) return;
    const p = JSON.parse(readFileSync(f, 'utf8'));
    const c = cvsDe(b, p);
    p.identity = { ...(p.identity || {}), cv_files: { es: c.es || c.en || '', en: c.en || c.es || '' } };
    writeFileSync(f, JSON.stringify(p, null, 2));
  }
  const abrirDb = (b) => DB.abrir(join(carpetaBusqueda(b.id), 'ofertas.db'));
  const conDb = (b, fn) => {
    const db = abrirDb(b);
    try { return fn(db); } finally { db.close(); }
  };
  const ia = (cfg, opcional = false) => {
    const clave = secretos.leer(`api_${cfg.proveedor}`);
    if (!clave) {
      if (opcional) return null;
      throw new ErrorUsuario(`Falta la API key de ${PROVEEDORES[cfg.proveedor].nombre}: cargala en Configuración.`);
    }
    return crearIAFn({ proveedor: cfg.proveedor, clave });
  };
  const gmail = (cfg) => (cfg.gmailUser && secretos.leer('gmail') ? { usuario: cfg.gmailUser, clave: secretos.leer('gmail') } : null);

  function estado() {
    const cfg = leerCfg();
    return {
      config: { ...cfg, busquedas: undefined },
      busquedas: cfg.busquedas.map((b) => ({ ...b, cvs: cvsDe(b), tienePerfil: existsSync(join(carpetaBusqueda(b.id), 'perfil.json')),
        info: MOTORES.find((m) => m.motor === b.motor) })),
      claves: Object.fromEntries(Object.keys(PROVEEDORES).map((p) => [p, Boolean(secretos.leer(`api_${p}`))])),
      gmail: Boolean(secretos.leer('gmail')),
      motores: MOTORES, proximamente: PROXIMAMENTE, corrida: corrida.estado(), datos,
    };
  }

  // -------------------------------------------------------------- corridas (una a la vez)
  // Mientras busca, deja un archivo "buscando.json" con el progreso: así la ventana también ve
  // la búsqueda automática, que corre en otro proceso.
  const archivoBuscando = join(datos, 'buscando.json');
  const corrida = {
    activa: false, lineas: [], inicio: null, fin: null, progreso: null, resumen: null,
    estado() {
      if (!this.activa) {
        const externa = corridaExterna();
        if (externa) return externa;
      }
      return { activa: this.activa, lineas: this.lineas.slice(-300), inicio: this.inicio, fin: this.fin,
        progreso: this.progreso, resumen: this.resumen, externa: false };
    },
  };
  function corridaExterna() {
    if (!existsSync(archivoBuscando)) return null;
    try {
      const c = JSON.parse(readFileSync(archivoBuscando, 'utf8'));
      if (c.pid === process.pid) return null;
      const vieja = Date.now() - Date.parse(c.inicio) > 3 * 3600000;
      let viva = true;
      try { process.kill(c.pid, 0); } catch (e) { viva = e.code === 'EPERM'; }
      if (vieja || !viva) { rmSync(archivoBuscando, { force: true }); return null; }
      return { ...c, activa: true, externa: true };
    } catch {
      return null;
    }
  }
  function anotarProgreso(linea) {
    const p = corrida.progreso || { busqueda: '', n: 0, total: 0, fase: 'fuentes', actual: 0, deTotal: 0, nuevas: 0 };
    let m;
    if ((m = linea.match(/^== (.+) ==$/))) Object.assign(p, { busqueda: m[1], n: p.n + 1, fase: 'fuentes', actual: 0, deTotal: 0 });
    else if ((m = linea.match(/^\s*\[(\d+)\/(\d+)\]/))) Object.assign(p, { fase: 'puntaje', actual: +m[1], deTotal: +m[2] });
    else if ((m = linea.match(/^(\d+) nuevas pasan el filtro/))) { p.nuevas += +m[1]; p.fase = 'filtro'; }
    corrida.progreso = p;
  }

  async function buscar(soloId = null, log = null) {
    if (corrida.activa) throw new ErrorUsuario('Ya hay una búsqueda en curso.');
    if (corridaExterna()) throw new ErrorUsuario('La búsqueda automática está en curso: esperá a que termine.');
    Object.assign(corrida, { activa: true, lineas: [], inicio: new Date().toISOString(), fin: null, progreso: null, resumen: null });
    let guardado = 0;
    const puntajes = []; // de todas las búsquedas, para que el aviso final diga cuántas llegaron al mínimo
    const anotar = (t) => {
      corrida.lineas.push(String(t));
      anotarProgreso(String(t));
      log?.(t);
      if (Date.now() - guardado > 1000) { // como mucho una escritura por segundo
        guardado = Date.now();
        try {
          writeFileSync(archivoBuscando, JSON.stringify({ pid: process.pid, inicio: corrida.inicio, progreso: corrida.progreso,
            lineas: corrida.lineas.slice(-80) }));
        } catch { /* sin acceso al disco: no es grave */ }
      }
    };
    try {
      const cfg = leerCfg();
      const activas = cfg.busquedas.filter((b) => b.activa !== false && (!soloId || b.id === soloId));
      corrida.progreso = { busqueda: '', n: 0, total: activas.length, fase: 'fuentes', actual: 0, deTotal: 0, nuevas: 0 };
      if (!activas.length) anotar('No hay búsquedas activas.');
      const iaCfg = ia(cfg, true);
      if (!iaCfg) anotar('Sin API key: busca y filtra, pero no calcula puntajes.');
      for (const b of activas) {
        anotar(`== ${b.nombre} ==`);
        let perfil;
        try { perfil = perfilDe(b); } catch (e) { anotar(e.message); continue; }
        const dir = carpetaBusqueda(b.id);
        const archivoMemoria = join(dir, 'memoria.json');
        const memoria = existsSync(archivoMemoria) ? JSON.parse(readFileSync(archivoMemoria, 'utf8')) : {};
        const r = await conDbAsync(b, (db) => correr({ motor: b.motor, perfil, db, ia: iaCfg, gmail: gmail(cfg), maxIA: cfg.maxIA,
          log: anotar, fuentes: fuentesFn?.(b.motor), busqueda: b, idioma: cfg.idioma, memoria }));
        if (Array.isArray(r.puntajes)) puntajes.push(...r.puntajes);
        writeFileSync(archivoMemoria, JSON.stringify(memoria));
        writeFileSync(join(dir, 'fuentes.json'), JSON.stringify({ fecha: new Date().toISOString(), fuentes: r.fuentes || [] }));
      }
      const c = leerCfg();
      c.ultimaCorrida = hoyISO();
      guardarCfg(c);
    } catch (e) {
      anotar(`ERROR: ${e.message}`);
    } finally {
      corrida.activa = false;
      corrida.fin = new Date().toISOString();
      corrida.resumen = { nuevas: corrida.progreso?.nuevas || 0, puntajes };
      rmSync(archivoBuscando, { force: true });
    }
    return corrida.estado();
  }
  async function conDbAsync(b, fn) {
    const db = abrirDb(b);
    try { return await fn(db); } finally { db.close(); }
  }

  // -------------------------------------------------------------- acciones
  const acciones = {
    estado: () => estado(),

    guardarConfig: (body) => {
      const cfg = leerCfg();
      const cambioAuto = body.auto && JSON.stringify({ ...cfg.auto, ...body.auto }) !== JSON.stringify(cfg.auto);
      for (const k of ['nombre', 'idioma', 'proveedor', 'gmailUser', 'limites', 'auto', 'avisarRepetidas', 'maxIA']) {
        if (k in body) cfg[k] = body[k] && typeof body[k] === 'object' && !Array.isArray(body[k]) ? { ...cfg[k], ...body[k] } : body[k];
      }
      if (!PROVEEDORES[cfg.proveedor]) throw new ErrorUsuario('Proveedor de IA desconocido.');
      guardarCfg(cfg);
      return { ...estado(), aviso: cambioAuto ? agenda.aplicar(cfg.auto) : null };
    },

    guardarSecretos: (body) => {
      for (const [k, v] of Object.entries(body)) {
        if (k === 'gmail') secretos.guardar(k, String(v || '').replace(/\s/g, ''));
        else if (k.startsWith('api_') && PROVEEDORES[k.slice(4)]) secretos.guardar(k, String(v || '').trim());
      }
      return estado();
    },

    probarIA: async () => {
      try {
        const r = await ia(leerCfg()).preguntar('Responde solo: OK', 50);
        return { ok: true, respuesta: r.trim() };
      } catch (e) {
        throw new ErrorUsuario(e instanceof ErrorUsuario ? e.message : `La API key no funcionó: ${e.message}`);
      }
    },

    probarGmail: async () => {
      const g = gmail(leerCfg());
      if (!g) throw new ErrorUsuario('Completá tu Gmail y la contraseña de aplicación.');
      try {
        await probarGmail(g.usuario, g.clave);
        return { ok: true };
      } catch (e) {
        throw new ErrorUsuario(`Gmail no aceptó los datos: ${e.message}`);
      }
    },

    cargarCv: async ({ archivo, datos: bytes }) => {
      const nombre = basename(String(archivo || 'cv.pdf')).replace(/[^\w.\- ]/g, '_').slice(0, 120);
      if (!nombre.toLowerCase().endsWith('.pdf')) throw new ErrorUsuario('El CV tiene que ser un PDF.');
      mkdirSync(join(datos, 'cvs'), { recursive: true });
      const ruta = join(datos, 'cvs', nombre);
      writeFileSync(ruta, Buffer.from(bytes));
      let texto = '';
      try { texto = await textoPdf(ruta); } catch { texto = ''; }
      writeFileSync(join(datos, 'cv.txt'), texto);
      const cfg = leerCfg();
      cfg.cv = nombre;
      cfg.cvIdioma = detectarIdioma(texto);
      guardarCfg(cfg);
      let sugerencia = null;
      const cliente = ia(cfg, true);
      if (texto && cliente) {
        try { sugerencia = await sugerir(cliente, texto, MOTORES); } catch (e) { sugerencia = { error: e.message }; }
      }
      return { archivo: nombre, leido: Boolean(texto), idioma: cfg.cvIdioma, sugerencia };
    },

    agregarBusqueda: ({ motor, nombre, puestos }) => {
      const info = MOTORES.find((m) => m.motor === motor);
      if (!info) throw new ErrorUsuario('Esa carrera todavía no tiene motor de búsqueda.');
      if (motor === 'otro' && (!String(nombre || '').trim() || !puestos?.length)) throw new ErrorUsuario('Escribí el nombre de la carrera y al menos un puesto.');
      const cfg = leerCfg();
      const id = `${motor}-${randomBytes(3).toString('hex')}`;
      if (motor !== 'otro' && cfg.busquedas.some((x) => x.motor === motor)) throw new ErrorUsuario(`Ya tenés una búsqueda de ${info.nombre}.`);
      cfg.busquedas.push({ id, motor, nombre: nombre || info.nombre, activa: true, puestos: puestos?.length ? puestos : info.puestos });
      guardarCfg(cfg);
      return { ...estado(), id };
    },

    editarBusqueda: ({ id, ...cambios }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      for (const k of ['activa', 'puestos', 'nombre']) if (k in cambios) b[k] = cambios[k];
      guardarCfg(cfg);
      return estado();
    },

    quitarBusqueda: ({ id }) => {
      const cfg = leerCfg();
      busqueda(cfg, id);
      cfg.busquedas = cfg.busquedas.filter((b) => b.id !== id);
      guardarCfg(cfg);
      return estado();
    },

    armarPerfil: async ({ id, preferencias }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const dir = carpetaBusqueda(b.id);
      // el perfil se arma con el CV de esta búsqueda; si no tiene, con el CV principal
      let cvs = cvsDe(b);
      if (!cvs.es && !cvs.en) {
        if (!cfg.cv) throw new ErrorUsuario('Primero cargá tu CV.');
        const principal = join(datos, 'cv.txt');
        const lang = cfg.cvIdioma || 'es';
        copyFileSync(join(datos, 'cvs', cfg.cv), join(dir, cfg.cv));
        if (existsSync(principal)) copyFileSync(principal, join(dir, `cv-${lang}.txt`));
        b.cvs = { [lang]: cfg.cv };
        delete b.cv;
        guardarCfg(cfg);
        cvs = b.cvs;
      }
      let cvTexto = '';
      for (const lang of ['es', 'en']) {
        const f = join(dir, `cv-${lang}.txt`);
        if (cvs[lang] && !cvTexto) {
          if (!existsSync(f)) { try { writeFileSync(f, await textoPdf(join(dir, cvs[lang]))); } catch { /* PDF ilegible */ } }
          if (existsSync(f)) cvTexto = readFileSync(f, 'utf8');
        }
      }
      if (!cvTexto) throw new ErrorUsuario('No pude leer el texto del CV (¿es un PDF escaneado?).');
      try {
        const p = await generar(ia(cfg), b.motor, { cvTexto, cvArchivo: cvs.es || cvs.en, puestos: b.puestos, nombre: cfg.nombre, preferencias });
        writeFileSync(join(dir, 'perfil.json'), JSON.stringify(p, null, 2));
        sincronizarPerfil(b);
      } catch (e) {
        throw new ErrorUsuario(e instanceof ErrorUsuario ? e.message : `No pude armar el perfil: ${e.message}`);
      }
      return estado();
    },

    // Carga un CV en una búsqueda. Si no se indica el idioma, se detecta leyendo el PDF.
    cvDeBusqueda: async ({ id, archivo, datos: bytes, idioma }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const nombre = basename(String(archivo || '')).replace(/[^\w.\- ]/g, '_').slice(0, 120);
      if (!nombre.toLowerCase().endsWith('.pdf')) throw new ErrorUsuario('El CV tiene que ser un PDF.');
      const dir = carpetaBusqueda(b.id);
      writeFileSync(join(dir, nombre), Buffer.from(bytes));
      let texto = '';
      try { texto = await textoPdf(join(dir, nombre)); } catch { texto = ''; }
      const lang = ['es', 'en'].includes(idioma) ? idioma : detectarIdioma(texto);
      writeFileSync(join(dir, `cv-${lang}.txt`), texto);
      b.cvs = { ...cvsDe(b), [lang]: nombre };
      delete b.cv;
      guardarCfg(cfg);
      sincronizarPerfil(b);
      return { ...estado(), idioma: lang, archivo: nombre };
    },

    // Quita el CV de un idioma o lo pasa al otro idioma (si la detección se equivocó)
    cambiarCv: ({ id, idioma, accion }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const cvs = { ...cvsDe(b) };
      if (!cvs[idioma]) throw new ErrorUsuario('No hay CV en ese idioma.');
      const dir = carpetaBusqueda(b.id);
      const otro = idioma === 'es' ? 'en' : 'es';
      if (accion === 'mover') {
        [cvs[idioma], cvs[otro]] = [cvs[otro], cvs[idioma]];
        const [a, z] = [join(dir, `cv-${idioma}.txt`), join(dir, `cv-${otro}.txt`)];
        const ta = existsSync(a) ? readFileSync(a) : null;
        const tz = existsSync(z) ? readFileSync(z) : null;
        if (ta) writeFileSync(z, ta);
        if (tz) writeFileSync(a, tz);
      } else {
        delete cvs[idioma];
      }
      for (const l of ['es', 'en']) if (!cvs[l]) delete cvs[l];
      b.cvs = cvs;
      delete b.cv;
      guardarCfg(cfg);
      sincronizarPerfil(b);
      return estado();
    },

    // Trae perfil.json, ofertas.db, CVs y cartas de una carpeta de los agentes de Python.
    importarCarpeta: ({ id, carpeta }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const origen = resolve(String(carpeta || ''));
      if (!existsSync(join(origen, 'perfil.json'))) throw new ErrorUsuario('En esa carpeta no hay un perfil.json del agente.');
      const dir = carpetaBusqueda(b.id);
      const traidos = [];
      for (const f of ['perfil.json', 'ofertas.db']) {
        if (existsSync(join(origen, f))) { copyFileSync(join(origen, f), join(dir, f)); traidos.push(f); }
      }
      for (const f of readdirSync(origen).filter((x) => x.toLowerCase().endsWith('.pdf'))) {
        copyFileSync(join(origen, f), join(dir, f));
        traidos.push(f);
      }
      if (existsSync(join(origen, 'cartas'))) { cpSync(join(origen, 'cartas'), join(dir, 'cartas'), { recursive: true }); traidos.push('cartas/'); }
      conDb(b, () => null); // agrega las columnas nuevas a la base importada
      delete b.cvs;
      delete b.cv;
      b.cvs = cvsDe(b); // toma los CVs (castellano / inglés) del perfil importado
      guardarCfg(cfg);
      return { ...estado(), traidos };
    },

    buscar: ({ id } = {}) => {
      if (corrida.activa) throw new ErrorUsuario('Ya hay una búsqueda en curso.');
      if (corridaExterna()) throw new ErrorUsuario('La búsqueda automática está en curso: esperá a que termine.');
      buscar(id || null).catch(() => {}); // sigue en segundo plano; la ventana consulta "corrida"
      return corrida.estado();
    },

    corrida: () => corrida.estado(),

    ofertas: ({ id }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      return { ofertas: conDb(b, (db) => ofertasRecomendadas(db, b.motor, {
        puntajeMin: cfg.limites.puntaje, topes: cfg.limites, avisarRepetidas: cfg.avisarRepetidas })) };
    },

    // Qué fuentes revisa esta búsqueda y cómo salió cada una en la última búsqueda
    fuentes: ({ id }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const r = rubro(b.motor, b);
      const f = join(carpetaBusqueda(b.id), 'fuentes.json');
      const ultima = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
      const configuradas = [...r.fuentes({}).map(([nombre]) => ({ nombre, propia: false })),
        ...(b.paginas || []).map((p) => ({ nombre: p.nombre, url: p.url, propia: true })),
        ...(r.EMPRESAS.alertas_mail?.activo ? [{ nombre: 'alertas de Gmail', propia: false }] : [])];
      const porNombre = new Map((ultima?.fuentes || []).map((x) => [x.nombre, x]));
      return {
        fecha: ultima?.fecha || null,
        fuentes: configuradas.map((c) => ({ ...c, ...(porNombre.get(c.nombre) || { cantidad: null, error: null }) })),
        noCubre: r.NO_CUBRE || '',
      };
    },

    agregarPagina: ({ id, nombre, url }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      let u;
      try { u = new URL(String(url || '').trim()); } catch { throw new ErrorUsuario('La dirección no es válida: copiala desde el navegador (empieza con https://).'); }
      if (!/^https?:$/.test(u.protocol)) throw new ErrorUsuario('La dirección tiene que empezar con https://');
      const n = String(nombre || '').trim() || u.hostname;
      b.paginas = [...(b.paginas || []).filter((p) => p.url !== u.href), { nombre: n.slice(0, 80), url: u.href, ubicacion: '' }];
      guardarCfg(cfg);
      return { ...estado(), ...acciones.fuentes({ id }) };
    },

    quitarPagina: ({ id, url }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      b.paginas = (b.paginas || []).filter((p) => p.url !== url);
      guardarCfg(cfg);
      return { ...estado(), ...acciones.fuentes({ id }) };
    },

    descartadas: ({ id }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      return conDb(b, (db) => ofertasDescartadas(db, { puntajeMin: cfg.limites.puntaje }));
    },

    // La saca de Descartadas. Si nunca la vio la IA, la puntúa ahora (si hay key) para que aparezca en Ofertas.
    recuperar: async ({ id, n }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      return conDbAsync(b, async (db) => {
        const f = recuperar(db, n);
        if (f.puntaje !== null && f.puntaje !== undefined) return { ok: true, puntuada: true };
        const cliente = ia(cfg, true);
        if (!cliente) return { ok: true, puntuada: false };
        try {
          const o = { id: f.id, fuente: f.fuente, empresa: f.empresa, titulo: f.titulo, ubicacion: f.ubicacion, url: f.url,
            descripcion: f.descripcion || '', extra: JSON.parse(f.extra || '{}') };
          DB.guardarPuntaje(db, f.id, await puntuar(cliente, b.motor, perfilDe(b), o, b, cfg.idioma));
          return { ok: true, puntuada: true };
        } catch {
          return { ok: true, puntuada: false };
        }
      });
    },

    escribirCarta: async ({ id, n }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const perfil = perfilDe(b);
      const cliente = ia(cfg);
      return conDbAsync(b, async (db) => {
        const f = DB.fila(db, n);
        const a = JSON.parse(f.analisis || '{}');
        let carta;
        try {
          carta = await escribirCarta(cliente, perfil, { empresa: f.empresa, titulo: f.titulo, descripcion: f.descripcion || '' },
            { ...a, idioma_cv: idiomaPara(b, perfil, a) },
            esIntermediario(b.motor, f.empresa, a));
        } catch (e) {
          throw new ErrorUsuario(`No pude escribir la carta: ${e.message}`);
        }
        db.prepare('UPDATE ofertas SET carta=? WHERE rowid=?').run(JSON.stringify(carta), n);
        return { carta };
      });
    },

    enviarMail: async ({ id, n, destino, asunto, cuerpo }) => {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(destino || ''))) throw new ErrorUsuario('El mail de destino no es válido.');
      if (!asunto || !cuerpo) throw new ErrorUsuario('Falta el asunto o el texto del mail.');
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const perfil = perfilDe(b);
      const g = gmail(cfg);
      if (!g) throw new ErrorUsuario('Falta conectar Gmail en Configuración.');
      return conDbAsync(b, async (db) => {
        const f = DB.fila(db, n);
        const a = JSON.parse(f.analisis || '{}');
        const cvs = cvsDe(b, perfil);
        const cv = join(carpetaBusqueda(b.id), basename(cvs[idiomaPara(b, perfil, a)] || cvs.es || cvs.en || ''));
        if (!existsSync(cv) || !cv.toLowerCase().endsWith('.pdf')) throw new ErrorUsuario('No encuentro el CV de esta búsqueda: cargalo de nuevo en Ajustes.');
        try {
          await enviar(armarMail(g.usuario, destino, asunto, cuerpo, cv), g);
        } catch (e) {
          throw new ErrorUsuario(`No se pudo enviar: ${e.message}`);
        }
        DB.marcar(db, n, 'postulada', 'Mail');
        return { ok: true, cv: basename(cv) };
      });
    },

    marcar: ({ id, n, estado: est, via }) => {
      const b = busqueda(leerCfg(), id);
      conDb(b, (db) => DB.marcar(db, n, est, via || null));
      return { ok: true };
    },

    postulaciones: ({ id }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      return conDb(b, (db) => {
        const ps = DB.postulaciones(db);
        const consultoras = {};
        for (const p of ps) {
          if (esIntermediario(b.motor, p.empresa) && p.dias !== null && p.dias <= 30) consultoras[p.empresa] = (consultoras[p.empresa] || 0) + 1;
        }
        return { postulaciones: ps, consultoras, limites: cfg.limites };
      });
    },

    registrarPostulacion: ({ id, empresa, titulo, via, url }) => {
      if (!String(empresa || '').trim() || !String(titulo || '').trim()) throw new ErrorUsuario('Completá empresa y puesto.');
      const b = busqueda(leerCfg(), id);
      conDb(b, (db) => DB.registrarExterna(db, empresa.trim(), titulo.trim(), via || 'Otro', url || ''));
      return acciones.postulaciones({ id });
    },

    actualizarPostulacion: ({ id, n, estado: est, paso }) => {
      const b = busqueda(leerCfg(), id);
      conDb(b, (db) => DB.actualizarPostulacion(db, n, { estado: est, paso }));
      return acciones.postulaciones({ id });
    },

    seguimiento: async ({ id, n }) => {
      const cfg = leerCfg();
      const b = busqueda(cfg, id);
      const p = conDb(b, (db) => DB.postulaciones(db)).find((x) => x.n === n);
      if (!p) throw new ErrorUsuario('No existe esa postulación.');
      const texto = await ia(cfg).preguntar(
        `Escribí un mensaje de seguimiento corto (4 a 6 líneas), amable y profesional, de ${cfg.nombre || 'el candidato'} `
        + `para ${p.empresa}, sobre su postulación al puesto '${p.titulo}' enviada el ${p.fecha}. `
        + 'Que reafirme el interés y pregunte por los próximos pasos. Sin corchetes ni datos inventados. '
        + (cfg.idioma === 'en' ? 'Escribilo en inglés. ' : '') + 'Respondé solo el texto del mensaje.', 1500);
      return { mensaje: texto.trim() };
    },
  };

  async function llamar(nombre, body = {}) {
    const fn = acciones[nombre];
    if (!fn) throw new ErrorUsuario('Acción desconocida.');
    return fn(body || {});
  }

  return { llamar, buscar, leerCfg, guardarCfg, estado, rubros: Object.keys(RUBROS) };
}
