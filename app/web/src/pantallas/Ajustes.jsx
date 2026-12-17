import { useState } from 'react';
import { abrirDatos, api, elegirCarpeta, leerArchivo } from '../api.js';
import { Cabecera, Switch } from '../comp/comunes.jsx';
import { t } from '../i18n.js';

const DIAS = [['L', 'Lunes'], ['M', 'Martes'], ['M', 'Miércoles'], ['J', 'Jueves'], ['V', 'Viernes'], ['S', 'Sábado'], ['D', 'Domingo']];
const HORAS = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00'];

export default function Ajustes({ estado, setEstado, ir, avisar }) {
  const cfg = estado.config;

  async function guardar(cambios) {
    try {
      const e = await api('guardarConfig', cambios);
      setEstado(e);
      if (e.aviso) avisar(e.aviso, e.aviso.startsWith('No pude'));
    } catch (err) {
      avisar(t(err.message), true);
    }
  }
  const auto = (c) => guardar({ auto: { ...cfg.auto, ...c } });
  const limite = (k, v) => guardar({ limites: { ...cfg.limites, [k]: v } });

  const nDias = cfg.auto.dias.filter(Boolean).length;
  const cuando = nDias === 7 ? t('todos los días') : nDias === 5 && cfg.auto.dias.slice(0, 5).every(Boolean) ? t('de lunes a viernes')
    : nDias === 0 ? t('ningún día') : t('{0} días por semana', [nDias]);

  return (
    <>
      <Cabecera pantalla="ajustes" ir={ir} derecha={<span className="chico" style={{ color: 'var(--verde)', fontWeight: 500 }}>{t('✓ Los cambios se guardan solos')}</span>} />
      <main className="contenido">
        <div className="col" style={{ gap: 4 }}>
          <h1>{t('Ajustes')}</h1>
          <span className="sub">{t('Qué buscás, cuándo busca la app y cuántas veces te postulás a la misma consultora.')}</span>
        </div>
        <div className="grilla2">
          <section className="tarjeta" style={{ flex: '3 1 560px', minWidth: 0 }} aria-labelledby="t-busq">
            <div className="col" style={{ gap: 4 }}>
              <h2 id="t-busq">{t('Tus búsquedas')}</h2>
              <span className="sub">{t('Podés tener más de una. Cada búsqueda tiene sus puestos, sus fuentes y su propio CV.')}</span>
            </div>
            {estado.busquedas.map((b) => <Busqueda key={b.id} b={b} setEstado={setEstado} avisar={avisar} ir={ir} />)}
            <Agregar estado={estado} setEstado={setEstado} avisar={avisar} />
          </section>

          <div className="col" style={{ flex: '2 1 380px', minWidth: 0, gap: 20 }}>
            <section className="tarjeta" aria-labelledby="t-auto">
              <div className="fila entre" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div className="col" style={{ gap: 4 }}>
                  <h2 id="t-auto">{t('Búsqueda automática')}</h2>
                  <span className="sub">{t('La app busca sola. Nunca se postula sin que confirmes.')}</span>
                </div>
                <Switch on={cfg.auto.activa} etiqueta="Búsqueda automática" onChange={(v) => auto({ activa: v })} />
              </div>
              {cfg.auto.activa && (
                <>
                  <div className="fila">
                    <label className="campo" style={{ flex: '1 1 140px' }}>{t('Todos los días a las')}
                      <select value={cfg.auto.hora1} onChange={(e) => auto({ hora1: e.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select>
                    </label>
                    <label className="campo" style={{ flex: '1 1 140px' }}>{t('Si la compu estaba apagada, a las')}
                      <select value={cfg.auto.hora2} onChange={(e) => auto({ hora2: e.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select>
                    </label>
                  </div>
                  <div className="col">
                    <span className="campo">{t('Días')}</span>
                    <div className="fila" role="group" aria-label={t('Días')} style={{ gap: 6 }}>
                      {DIAS.map(([, full], i) => (
                        <button key={full} type="button" className="dia" aria-pressed={cfg.auto.dias[i]} aria-label={t(full)}
                          onClick={() => auto({ dias: cfg.auto.dias.map((x, j) => (j === i ? !x : x)) })}>{t(full)[0]}</button>
                      ))}
                    </div>
                  </div>
                  <span className="chico sub">{t('Busca {0} a las {1}. Si a esa hora la compu estaba apagada, lo intenta de nuevo a las {2}.', [cuando, cfg.auto.hora1, cfg.auto.hora2])}</span>
                </>
              )}
            </section>

            <section className="tarjeta" aria-labelledby="t-lim">
              <h2 id="t-lim">{t('Límites y avisos')}</h2>
              <Paso titulo={t('Máximo por consultora')} ayuda={t('Postulaciones en 30 días a la misma consultora, aunque sean puestos distintos.')}
                valor={cfg.limites.consultora} min={1} max={10} onChange={(v) => limite('consultora', v)} />
              <Paso titulo={t('Máximo por empresa')} ayuda={t('Postulaciones en 30 días a una misma empresa que contrata directo.')}
                valor={cfg.limites.empresa} min={1} max={10} onChange={(v) => limite('empresa', v)} />
              <Paso titulo={t('Puntaje mínimo')} ayuda={t('Las ofertas que no llegan a este puntaje no aparecen en Ofertas.')}
                valor={cfg.limites.puntaje} min={40} max={95} paso={5} onChange={(v) => limite('puntaje', v)} />
              <Paso titulo={t('Ofertas a puntuar por búsqueda')} ayuda={t('Cada una es una consulta a la IA. Con IA gratis conviene un número bajo.')}
                valor={cfg.maxIA} min={5} max={150} paso={5} onChange={(v) => guardar({ maxIA: v })} />
              <div className="fila entre" style={{ flexWrap: 'nowrap' }}>
                <div className="col" style={{ gap: 2 }}>
                  <b>{t('Avisarme si ya me postulé')}</b>
                  <span className="chico sub">{t('Marca las ofertas repetidas o republicadas.')}</span>
                </div>
                <Switch on={cfg.avisarRepetidas} etiqueta="Avisarme si ya me postulé" onChange={(v) => guardar({ avisarRepetidas: v })} />
              </div>
            </section>

            <section className="tarjeta" style={{ gap: 10 }} aria-labelledby="t-datos">
              <h2 id="t-datos">{t('Datos y conexiones')}</h2>
              <button type="button" className="btn enlace" style={{ alignSelf: 'flex-start' }} onClick={() => ir('config')}>{t('Tu CV, Gmail e inteligencia artificial →')}</button>
              <button type="button" className="btn enlace" style={{ alignSelf: 'flex-start' }} onClick={abrirDatos}>{t('Abrir la carpeta donde se guardan tus datos →')}</button>
            </section>
          </div>
        </div>
      </main>
    </>
  );
}

function Paso({ titulo, ayuda, valor, min, max, paso = 1, onChange }) {
  return (
    <div className="fila entre">
      <div className="col" style={{ gap: 2, flex: '1 1 200px' }}>
        <b>{titulo}</b>
        <span className="chico sub">{ayuda}</span>
      </div>
      <div className="stepper">
        <button type="button" aria-label={t('Menos: {0}', [titulo])} disabled={valor <= min} onClick={() => onChange(Math.max(min, valor - paso))}>−</button>
        <output aria-live="polite">{valor}</output>
        <button type="button" aria-label={t('Más: {0}', [titulo])} disabled={valor >= max} onClick={() => onChange(Math.min(max, valor + paso))}>+</button>
      </div>
    </div>
  );
}

function Busqueda({ b, setEstado, avisar, ir }) {
  const [ocupado, setOcupado] = useState('');
  const [nuevo, setNuevo] = useState('');
  const on = b.activa !== false;

  async function hacer(que, fn) {
    setOcupado(que);
    try { await fn(); } catch (e) { avisar(t(e.message), true); } finally { setOcupado(''); }
  }
  const editar = (c) => hacer('editar', async () => setEstado(await api('editarBusqueda', { id: b.id, ...c })));

  return (
    <div className={`busqueda ${on ? '' : 'pausa'}`}>
      <div className="fila entre">
        <div className="col" style={{ gap: 2 }}>
          <b style={{ fontSize: 16 }}>{t(b.nombre)}</b>
          <span className="chico sub">{b.tienePerfil ? t('Perfil listo') : t('Falta armar el perfil')}</span>
        </div>
        <div className="fila" style={{ gap: 10 }}>
          <span className="chico" style={{ fontWeight: 600, color: on ? 'var(--azul-osc)' : 'var(--texto-4)' }}>{on ? t('Activa') : t('En pausa')}</span>
          <Switch on={on} etiqueta={t('Búsqueda {0} activa', [b.nombre])} onChange={(v) => editar({ activa: v })} />
        </div>
      </div>
      <div className="col">
        <span className="mini">{t('Puestos')}</span>
        <div className="fila" style={{ gap: 6 }}>
          {b.puestos.map((p) => (
            <span key={p} className="etiqueta" style={{ fontSize: 13, padding: '5px 6px 5px 10px', gap: 4 }}>{t(p)}
              <button type="button" aria-label={t('Quitar {0}', [p])} style={{ border: 0, background: 'none', padding: '0 4px', color: 'var(--texto-4)' }}
                onClick={() => editar({ puestos: b.puestos.filter((x) => x !== p) })}>×</button>
            </span>
          ))}
          <input className="entrada" style={{ minHeight: 32, width: 170, fontSize: 13 }} placeholder={t('+ Agregar puesto')} aria-label={t('Agregar puesto')}
            value={nuevo} onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && nuevo.trim()) { editar({ puestos: [...b.puestos, nuevo.trim()] }); setNuevo(''); } }} />
        </div>
        <span className="ayuda">{t('Si cambiás los puestos, tocá «Rearmar perfil» para que la IA los tenga en cuenta.')}</span>
      </div>
      <div className="col">
        <span className="mini">{t('Tu CV')}</span>
        {['es', 'en'].map((lang) => (
          <div key={lang} className="fila" style={{ gap: 8 }}>
            <span style={{ minWidth: 110 }}>{lang === 'es' ? t('En castellano:') : t('En inglés:')}</span>
            {b.cvs?.[lang] ? (
              <>
                <b className="chico">{b.cvs[lang]}</b>
                <button type="button" className="btn enlace chico" disabled={!!ocupado}
                  onClick={() => hacer('cv', async () => setEstado(await api('cambiarCv', { id: b.id, idioma: lang, accion: 'mover' })))}>
                  {lang === 'es' ? t('Pasar a inglés') : t('Pasar a castellano')}</button>
                <button type="button" className="btn enlace chico" style={{ color: 'var(--rojo)' }} disabled={!!ocupado}
                  onClick={() => hacer('cv', async () => setEstado(await api('cambiarCv', { id: b.id, idioma: lang, accion: 'quitar' })))}>{t('Quitar')}</button>
              </>
            ) : <span className="chico sub">{t('sin cargar')}</span>}
          </div>
        ))}
        <label className="btn chico" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}>{ocupado === 'cv' ? t('Leyendo tu CV…') : t('Cargar CV')}
          <input type="file" accept="application/pdf,.pdf" className="oculto" onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) {
              hacer('cv', async () => {
                const r = await api('cvDeBusqueda', { id: b.id, archivo: f.name, datos: await leerArchivo(f) });
                setEstado(r);
                avisar(r.idioma === 'en' ? t('Lo cargué como CV en inglés.') : t('Lo cargué como CV en castellano.'));
              });
            }
          }} />
        </label>
        <span className="ayuda">{t('La app detecta el idioma del CV. Con uno solo, las cartas y el CV adjunto van en ese idioma; con los dos, en el idioma de cada oferta.')}</span>
      </div>
      <div className="col">
        <span className="mini">{t('Dónde busca')}</span>
        <span className="sub">{t(b.info?.fuentes || '')}</span>
        <Fuentes b={b} avisar={avisar} />
      </div>
      {b.info?.nota && <div className="aviso azul">{t(b.info.nota)}</div>}
      <div className="fila">
        <button type="button" className="btn chico" disabled={!!ocupado}
          onClick={() => hacer('perfil', async () => { setEstado(await api('armarPerfil', { id: b.id })); avisar(t('Perfil listo.')); })}>
          {ocupado === 'perfil' ? t('Armando…') : b.tienePerfil ? t('Rearmar perfil') : t('Armar perfil con mi CV')}
        </button>
        <button type="button" className="btn chico" disabled={!!ocupado} title={t('Trae perfil, historial, CVs y cartas de los agentes de línea de comandos')}
          onClick={() => hacer('importar', async () => {
            const carpeta = await elegirCarpeta();
            if (!carpeta) return;
            const r = await api('importarCarpeta', { id: b.id, carpeta });
            setEstado(r);
            avisar(t('Importado: {0}', [r.traidos.join(', ')]));
          })}>{t('Importar del agente anterior')}</button>
        <button type="button" className="btn chico peligro" disabled={!!ocupado}
          onClick={() => window.confirm(`¿Quitar la búsqueda ${b.nombre}? Sus datos quedan en la carpeta de la app.`)
            && hacer('quitar', async () => setEstado(await api('quitarBusqueda', { id: b.id })))}>{t('Quitar')}</button>
      </div>
      {!b.tienePerfil && <div className="aviso ambar">{t('Sin perfil, esta búsqueda no puede puntuar ofertas.')} <button type="button" className="btn enlace" onClick={() => ir('config')}>{t('Cargá tu CV')}</button></div>}
    </div>
  );
}

