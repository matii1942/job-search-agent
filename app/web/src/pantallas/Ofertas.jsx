import { useCallback, useEffect, useMemo, useState } from 'react';
import { abrir, api } from '../api.js';
import { Cabecera, colorPuntaje, Modal, Pestanas } from '../comp/comunes.jsx';
import { idioma, t } from '../i18n.js';
import { etapa, Ruedita, useBusqueda } from '../comp/corrida.jsx';

const FILTROS = [
  ['todas', 'Todas'], ['cierra', 'Por cerrar'], ['mail', 'Aceptan mail'], ['directas', 'Sin consultoras'],
];

export default function Ofertas({ estado, recargar, ir, avisar, busquedaId, setBusquedaId }) {
  const [ofertas, setOfertas] = useState(null);
  const [filtro, setFiltro] = useState('todas');
  const [vista, setVista] = useState('recomendadas');
  const [descartadas, setDescartadas] = useState(null);
  const [selN, setSelN] = useState(null);
  const { corrida: c, iniciar } = useBusqueda();
  const corrida = c || { activa: false, lineas: [] };
  const [verLog, setVerLog] = useState(false);
  const [ocultarFin, setOcultarFin] = useState(() => !c?.activa);
  useEffect(() => { if (corrida.activa) setOcultarFin(false); }, [corrida.activa]);
  const b = estado.busquedas.find((x) => x.id === busquedaId);

  const cargar = useCallback(async () => {
    if (!busquedaId) return;
    try {
      setOfertas((await api('ofertas', { id: busquedaId })).ofertas);
    } catch (e) {
      avisar(t(e.message), true);
    }
  }, [busquedaId, avisar]);

  const cargarDescartadas = useCallback(async () => {
    if (!busquedaId) return;
    try { setDescartadas(await api('descartadas', { id: busquedaId })); } catch { setDescartadas(null); }
  }, [busquedaId]);

  useEffect(() => { setOfertas(null); setSelN(null); setDescartadas(null); cargar(); cargarDescartadas(); }, [cargar, cargarDescartadas]);
  useEffect(() => { if (!corrida.activa && corrida.fin) { cargar(); cargarDescartadas(); } }, [corrida.activa, corrida.fin, cargar, cargarDescartadas]);

  const visibles = useMemo(() => (ofertas || []).filter((o) => (
    filtro === 'todas' || (filtro === 'cierra' && o.diasCierre !== null && o.diasCierre <= 7)
    || (filtro === 'mail' && o.mails.length) || (filtro === 'directas' && !o.consultora))), [ofertas, filtro]);
  const sel = visibles.find((o) => o.n === selN) || visibles[0];

  async function buscarAhora() {
    try {
      await iniciar();
      setOcultarFin(false);
    } catch (e) {
      avisar(t(e.message), true);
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
        <main className="contenido"><div className="tarjeta vacio">{t('Todavía no tenés búsquedas.')} <button type="button" className="btn enlace" onClick={() => ir('config')}>{t('Configurá la primera')}</button>.</div></main>
      </>
    );
  }

  return (
    <>
      <Cabecera pantalla="ofertas" ir={ir} derecha={
        <button type="button" className="btn prim" onClick={buscarAhora} disabled={corrida.activa}>
          {corrida.activa ? <><Ruedita blanca /> {t('Buscando…')}</> : t('Buscar ahora')}
        </button>} />
      <main className="contenido">
        <div className="titulo-pag">
          <div className="col" style={{ gap: 4 }}>
            <h1>{t('Ofertas')}</h1>
            <span className="sub">{ofertas ? t(ofertas.length === 1 ? '{0} recomendada con puntaje {1} o más' : '{0} recomendadas con puntaje {1} o más', [ofertas.length, estado.config.limites.puntaje]) : t('Cargando…')}
              {estado.config.ultimaCorrida ? t(' · última búsqueda: {0}', [estado.config.ultimaCorrida.split('-').reverse().join('/')]) : ''}</span>
          </div>
          {estado.busquedas.length > 1 && (
            <Pestanas etiqueta="Búsqueda" valor={busquedaId} onChange={setBusquedaId}
              items={estado.busquedas.map((x) => ({ id: x.id, label: t(x.nombre) }))} />
          )}
        </div>

        {corrida.activa && (
          <section className="estado-busqueda" aria-live="polite">
            <span className="ruedita grande" aria-hidden="true" />
            <div className="col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
              <h3>{corrida.externa ? t('La búsqueda automática está en curso') : t('Buscando ofertas…')}</h3>
              <span>{etapa(corrida)}</span>
              {corrida.progreso?.fase === 'puntaje' && corrida.progreso.deTotal > 0 && (
                <div className="barra" role="progressbar" aria-valuemin={0} aria-valuemax={corrida.progreso.deTotal} aria-valuenow={corrida.progreso.actual}>
                  <span style={{ width: `${Math.round((corrida.progreso.actual * 100) / corrida.progreso.deTotal)}%` }} />
                </div>
              )}
              <span className="chico sub">{t('Puede tardar unos minutos. Podés seguir usando la app: las ofertas aparecen acá cuando termine.')}</span>
            </div>
            <button type="button" className="btn chico" onClick={() => setVerLog(!verLog)}>{verLog ? t('Ocultar detalle') : t('Ver detalle')}</button>
          </section>
        )}
        {!corrida.activa && corrida.fin && !ocultarFin && (
          <section className="estado-busqueda listo" aria-live="polite">
            <div className="col" style={{ gap: 2, flex: 1 }}>
              <h3>{t('Búsqueda terminada')}</h3>
              <span>{textoFin(corrida.resumen, estado.config.limites.puntaje)}</span>
            </div>
            <button type="button" className="btn chico" onClick={() => setVerLog(!verLog)}>{verLog ? t('Ocultar detalle') : t('Ver detalle')}</button>
            <button type="button" className="btn chico" onClick={() => { setOcultarFin(true); setVerLog(false); }}>{t('Ocultar')}</button>
          </section>
        )}
        {verLog && (corrida.lineas || []).length > 0 && (corrida.activa || !ocultarFin) && (
          <div className="consola">{corrida.lineas.slice(-60).join('\n')}</div>
        )}

        {!b.tienePerfil && (
          <div className="aviso ambar">{t('Esta búsqueda todavía no tiene perfil.')} <button type="button" className="btn enlace" onClick={() => ir('config')}>{t('Cargá tu CV')}</button></div>
        )}

        <div className="fila entre">
          <div className="fila" role="group" aria-label={t('Filtros')} style={{ visibility: vista === 'recomendadas' ? 'visible' : 'hidden' }}>
            {FILTROS.map(([id, label]) => (
              <button key={id} type="button" className="chip solido" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{t(label)}</button>
            ))}
          </div>
          <Pestanas etiqueta={t('Vista')} valor={vista} onChange={setVista} items={[
            { id: 'recomendadas', label: t('Recomendadas ({0})', [ofertas?.length ?? '…']) },
            { id: 'descartadas', label: t('Descartadas ({0})', [descartadas?.descartadas.length ?? '…']) }]} />
        </div>

        {vista === 'descartadas' ? (
          <Descartadas datos={descartadas} b={b} avisar={avisar} alRecuperar={() => { cargar(); cargarDescartadas(); }} />
        ) : ofertas && !visibles.length ? (
          <div className="tarjeta vacio">
            {ofertas.length ? t('Ninguna oferta coincide con este filtro.')
              : corrida.activa ? t('Todavía no hay resultados: la búsqueda sigue en curso.')
                : t('Todavía no hay ofertas recomendadas. Tocá "Buscar ahora" o esperá la búsqueda automática.')}
          </div>
        ) : (
          <div className="dos-paneles">
            <div className="lista">
              {visibles.map((o) => (
                <button key={o.n} type="button" className="oferta" aria-pressed={sel?.n === o.n} onClick={() => setSelN(o.n)}>
                  <span className="puntaje" style={{ background: colorPuntaje(o.puntaje) }} aria-label={t('Puntaje {0}', [o.puntaje])}>{o.puntaje}</span>
                  <span className="col" style={{ gap: 4, minWidth: 0 }}>
                    <b style={{ lineHeight: 1.35 }}>{o.titulo}</b>
                    <span className="chico sub">{o.empresa}{o.ubicacion ? ` · ${o.ubicacion}` : ''}</span>
                    <span className="fila" style={{ gap: 6 }}>
                      {o.modalidad && o.modalidad !== 'desconocido' && <span className="etiqueta">{t(o.modalidad)}</span>}
                      {o.mails.length > 0 && <span className="etiqueta azul">{t('acepta mail')}</span>}
                      {o.consultora && <span className="etiqueta">{t('consultora')}</span>}
                      {o.diasCierre !== null && o.diasCierre <= 7 && <span className="etiqueta rojo">{t('cierra en {0} d', [o.diasCierre])}</span>}
                      {o.previas.length > 0 && <span className="etiqueta ambar">{t('ya te postulaste')}</span>}
                      {o.recuperada && <span className="etiqueta">{t('recuperada')}</span>}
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
      avisar(t(e.message), true);
    } finally {
      setOcupado('');
    }
  }

  async function marcar(est) {
    try {
      await api('marcar', { id: b.id, n: o.n, estado: est, via: est === 'postulada' ? 'Formulario' : undefined });
      avisar(est === 'postulada' ? t('Anotada en Postulaciones.') : t('Oferta descartada.'));
      quitar(o.n);
    } catch (e) {
      avisar(t(e.message), true);
    }
  }

  async function enviar() {
    setOcupado('enviar');
    try {
      const r = await api('enviarMail', { id: b.id, n: o.n, destino, asunto: carta.asunto, cuerpo: carta.cuerpo });
      avisar(t('Enviado a {0} con {1}.', [destino, r.cv]));
      setConfirmar(false);
      quitar(o.n);
    } catch (e) {
      avisar(t(e.message), true);
    } finally {
      setOcupado('');
    }
  }

  const topeLleno = o.tope.usadas >= o.tope.maximo;
  return (
    <section className="tarjeta detalle" aria-label={t('Detalle de la oferta')}>
      <div className="fila entre" style={{ alignItems: 'flex-start' }}>
        <div className="col" style={{ gap: 4, flex: 1 }}>
          <h2>{o.titulo}</h2>
          <span className="sub">{o.empresa}{o.ubicacion ? ` · ${o.ubicacion}` : ''} · {t('vista el {0}', [o.visto.split('-').reverse().join('/')])}</span>
        </div>
        <span className="puntaje" style={{ background: colorPuntaje(o.puntaje) }}>{o.puntaje}</span>
      </div>

      {o.diasCierre !== null && (
        <div className={`aviso ${o.diasCierre <= 3 ? 'rojo' : 'ambar'}`}>
          {o.diasCierre < 0 ? t('La inscripción ya cerró.') : o.diasCierre === 0 ? t('La inscripción cierra hoy.') : t('La inscripción cierra en {0} días ({1}).', [o.diasCierre, o.cierre.split('-').reverse().join('/')])}
        </div>
      )}
      {o.previas.map((p) => (
        <div key={p.titulo + p.fecha} className="aviso ambar">{t('Ya te postulaste a «{0}» en {1} el {2}.', [p.titulo, o.empresa, p.fecha.split('-').reverse().join('/')])}</div>
      ))}
      {topeLleno ? (
        <div className="aviso rojo">{t('Ya llegaste al tope de {0} postulaciones a {1} en 30 días.', [o.tope.maximo, o.empresa])}</div>
      ) : o.consultora && (
        <span className="chico sub">{t('Consultora: {0} de {1} postulaciones permitidas este mes.', [o.tope.usadas, o.tope.maximo])}</span>
      )}

      {o.motivos.length > 0 && <Bloque titulo={t('Por qué te conviene')} items={o.motivos} />}
      {o.faltantes.length > 0 && <Bloque titulo={t('Te falta')} items={o.faltantes} />}
      {o.destacar && <div className="col"><span className="mini">{t('Para destacar')}</span><span>{o.destacar}</span></div>}
      {o.alertas.length > 0 && <Bloque titulo={t('Ojo')} items={o.alertas} />}
      <div className="col">
        <span className="mini">{t('Cómo postularse')}</span>
        <span>
          {o.comoPostular || (o.mails.length ? t('Por mail a {0}', [o.mails.join(', ')]) : t('Desde la página de la oferta.'))}
        </span>
      </div>

      {carta && (
        <div className="col" style={{ gap: 10 }}>
          <span className="mini">{t('Tu carta (podés editarla)')}</span>
          <label className="campo">{t('Asunto')}<input value={carta.asunto} onChange={(e) => setCarta({ ...carta, asunto: e.target.value })} /></label>
          <label className="campo">{t('Texto')}<textarea value={carta.cuerpo} onChange={(e) => setCarta({ ...carta, cuerpo: e.target.value })} /></label>
          <button type="button" className="btn chico" style={{ alignSelf: 'flex-start' }}
            onClick={() => navigator.clipboard.writeText(`${carta.asunto}\n\n${carta.cuerpo}`).then(() => avisar(t('Carta copiada.')))}>{t('Copiar carta')}</button>
        </div>
      )}

      <div className="fila">
        <button type="button" className="btn" onClick={escribir} disabled={!!ocupado}>
          {ocupado === 'carta' ? t('Escribiendo…') : carta ? t('Escribir otra carta') : t('Escribir carta')}
        </button>
        {o.mails.length > 0 && (
          <button type="button" className="btn prim" disabled={!!ocupado || !carta || !estado.gmail}
            title={!estado.gmail ? t('Conectá Gmail en Configuración') : !carta ? t('Primero escribí la carta') : ''}
            onClick={() => setConfirmar(true)}>{t('Enviar por mail')}</button>
        )}
        {o.url && <button type="button" className="btn" onClick={() => abrir(o.url)}>{t('Abrir la oferta')}</button>}
        <button type="button" className="btn" onClick={() => marcar('postulada')}>{t('Ya me postulé')}</button>
        <button type="button" className="btn peligro" onClick={() => marcar('descartada')}>{t('Descartar')}</button>
      </div>

      {confirmar && (
        <Modal titulo={t('¿Enviar esta postulación?')} onCerrar={() => !ocupado && setConfirmar(false)}>
          {o.mails.length > 1 ? (
            <label className="campo">{t('Para')}
              <select value={destino} onChange={(e) => setDestino(e.target.value)}>{o.mails.map((m) => <option key={m}>{m}</option>)}</select>
            </label>
          ) : <span><b>{t('Para:')}</b> {destino}</span>}
          <span><b>{t('Desde:')}</b> {estado.config.gmailUser}</span>
          <span><b>{t('Asunto:')}</b> {carta.asunto}</span>
          <span><b>{t('Adjunto:')}</b> {t('tu CV en PDF')}</span>
          <div style={{ background: '#F9FAFB', border: '1px solid var(--borde)', borderRadius: 12, padding: '12px 14px', whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto' }}>{carta.cuerpo}</div>
          <div className="fila" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setConfirmar(false)} disabled={!!ocupado}>{t('Cancelar')}</button>
            <button type="button" className="btn prim" onClick={enviar} disabled={!!ocupado}>{ocupado === 'enviar' ? t('Enviando…') : t('Sí, enviar')}</button>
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

const COLOR_TIPO = { filtro: '', puntaje: 'ambar', vos: 'azul' };
// Los motivos se guardan sin tildes: se muestran bien escritos
const TILDES = [[/inscripcion/g, 'inscripción'], [/nfermeria/g, 'nfermería'], [/ubicacion/g, 'ubicación'], [/\banos\b/g, 'años'],
  [/ciudadania/g, 'ciudadanía'], [/descripcion/g, 'descripción']];
const lindo = (txt) => (idioma() === 'en' ? t(txt) : TILDES.reduce((x, [a, b]) => x.replace(a, b), txt));

function Descartadas({ datos, b, avisar, alRecuperar }) {
  const [cat, setCat] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  if (!datos) return <div className="tarjeta vacio">{t('Cargando…')}</div>;
  const lista = datos.descartadas.filter((o) => !cat || o.categoria === cat);

  async function recuperarla(o) {
    setOcupado(o.n);
    try {
      const r = await api('recuperar', { id: b.id, n: o.n });
      avisar(r.puntuada ? t('Recuperada: ya está en tus ofertas.') : t('Recuperada: la IA la va a puntuar en la próxima búsqueda.'));
      alRecuperar();
    } catch (e) {
      avisar(t(e.message), true);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <section className="tarjeta" aria-label={t('Ofertas descartadas')}>
      <div className="col" style={{ gap: 4 }}>
        <h2>{t('Ofertas descartadas')}</h2>
        <span className="sub">{t('No aparecen en tu lista por el motivo que figura en cada una (últimos 60 días). Si alguna te interesa, recuperala y vuelve a Ofertas.')}</span>
      </div>
      {datos.descartadas.length === 0 ? (
        <div className="vacio">{t('No hay ofertas descartadas en los últimos 60 días.')}</div>
      ) : (
        <>
          <div className="fila" role="group" aria-label={t('Motivo')} style={{ gap: 8 }}>
            <button type="button" className="chip solido" aria-pressed={!cat} onClick={() => setCat(null)}>{t('Todas')} ({datos.descartadas.length})</button>
            {datos.resumen.map(([c, n]) => (
              <button key={c} type="button" className="chip solido" aria-pressed={cat === c} onClick={() => setCat(c)}>{lindo(c)} ({n})</button>
            ))}
          </div>
          <div className="tabla-caja">
            <table>
              <thead><tr><th>{t('Oferta')}</th><th>{t('Vista')}</th><th>{t('Motivo')}</th><th><span className="oculto">{t('Acciones')}</span></th></tr></thead>
              <tbody>
                {lista.map((o) => (
                  <tr key={o.n}>
                    <td>
                      <div className="col" style={{ gap: 2 }}>
                        <b style={{ lineHeight: 1.35 }}>{o.titulo}</b>
                        <span className="chico sub">{o.empresa}{o.ubicacion ? ` · ${o.ubicacion}` : ''}</span>
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{o.visto.split('-').reverse().slice(0, 2).join('/')}</td>
                    <td><span className={`etiqueta ${COLOR_TIPO[o.tipo]}`}>{lindo(o.categoria)}</span>
                      {o.motivo !== o.categoria && o.tipo !== 'vos' && <div className="chico sub" style={{ marginTop: 4 }}>{lindo(o.motivo)}</div>}
                      {o.porque?.length > 0 && <div className="chico sub" style={{ marginTop: 2 }}>{o.porque.join(' · ')}</div>}</td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {o.url && <button type="button" className="btn enlace chico" onClick={() => abrir(o.url)}>{t('Ver')}</button>}
                      <button type="button" className="btn chico" style={{ marginLeft: 12 }} disabled={ocupado !== null} onClick={() => recuperarla(o)}>
                        {ocupado === o.n ? t('Recuperando…') : t('Recuperar')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

// Qué pasó en la última búsqueda, contado de forma que coincida con lo que se ve abajo
function textoFin(r, minimo) {
  if (!r) return t('Abajo están las recomendadas.');
  const nuevas = r.nuevas ?? 0;
  if (!nuevas) return t('No apareció ninguna oferta nueva desde la búsqueda anterior.');
  // sin puntajes (sin IA, o falló la IA): no se puede decir cuántas llegan al mínimo
  if (!Array.isArray(r.puntajes) || !r.puntajes.length) return t('{0} ofertas nuevas pasaron el filtro. Abajo están las recomendadas.', [nuevas]);
  const llegan = r.puntajes.filter((p) => p >= minimo).length;
  if (llegan) return t('{0} ofertas nuevas; {1} llegaron al puntaje mínimo ({2}) y están abajo.', [nuevas, llegan, minimo]);
  return t('{0} ofertas nuevas, pero ninguna llegó al puntaje mínimo ({1}). Las ves con su motivo en «Descartadas».', [nuevas, minimo]);
}
