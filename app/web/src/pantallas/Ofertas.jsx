import { useCallback, useEffect, useMemo, useState } from 'react';
import { abrir, api } from '../api.js';
import { Cabecera, colorPuntaje, Modal, Pestanas } from '../comp/comunes.jsx';

const FILTROS = [
  ['todas', 'Todas'], ['cierra', 'Por cerrar'], ['mail', 'Aceptan mail'], ['directas', 'Sin consultoras'],
];

export function useCorrida(estado, recargar) {
  const [corrida, setCorrida] = useState(estado.corrida);
  useEffect(() => {
    if (!corrida.activa) return undefined;
    const t = setInterval(async () => {
      const c = await api('corrida');
      setCorrida(c);
      if (!c.activa) recargar();
    }, 1200);
    return () => clearInterval(t);
  }, [corrida.activa, recargar]);
  return [corrida, setCorrida];
}

export default function Ofertas({ estado, recargar, ir, avisar, busquedaId, setBusquedaId }) {
  const [ofertas, setOfertas] = useState(null);
  const [filtro, setFiltro] = useState('todas');
  const [selN, setSelN] = useState(null);
  const [corrida, setCorrida] = useCorrida(estado, recargar);
  const [verLog, setVerLog] = useState(false);
  const b = estado.busquedas.find((x) => x.id === busquedaId);

  const cargar = useCallback(async () => {
    if (!busquedaId) return;
    try {
      setOfertas((await api('ofertas', { id: busquedaId })).ofertas);
    } catch (e) {
      avisar(e.message, true);
    }
  }, [busquedaId, avisar]);

  useEffect(() => { setOfertas(null); setSelN(null); cargar(); }, [cargar]);
  useEffect(() => { if (!corrida.activa && corrida.fin) cargar(); }, [corrida.activa, corrida.fin, cargar]);

  const visibles = useMemo(() => (ofertas || []).filter((o) => (
    filtro === 'todas' || (filtro === 'cierra' && o.diasCierre !== null && o.diasCierre <= 7)
    || (filtro === 'mail' && o.mails.length) || (filtro === 'directas' && !o.consultora))), [ofertas, filtro]);
  const sel = visibles.find((o) => o.n === selN) || visibles[0];

  async function buscarAhora() {
    try {
      setCorrida(await api('buscar', {}));
      setVerLog(true);
    } catch (e) {
      avisar(e.message, true);
    }
  }

  const quitar = (n) => {
    setOfertas((os) => os.filter((o) => o.n !== n));
    setSelN(null);
  };

  if (!b) {
    return (
      <>
        <Cabecera pantalla="ofertas" ir={ir} />
        <main className="contenido"><div className="tarjeta vacio">Todavía no tenés búsquedas. <button type="button" className="btn enlace" onClick={() => ir('config')}>Configurá la primera</button>.</div></main>
      </>
    );
  }

  return (
    <>
      <Cabecera pantalla="ofertas" ir={ir} derecha={
        <button type="button" className="btn prim" onClick={buscarAhora} disabled={corrida.activa}>
          {corrida.activa ? 'Buscando…' : 'Buscar ahora'}
        </button>} />
      <main className="contenido">
        <div className="titulo-pag">
          <div className="col" style={{ gap: 4 }}>
            <h1>Ofertas</h1>
            <span className="sub">{ofertas ? `${ofertas.length} ${ofertas.length === 1 ? 'recomendada' : 'recomendadas'} con puntaje ${estado.config.limites.puntaje} o más` : 'Cargando…'}
              {estado.config.ultimaCorrida ? ` · última búsqueda: ${estado.config.ultimaCorrida.split('-').reverse().join('/')}` : ''}</span>
          </div>
          {estado.busquedas.length > 1 && (
            <Pestanas etiqueta="Búsqueda" valor={busquedaId} onChange={setBusquedaId}
              items={estado.busquedas.map((x) => ({ id: x.id, label: x.nombre }))} />
          )}
        </div>

        {(corrida.activa || verLog) && corrida.lineas.length > 0 && (
          <section className="tarjeta" style={{ gap: 10 }} aria-live="polite">
            <div className="fila entre">
              <h3>{corrida.activa ? 'Buscando ofertas…' : 'Búsqueda terminada'}</h3>
              {!corrida.activa && <button type="button" className="btn chico" onClick={() => setVerLog(false)}>Ocultar</button>}
            </div>
            <div className="consola">{corrida.lineas.slice(-60).join('\n')}</div>
          </section>
        )}

        {!b.tienePerfil && (
          <div className="aviso ambar">Esta búsqueda todavía no tiene perfil. <button type="button" className="btn enlace" onClick={() => ir('config')}>Cargá tu CV</button></div>
        )}

        <div className="fila" role="group" aria-label="Filtros">
          {FILTROS.map(([id, label]) => (
            <button key={id} type="button" className="chip solido" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label}</button>
          ))}
        </div>

        {ofertas && !visibles.length ? (
          <div className="tarjeta vacio">
            {ofertas.length ? 'Ninguna oferta coincide con este filtro.' : 'Todavía no hay ofertas recomendadas. Tocá "Buscar ahora" o esperá la búsqueda automática.'}
          </div>
        ) : (
          <div className="dos-paneles">
            <div className="lista">
              {visibles.map((o) => (
                <button key={o.n} type="button" className="oferta" aria-pressed={sel?.n === o.n} onClick={() => setSelN(o.n)}>
                  <span className="puntaje" style={{ background: colorPuntaje(o.puntaje) }} aria-label={`Puntaje ${o.puntaje}`}>{o.puntaje}</span>
                  <span className="col" style={{ gap: 4, minWidth: 0 }}>
                    <b style={{ lineHeight: 1.35 }}>{o.titulo}</b>
                    <span className="chico sub">{o.empresa}{o.ubicacion ? ` · ${o.ubicacion}` : ''}</span>
                    <span className="fila" style={{ gap: 6 }}>
                      {o.modalidad && o.modalidad !== 'desconocido' && <span className="etiqueta">{o.modalidad}</span>}
                      {o.mails.length > 0 && <span className="etiqueta azul">acepta mail</span>}
                      {o.consultora && <span className="etiqueta">consultora</span>}
                      {o.diasCierre !== null && o.diasCierre <= 7 && <span className="etiqueta rojo">cierra en {o.diasCierre} d</span>}
                      {o.previas.length > 0 && <span className="etiqueta ambar">ya te postulaste</span>}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {sel && <Detalle key={sel.n} o={sel} b={b} estado={estado} avisar={avisar} quitar={quitar} recargarOfertas={cargar} />}
          </div>
        )}
      </main>
    </>
  );
}

function Detalle({ o, b, estado, avisar, quitar }) {
  const [carta, setCarta] = useState(o.carta);
  const [ocupado, setOcupado] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [destino, setDestino] = useState(o.mails[0] || '');

  async function escribir() {
    setOcupado('carta');
    try {
      setCarta((await api('escribirCarta', { id: b.id, n: o.n })).carta);
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setOcupado('');
    }
  }

  async function marcar(est) {
    try {
      await api('marcar', { id: b.id, n: o.n, estado: est, via: est === 'postulada' ? 'Formulario' : undefined });
      avisar(est === 'postulada' ? 'Anotada en Postulaciones.' : 'Oferta descartada.');
      quitar(o.n);
    } catch (e) {
      avisar(e.message, true);
    }
  }

  async function enviar() {
    setOcupado('enviar');
    try {
      const r = await api('enviarMail', { id: b.id, n: o.n, destino, asunto: carta.asunto, cuerpo: carta.cuerpo });
      avisar(`Enviado a ${destino} con ${r.cv}.`);
      setConfirmar(false);
      quitar(o.n);
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setOcupado('');
    }
  }

  const topeLleno = o.tope.usadas >= o.tope.maximo;
  return (
    <section className="tarjeta detalle" aria-label="Detalle de la oferta">
      <div className="fila entre" style={{ alignItems: 'flex-start' }}>
        <div className="col" style={{ gap: 4, flex: 1 }}>
          <h2>{o.titulo}</h2>
          <span className="sub">{o.empresa}{o.ubicacion ? ` · ${o.ubicacion}` : ''} · vista el {o.visto.split('-').reverse().join('/')}</span>
        </div>
        <span className="puntaje" style={{ background: colorPuntaje(o.puntaje) }}>{o.puntaje}</span>
      </div>

      {o.diasCierre !== null && (
        <div className={`aviso ${o.diasCierre <= 3 ? 'rojo' : 'ambar'}`}>
          {o.diasCierre < 0 ? 'La inscripción ya cerró.' : o.diasCierre === 0 ? 'La inscripción cierra hoy.' : `La inscripción cierra en ${o.diasCierre} días (${o.cierre.split('-').reverse().join('/')}).`}
        </div>
      )}
      {o.previas.map((p) => (
        <div key={p.titulo + p.fecha} className="aviso ambar">Ya te postulaste a «{p.titulo}» en {o.empresa} el {p.fecha.split('-').reverse().join('/')}.</div>
      ))}
      {topeLleno ? (
        <div className="aviso rojo">Ya llegaste al tope de {o.tope.maximo} postulaciones a {o.empresa} en 30 días.</div>
      ) : o.consultora && (
        <span className="chico sub">Consultora: {o.tope.usadas} de {o.tope.maximo} postulaciones permitidas este mes.</span>
      )}

      {o.motivos.length > 0 && <Bloque titulo="Por qué te conviene" items={o.motivos} />}
      {o.faltantes.length > 0 && <Bloque titulo="Te falta" items={o.faltantes} />}
      {o.destacar && <div className="col"><span className="mini">Para destacar</span><span>{o.destacar}</span></div>}
      {o.alertas.length > 0 && <Bloque titulo="Ojo" items={o.alertas} />}
      <div className="col">
        <span className="mini">Cómo postularse</span>
        <span>
          {o.comoPostular || (o.mails.length ? `Por mail a ${o.mails.join(', ')}` : 'Desde la página de la oferta.')}
        </span>
      </div>

      {carta && (
        <div className="col" style={{ gap: 10 }}>
          <span className="mini">Tu carta (podés editarla)</span>
          <label className="campo">Asunto<input value={carta.asunto} onChange={(e) => setCarta({ ...carta, asunto: e.target.value })} /></label>
          <label className="campo">Texto<textarea value={carta.cuerpo} onChange={(e) => setCarta({ ...carta, cuerpo: e.target.value })} /></label>
          <button type="button" className="btn chico" style={{ alignSelf: 'flex-start' }}
            onClick={() => navigator.clipboard.writeText(`${carta.asunto}\n\n${carta.cuerpo}`).then(() => avisar('Carta copiada.'))}>Copiar carta</button>
        </div>
      )}

      <div className="fila">
        <button type="button" className="btn" onClick={escribir} disabled={!!ocupado}>
          {ocupado === 'carta' ? 'Escribiendo…' : carta ? 'Escribir otra carta' : 'Escribir carta'}
        </button>
        {o.mails.length > 0 && (
          <button type="button" className="btn prim" disabled={!!ocupado || !carta || !estado.gmail}
            title={!estado.gmail ? 'Conectá Gmail en Configuración' : !carta ? 'Primero escribí la carta' : ''}
            onClick={() => setConfirmar(true)}>Enviar por mail</button>
        )}
        {o.url && <button type="button" className="btn" onClick={() => abrir(o.url)}>Abrir la oferta</button>}
        <button type="button" className="btn" onClick={() => marcar('postulada')}>Ya me postulé</button>
        <button type="button" className="btn peligro" onClick={() => marcar('descartada')}>Descartar</button>
      </div>

      {confirmar && (
        <Modal titulo="¿Enviar esta postulación?" onCerrar={() => !ocupado && setConfirmar(false)}>
          {o.mails.length > 1 ? (
            <label className="campo">Para
              <select value={destino} onChange={(e) => setDestino(e.target.value)}>{o.mails.map((m) => <option key={m}>{m}</option>)}</select>
            </label>
          ) : <span><b>Para:</b> {destino}</span>}
          <span><b>Desde:</b> {estado.config.gmailUser}</span>
          <span><b>Asunto:</b> {carta.asunto}</span>
          <span><b>Adjunto:</b> tu CV en PDF</span>
          <div style={{ background: '#F9FAFB', border: '1px solid var(--borde)', borderRadius: 12, padding: '12px 14px', whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto' }}>{carta.cuerpo}</div>
          <div className="fila" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setConfirmar(false)} disabled={!!ocupado}>Cancelar</button>
            <button type="button" className="btn prim" onClick={enviar} disabled={!!ocupado}>{ocupado === 'enviar' ? 'Enviando…' : 'Sí, enviar'}</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function Bloque({ titulo, items }) {
  return (
    <div className="col">
      <span className="mini">{titulo}</span>
      <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
    </div>
  );
}