function Agregar({ estado, setEstado, avisar }) {
  const [otra, setOtra] = useState(false);
  const [nombre, setNombre] = useState('');
  const [puestos, setPuestos] = useState('');
  const usados = new Set(estado.busquedas.map((b) => b.motor));
  async function agregar(motor, extra = {}) {
    try {
      setEstado(await api('agregarBusqueda', { motor, ...extra }));
      avisar(t('Búsqueda agregada. Tocá «Armar perfil con mi CV» para que empiece a buscar.'));
      setOtra(false); setNombre(''); setPuestos('');
    } catch (e) {
      avisar(t(e.message), true);
    }
  }
  return (
    <div className="agregar">
      <h3>{t('Agregar una búsqueda')}</h3>
      <span className="ayuda">{t('Elegí una carrera: la app propone puestos y fuentes; después los ajustás.')}</span>
      <div className="fila" style={{ gap: 8 }}>
        {estado.motores.filter((m) => !m.otro && !usados.has(m.motor)).map((m) => (
          <button key={m.motor} type="button" className="chip" onClick={() => agregar(m.motor)}>+ {t(m.nombre)}</button>
        ))}
        <button type="button" className="chip" aria-pressed={otra} onClick={() => setOtra(!otra)}>{t('+ Otra carrera')}</button>
      </div>
      {otra && (
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo" style={{ flex: '1 1 200px' }}>{t('Carrera')}
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t('Por ejemplo: Trabajo social')} />
          </label>
          <label className="campo" style={{ flex: '2 1 300px' }}>{t('Puestos (separados por coma)')}
            <input value={puestos} onChange={(e) => setPuestos(e.target.value)} placeholder={t('Trabajador social, Acompañante terapéutico')} />
          </label>
          <button type="button" className="btn prim" disabled={!nombre.trim() || !puestos.trim()}
            onClick={() => agregar('otro', { nombre: nombre.trim(), puestos: puestos.split(',').map((x) => x.trim()).filter(Boolean) })}>{t('Agregar')}</button>
        </div>
      )}
    </div>
  );
}

