import { useState } from 'react';
import { abrirDatos, api, elegirCarpeta, leerArchivo } from '../api.js';
import { Cabecera, Switch } from '../comp/comunes.jsx';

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
      avisar(err.message, true);
    }
  }
  const auto = (c) => guardar({ auto: { ...cfg.auto, ...c } });
  const limite = (k, v) => guardar({ limites: { ...cfg.limites, [k]: v } });

  const nDias = cfg.auto.dias.filter(Boolean).length;
  const cuando = nDias === 7 ? 'todos los días' : nDias === 5 && cfg.auto.dias.slice(0, 5).every(Boolean) ? 'de lunes a viernes'
    : nDias === 0 ? 'ningún día' : `${nDias} días por semana`;

  return (
    <>
      <Cabecera pantalla="ajustes" ir={ir} derecha={<span className="chico" style={{ color: 'var(--verde)', fontWeight: 500 }}>✓ Los cambios se guardan solos</span>} />
      <main className="contenido">
        <div className="col" style={{ gap: 4 }}>
          <h1>Ajustes</h1>
          <span className="sub">Qué buscás, cuándo busca la app y cuántas veces te postulás a la misma consultora.</span>
        </div>
        <div className="grilla2">
          <section className="tarjeta" style={{ flex: '3 1 560px', minWidth: 0 }} aria-labelledby="t-busq">
            <div className="col" style={{ gap: 4 }}>
              <h2 id="t-busq">Tus búsquedas</h2>
              <span className="sub">Podés tener más de una. Cada búsqueda tiene sus puestos, sus fuentes y su propio CV.</span>
            </div>
            {estado.busquedas.map((b) => <Busqueda key={b.id} b={b} setEstado={setEstado} avisar={avisar} ir={ir} />)}
            <Agregar estado={estado} setEstado={setEstado} avisar={avisar} />
          </section>

          <div className="col" style={{ flex: '2 1 380px', minWidth: 0, gap: 20 }}>
            <section className="tarjeta" aria-labelledby="t-auto">
              <div className="fila entre" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div className="col" style={{ gap: 4 }}>
                  <h2 id="t-auto">Búsqueda automática</h2>
                  <span className="sub">La app busca sola. Nunca se postula sin que confirmes.</span>
                </div>
                <Switch on={cfg.auto.activa} etiqueta="Búsqueda automática" onChange={(v) => auto({ activa: v })} />
              </div>
              {cfg.auto.activa && (
                <>
                  <div className="fila">
                    <label className="campo" style={{ flex: '1 1 140px' }}>Todos los días a las
                      <select value={cfg.auto.hora1} onChange={(e) => auto({ hora1: e.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select>
                    </label>
                    <label className="campo" style={{ flex: '1 1 140px' }}>Si la compu estaba apagada, a las
                      <select value={cfg.auto.hora2} onChange={(e) => auto({ hora2: e.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select>
                    </label>
                  </div>
                  <div className="col">
                    <span className="campo">Días</span>
                    <div className="fila" role="group" aria-label="Días" style={{ gap: 6 }}>
                      {DIAS.map(([l, full], i) => (
                        <button key={full} type="button" className="dia" aria-pressed={cfg.auto.dias[i]} aria-label={full}
                          onClick={() => auto({ dias: cfg.auto.dias.map((x, j) => (j === i ? !x : x)) })}>{l}</button>
                      ))}
                    </div>
                  </div>
                  <span className="chico sub">Busca {cuando} a las {cfg.auto.hora1}. Si a esa hora la compu estaba apagada, lo intenta de nuevo a las {cfg.auto.hora2}.</span>
                </>
              )}
            </section>

            <section className="tarjeta" aria-labelledby="t-lim">
              <h2 id="t-lim">Límites y avisos</h2>
              <Paso titulo="Máximo por consultora" ayuda="Postulaciones en 30 días a la misma consultora, aunque sean puestos distintos."
                valor={cfg.limites.consultora} min={1} max={10} onChange={(v) => limite('consultora', v)} />
              <Paso titulo="Máximo por empresa" ayuda="Postulaciones en 30 días a una misma empresa que contrata directo."
                valor={cfg.limites.empresa} min={1} max={10} onChange={(v) => limite('empresa', v)} />
              <Paso titulo="Puntaje mínimo" ayuda="Las ofertas que no llegan a este puntaje no aparecen en Ofertas."
                valor={cfg.limites.puntaje} min={40} max={95} paso={5} onChange={(v) => limite('puntaje', v)} />
              <Paso titulo="Ofertas a puntuar por búsqueda" ayuda="Cada una es una consulta a la IA. Con IA gratis conviene un número bajo."
                valor={cfg.maxIA} min={5} max={150} paso={5} onChange={(v) => guardar({ maxIA: v })} />
              <div className="fila entre" style={{ flexWrap: 'nowrap' }}>
                <div className="col" style={{ gap: 2 }}>
                  <b>Avisarme si ya me postulé</b>
                  <span className="chico sub">Marca las ofertas repetidas o republicadas.</span>
                </div>
                <Switch on={cfg.avisarRepetidas} etiqueta="Avisarme si ya me postulé" onChange={(v) => guardar({ avisarRepetidas: v })} />
              </div>
            </section>

            <section className="tarjeta" style={{ gap: 10 }} aria-labelledby="t-datos">
              <h2 id="t-datos">Datos y conexiones</h2>
              <button type="button" className="btn enlace" style={{ alignSelf: 'flex-start' }} onClick={() => ir('config')}>Tu CV, Gmail e inteligencia artificial →</button>
              <button type="button" className="btn enlace" style={{ alignSelf: 'flex-start' }} onClick={abrirDatos}>Abrir la carpeta donde se guardan tus datos →</button>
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
        <button type="button" aria-label={`Menos: ${titulo}`} disabled={valor <= min} onClick={() => onChange(Math.max(min, valor - paso))}>−</button>
        <output aria-live="polite">{valor}</output>
        <button type="button" aria-label={`Más: ${titulo}`} disabled={valor >= max} onClick={() => onChange(Math.min(max, valor + paso))}>+</button>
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
    try { await fn(); } catch (e) { avisar(e.message, true); } finally { setOcupado(''); }
  }
  const editar = (c) => hacer('editar', async () => setEstado(await api('editarBusqueda', { id: b.id, ...c })));

  return (
    <div className={`busqueda ${on ? '' : 'pausa'}`}>
      <div className="fila entre">
        <div className="col" style={{ gap: 2 }}>
          <b style={{ fontSize: 16 }}>{b.nombre}</b>
          <span className="chico sub">{b.tienePerfil ? 'Perfil listo' : 'Falta armar el perfil'}{b.cv ? ` · CV: ${b.cv}` : ''}</span>
        </div>
        <div className="fila" style={{ gap: 10 }}>
          <span className="chico" style={{ fontWeight: 600, color: on ? 'var(--azul-osc)' : 'var(--texto-4)' }}>{on ? 'Activa' : 'En pausa'}</span>
          <Switch on={on} etiqueta={`Búsqueda ${b.nombre} activa`} onChange={(v) => editar({ activa: v })} />
        </div>
      </div>
      <div className="col">
        <span className="mini">Puestos</span>
        <div className="fila" style={{ gap: 6 }}>
          {b.puestos.map((p) => (
            <span key={p} className="etiqueta" style={{ fontSize: 13, padding: '5px 6px 5px 10px', gap: 4 }}>{p}
              <button type="button" aria-label={`Quitar ${p}`} style={{ border: 0, background: 'none', padding: '0 4px', color: 'var(--texto-4)' }}
                onClick={() => editar({ puestos: b.puestos.filter((x) => x !== p) })}>×</button>
            </span>
          ))}
          <input className="entrada" style={{ minHeight: 32, width: 170, fontSize: 13 }} placeholder="+ Agregar puesto" aria-label="Agregar puesto"
            value={nuevo} onChange={(e) => setNuevo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && nuevo.trim()) { editar({ puestos: [...b.puestos, nuevo.trim()] }); setNuevo(''); } }} />
        </div>
        <span className="ayuda">Si cambiás los puestos, tocá «Rearmar perfil» para que la IA los tenga en cuenta.</span>
      </div>
      <div className="col">
        <span className="mini">Dónde busca</span>
        <span className="sub">{b.info?.fuentes}</span>
      </div>
      {b.info?.nota && <div className="aviso azul">{b.info.nota}</div>}
      <div className="fila">
        <button type="button" className="btn chico" disabled={!!ocupado}
          onClick={() => hacer('perfil', async () => { setEstado(await api('armarPerfil', { id: b.id })); avisar('Perfil listo.'); })}>
          {ocupado === 'perfil' ? 'Armando…' : b.tienePerfil ? 'Rearmar perfil' : 'Armar perfil con mi CV'}
        </button>
        <label className="btn chico" style={{ cursor: 'pointer' }}>Usar otro CV
          <input type="file" accept="application/pdf,.pdf" className="oculto" onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) hacer('cv', async () => { setEstado(await api('cvDeBusqueda', { id: b.id, archivo: f.name, datos: await leerArchivo(f) })); avisar(`Esta búsqueda usa ${f.name}.`); });
          }} />
        </label>
        <button type="button" className="btn chico" disabled={!!ocupado} title="Trae perfil, historial, CVs y cartas de los agentes de línea de comandos"
          onClick={() => hacer('importar', async () => {
            const carpeta = await elegirCarpeta();
            if (!carpeta) return;
            const r = await api('importarCarpeta', { id: b.id, carpeta });
            setEstado(r);
            avisar(`Importado: ${r.traidos.join(', ')}`);
          })}>Importar del agente anterior</button>
        <button type="button" className="btn chico peligro" disabled={!!ocupado}
          onClick={() => window.confirm(`¿Quitar la búsqueda ${b.nombre}? Sus datos quedan en la carpeta de la app.`)
            && hacer('quitar', async () => setEstado(await api('quitarBusqueda', { id: b.id })))}>Quitar</button>
      </div>
      {!b.tienePerfil && <div className="aviso ambar">Sin perfil, esta búsqueda no puede puntuar ofertas. <button type="button" className="btn enlace" onClick={() => ir('config')}>Cargá tu CV</button></div>}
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
      avisar('Búsqueda agregada. Tocá «Armar perfil con mi CV» para que empiece a buscar.');
      setOtra(false); setNombre(''); setPuestos('');
    } catch (e) {
      avisar(e.message, true);
    }
  }
  return (
    <div className="agregar">
      <h3>Agregar una búsqueda</h3>
      <span className="ayuda">Elegí una carrera: la app propone puestos y fuentes; después los ajustás.</span>
      <div className="fila" style={{ gap: 8 }}>
        {estado.motores.filter((m) => !m.otro && !usados.has(m.motor)).map((m) => (
          <button key={m.motor} type="button" className="chip" onClick={() => agregar(m.motor)}>+ {m.nombre}</button>
        ))}
        <button type="button" className="chip" aria-pressed={otra} onClick={() => setOtra(!otra)}>+ Otra carrera</button>
      </div>
      {otra && (
        <div className="fila" style={{ alignItems: 'flex-end' }}>
          <label className="campo" style={{ flex: '1 1 200px' }}>Carrera
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Por ejemplo: Trabajo social" />
          </label>
          <label className="campo" style={{ flex: '2 1 300px' }}>Puestos (separados por coma)
            <input value={puestos} onChange={(e) => setPuestos(e.target.value)} placeholder="Trabajador social, Acompañante terapéutico" />
          </label>
          <button type="button" className="btn prim" disabled={!nombre.trim() || !puestos.trim()}
            onClick={() => agregar('otro', { nombre: nombre.trim(), puestos: puestos.split(',').map((x) => x.trim()).filter(Boolean) })}>Agregar</button>
        </div>
      )}
    </div>
  );
}
