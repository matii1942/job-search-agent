import { useCallback, useEffect, useState } from 'react';
import { abrir, api } from '../api.js';
import { Cabecera, Modal, Pestanas } from '../comp/comunes.jsx';
import { t } from '../i18n.js';

const ESTADOS = [
  ['enviada', 'Enviada'], ['sin', 'Sin respuesta'], ['respondieron', 'Respondieron'], ['entrevista', 'Entrevista'], ['descartada', 'Descartada'],
];
const VIAS = ['Formulario', 'Mail', 'LinkedIn', 'Presencial', 'Otro'];

export default function Postulaciones({ estado, ir, avisar, busquedaId, setBusquedaId }) {
  const [datos, setDatos] = useState(null);
  const [filtro, setFiltro] = useState('todas');
  const [registrar, setRegistrar] = useState(false);
  const [seguimiento, setSeguimiento] = useState(null);

  const cargar = useCallback(async () => {
    if (!busquedaId) return;
    try { setDatos(await api('postulaciones', { id: busquedaId })); } catch (e) { avisar(t(e.message), true); }
  }, [busquedaId, avisar]);
  useEffect(() => { setDatos(null); cargar(); }, [cargar]);

  async function actualizar(n, cambios) {
    try { setDatos(await api('actualizarPostulacion', { id: busquedaId, n, ...cambios })); } catch (e) { avisar(t(e.message), true); }
  }

  async function escribirSeguimiento(p) {
    setSeguimiento({ p, texto: null });
    try {
      const { mensaje } = await api('seguimiento', { id: busquedaId, n: p.n });
      setSeguimiento({ p, texto: mensaje });
    } catch (e) {
      setSeguimiento(null);
      avisar(t(e.message), true);
    }
  }

  const ps = datos?.postulaciones || [];
  const mes = new Date().toISOString().slice(0, 7);
  const delMes = ps.filter((p) => p.fecha.startsWith(mes));
  const resp = ps.filter((p) => p.estado === 'respondieron' || p.estado === 'entrevista').length;
  const sinResp = ps.filter((p) => p.estado === 'sin');
  const filas = ps.filter((p) => filtro === 'todas' || p.estado === filtro);
  const consultoras = Object.entries(datos?.consultoras || {});

  return (
    <>
      <Cabecera pantalla="postulaciones" ir={ir} derecha={
        <button type="button" className="btn" onClick={() => setRegistrar(true)} disabled={!busquedaId}>{t('+ Registrar postulación')}</button>} />
      <main className="contenido">
        <div className="titulo-pag">
          <div className="col" style={{ gap: 4 }}>
            <h1>{t('Postulaciones')}</h1>
            <span className="sub">{t('Seguí cada postulación y no te olvides de nadie que te respondió.')}</span>
          </div>
          {estado.busquedas.length > 1 && (
            <Pestanas etiqueta="Búsqueda" valor={busquedaId} onChange={setBusquedaId}
              items={estado.busquedas.map((x) => ({ id: x.id, label: t(x.nombre) }))} />
          )}
        </div>

        <div className="stats">
          <div className="stat"><span className="chico sub">{t('Enviadas este mes')}</span><b>{delMes.length}</b></div>
          <div className="stat"><span className="chico sub">{t('Te respondieron')}</span><b style={{ color: 'var(--azul-osc)' }}>{resp}</b></div>
          <div className="stat"><span className="chico sub">{t('Entrevistas')}</span><b style={{ color: 'var(--verde)' }}>{ps.filter((p) => p.estado === 'entrevista').length}</b></div>
          <div className="stat"><span className="chico sub">{t('Tasa de respuesta')}</span><b>{ps.length ? Math.round((resp * 100) / ps.length) : 0}%</b></div>
        </div>

        {sinResp.length > 0 && (
          <div className="aviso ambar" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span><b>{sinResp.map((p) => p.empresa).join(', ')}</b> {t('sin respuesta hace más de 7 días. Un mensaje corto de seguimiento suele ayudar.')}</span>
            <button type="button" className="btn chico" style={{ background: 'var(--ambar)', color: '#fff', borderColor: 'var(--ambar)' }}
              onClick={() => escribirSeguimiento(sinResp[0])}>{t('Escribir seguimiento')}</button>
          </div>
        )}

        <div className="fila" role="group" aria-label={t('Filtrar por estado')}>
          {[['todas', t('Todas')], ...ESTADOS].map(([id, label]) => (
            <button key={id} type="button" className="chip solido" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{t(label)}</button>
          ))}
        </div>

        {datos && !ps.length ? (
          <div className="tarjeta vacio">{t('Todavía no registraste postulaciones. Cuando te postules desde Ofertas, aparecen acá.')}</div>
        ) : (
          <div className="tabla-caja">
            <table>
              <thead><tr><th>{t('Puesto')}</th><th>{t('Fecha')}</th><th>{t('Vía')}</th><th>{t('Estado')}</th><th>{t('Próximo paso')}</th><th><span className="oculto">{t('Acciones')}</span></th></tr></thead>
              <tbody>
                {filas.map((p) => (
                  <tr key={p.n}>
                    <td>
                      <div className="col" style={{ gap: 2 }}>
                        <b style={{ lineHeight: 1.35 }}>{p.titulo}</b>
                        <span className="chico sub">{p.empresa}</span>
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{p.fecha.split('-').reverse().slice(0, 2).join('/')}</td>
                    <td>{t(p.via)}</td>
                    <td>
                      <select aria-label={t('Estado de {0}', [p.empresa])} className={`sel-estado e-${p.estado}`} value={p.estado}
                        onChange={(e) => actualizar(p.n, { estado: e.target.value })}>
                        {ESTADOS.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
                      </select>
                    </td>
                    <td style={{ minWidth: 260 }}>
                      <textarea rows={1} className="paso-input" aria-label={t('Próximo paso con {0}', [p.empresa])} defaultValue={p.paso}
                        placeholder={p.estado === 'sin' ? t('Mandá un seguimiento') : t('Anotá el próximo paso')}
                        onBlur={(e) => e.target.value !== p.paso && actualizar(p.n, { paso: e.target.value })} />
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {p.estado === 'sin' && <button type="button" className="btn enlace chico" onClick={() => escribirSeguimiento(p)}>{t('Seguimiento')}</button>}
                      {p.url && <button type="button" className="btn enlace chico" style={{ marginLeft: 10 }} onClick={() => abrir(p.url)}>{t('Ver')}</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <span className="chico sub">
          {consultoras.length
            ? t('Consultoras este mes: {0} postulaciones permitidas.', [consultoras.map(([e, n]) => t('{0} {1} de {2}', [e, n, datos.limites.consultora])).join(' · ')])
            : t('Tope por consultora: {0} postulaciones cada 30 días.', [estado.config.limites.consultora])}
        </span>
      </main>

      {registrar && <Registrar id={busquedaId} onCerrar={() => setRegistrar(false)} onListo={(d) => { setDatos(d); setRegistrar(false); avisar(t('Postulación registrada.')); }} avisar={avisar} />}
      {seguimiento && <Seguimiento s={seguimiento} onCerrar={() => setSeguimiento(null)} avisar={avisar} />}
    </>
  );
}

function Registrar({ id, onCerrar, onListo, avisar }) {
  const [f, setF] = useState({ empresa: '', titulo: '', via: 'Formulario', url: '' });
  const [ocupado, setOcupado] = useState(false);
  async function guardar(e) {
    e.preventDefault();
    setOcupado(true);
    try { onListo(await api('registrarPostulacion', { id, ...f })); } catch (err) { avisar(t(err.message), true); setOcupado(false); }
  }
  return (
    <Modal titulo={t('Registrar una postulación')} onCerrar={onCerrar}>
      <form className="col" style={{ gap: 12 }} onSubmit={guardar}>
        <span className="ayuda">{t('Para las que hiciste por fuera de la app. Cuentan para el tope por consultora y para el aviso de repetidas.')}</span>
        <label className="campo">{t('Empresa')}<input required value={f.empresa} onChange={(e) => setF({ ...f, empresa: e.target.value })} /></label>
        <label className="campo">{t('Puesto')}<input required value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></label>
        <label className="campo">{t('Vía')}<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}>{VIAS.map((v) => <option key={v} value={v}>{t(v)}</option>)}</select></label>
        <label className="campo">{t('Link (opcional)')}<input type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
        <div className="fila" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCerrar}>{t('Cancelar')}</button>
          <button type="submit" className="btn prim" disabled={ocupado}>{t('Registrar')}</button>
        </div>
      </form>
    </Modal>
  );
}

function Seguimiento({ s, onCerrar, avisar }) {
  const [texto, setTexto] = useState(s.texto);
  if (s.texto !== null && texto === null) setTexto(s.texto);
  return (
    <Modal titulo={t('Seguimiento para {0}', [s.p.empresa])} onCerrar={onCerrar}>
      {s.texto === null ? <span className="sub">{t('Escribiendo…')}</span> : (
        <>
          <textarea className="entrada" style={{ minHeight: 180, padding: 12 }} aria-label={t('Mensaje de seguimiento')}
            value={texto ?? ''} onChange={(e) => setTexto(e.target.value)} />
          <span className="ayuda">{t('Copialo y mandalo por el mismo medio en que te postulaste.')}</span>
          <div className="fila" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onCerrar}>{t('Cerrar')}</button>
            <button type="button" className="btn prim" onClick={() => navigator.clipboard.writeText(texto).then(() => avisar(t('Mensaje copiado.')))}>{t('Copiar')}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