function Fuentes({ b, avisar }) {
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState(null);
  const [nombre, setNombre] = useState('');
  const [url, setUrl] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function cargar() {
    try { setDatos(await api('fuentes', { id: b.id })); } catch (e) { avisar(t(e.message), true); }
  }
  async function agregar(e) {
    e.preventDefault();
    setOcupado(true);
    try {
      setDatos(await api('agregarPagina', { id: b.id, nombre, url }));
      setNombre(''); setUrl('');
      avisar(t('Página agregada: se revisa en la próxima búsqueda.'));
    } catch (err) { avisar(t(err.message), true); } finally { setOcupado(false); }
  }
  async function quitar(u) {
    try { setDatos(await api('quitarPagina', { id: b.id, url: u })); } catch (err) { avisar(t(err.message), true); }
  }

  if (!abierto) {
    return <button type="button" className="btn enlace chico" style={{ alignSelf: 'flex-start' }}
      onClick={() => { setAbierto(true); cargar(); }}>{t('Ver cada fuente y cómo salió →')}</button>;
  }
  const fecha = datos?.fecha ? new Date(datos.fecha).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : null;
  return (
    <div className="col" style={{ gap: 8, marginTop: 4 }}>
      <span className="chico sub">{fecha ? t('Última revisión: {0}', [fecha]) : t('Todavía no se hizo ninguna búsqueda con estas fuentes.')}</span>
      {!datos ? <span className="chico sub">{t('Cargando…')}</span> : (
        <ul className="fuentes">
          {agrupar(datos.fuentes).map((f) => (
            <li key={f.nombre + (f.url || '')}>
              <span className={`punto ${f.error || (f.grupo && f.errores === f.grupo) ? 'mal' : f.cantidad === null ? 'nada' : 'bien'}`} aria-hidden="true" />
              <div className="col" style={{ gap: 0, flex: 1, minWidth: 0 }}>
                <span style={{ fontWeight: 600 }}>{t(f.nombre)}{f.propia && <span className="etiqueta" style={{ marginLeft: 8 }}>{t('agregada por vos')}</span>}</span>
                <span className="chico sub">
                  {f.grupo ? (f.cantidad === null ? t('{0} búsquedas · todavía no se revisó', [f.grupo]) : t('{0} búsquedas · {1} avisos encontrados', [f.grupo, f.cantidad]))
                    : f.error ? t('Falló: {0}', [t(f.error)]) : f.cantidad === null ? t('Todavía no se revisó') : t('{0} avisos encontrados', [f.cantidad])}
                  {f.grupo && f.errores > 0 ? ` · ${t('{0} fallaron', [f.errores])}` : ''}
                  {f.url ? ` · ${f.url}` : ''}
                </span>
              </div>
              {f.propia && <button type="button" className="btn enlace chico" style={{ color: 'var(--rojo)' }} onClick={() => quitar(f.url)}>{t('Quitar')}</button>}
            </li>
          ))}
        </ul>
      )}
      {datos?.noCubre && <div className="aviso ambar">{t(datos.noCubre)}</div>}
      <form className="fila" style={{ alignItems: 'flex-end' }} onSubmit={agregar}>
        <label className="campo" style={{ flex: '1 1 180px' }}>{t('Nombre')}
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t('Por ejemplo: Hospital Municipal de Burzaco')} />
        </label>
        <label className="campo" style={{ flex: '2 1 260px' }}>{t('Dirección de la página')}
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
        </label>
        <button type="submit" className="btn" disabled={ocupado || !url.trim()}>{t('Agregar página')}</button>
      </form>
      <span className="ayuda">{t('Sirve para la página «Trabajá con nosotros» o de concursos de un hospital o municipio. La app avisa cuando aparece un llamado nuevo que coincide con esta búsqueda.')}</span>
    </div>
  );
}

// "greenhouse/gitlab", "greenhouse/vercel"… se muestran en una sola fila por portal
const PORTALES = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', getonbrd: 'Get on Board', weworkremotely: 'We Work Remotely', remoteok: 'RemoteOK' };
function agrupar(lista) {
  const salida = [];
  const grupos = new Map();
  for (const f of lista) {
    const m = !f.propia && f.nombre.match(/^([a-z]+)\/(.+)$/);
    if (!m) { salida.push(f); continue; }
    let g = grupos.get(m[1]);
    if (!g) {
      g = { nombre: PORTALES[m[1]] || m[1], grupo: 0, cantidad: null, errores: 0, detalle: [] };
      grupos.set(m[1], g);
      salida.push(g);
    }
    g.grupo += 1;
    g.detalle.push(m[2]);
    if (f.error) g.errores += 1;
    if (f.cantidad !== null && f.cantidad !== undefined) g.cantidad = (g.cantidad || 0) + f.cantidad;
  }
  return salida;
}
