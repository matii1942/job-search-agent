import { useCallback, useEffect, useState } from 'react';
import { abrir, api } from '../api.js';
import { Cabecera, Modal, Pestanas } from '../comp/comunes.jsx';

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
    try { setDatos(await api('postulaciones', { id: busquedaId })); } catch (e) { avisar(e.message, true); }
  }, [busquedaId, avisar]);
  useEffect(() => { setDatos(null); cargar(); }, [cargar]);

  async function actualizar(n, cambios) {
    try { setDatos(await api('actualizarPostulacion', { id: busquedaId, n, ...cambios })); } catch (e) { avisar(e.message, true); }
  }

  async function escribirSeguimiento(p) {
    setSeguimiento({ p, texto: null });
    try {
      const { mensaje } = await api('seguimiento', { id: busquedaId, n: p.n });
      setSeguimiento({ p, texto: mensaje });
    } catch (e) {
      setSeguimiento(null);
      avisar(e.message, true);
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
        <button type="button" className="btn" onClick={() => setRegistrar(true)} disabled={!busquedaId}>+ Registrar postulación</button>} />
      <main className="contenido">
        <div className="titulo-pag">
          <div className="col" style={{ gap: 4 }}>
            <h1>Postulaciones</h1>
            <span className="sub">Seguí cada postulación y no te olvides de nadie que te respondió.</span>
          </div>
          {estado.busquedas.length > 1 && (
            <Pestanas etiqueta="Búsqueda" valor={busquedaId} onChange={setBusquedaId}
              items={estado.busquedas.map((x) => ({ id: x.id, label: x.nombre }))} />
          )}
        </div>

        <div className="stats">
          <div className="stat"><span className="chico sub">Enviadas este mes</span><b>{delMes.length}</b></div>
          <div className="stat"><span className="chico sub">Te respondieron</span><b style={{ color: 'var(--azul-osc)' }}>{resp}</b></div>
          <div className="stat"><span className="chico sub">Entrevistas</span><b style={{ color: 'var(--verde)' }}>{ps.filter((p) => p.estado === 'entrevista').length}</b></div>
          <div className="stat"><span className="chico sub">Tasa de respuesta</span><b>{ps.length ? Math.round((resp * 100) / ps.length) : 0}%</b></div>
        </div>

        {sinResp.length > 0 && (
          <div className="aviso ambar" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span><b>{sinResp.map((p) => p.empresa).join(', ')}</b> sin respuesta hace más de 7 días. Un mensaje corto de seguimiento suele ayudar.</span>
            <button type="button" className="btn chico" style={{ background: 'var(--ambar)', color: '#fff', borderColor: 'var(--ambar)' }}
              onClick={() => escribirSeguimiento(sinResp[0])}>Escribir seguimiento</button>
          </div>
        )}

        <div className="fila" role="group" aria-label="Filtrar por estado">
          {[['todas', 'Todas'], ...ESTADOS].map(([id, label]) => (
            <button key={id} type="button" className="chip solido" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label}</button>
          ))}
        </div>

        {datos && !ps.length ? (
          <div className="tarjeta vacio">Todavía no registraste postulaciones. Cuando te postules desde Ofertas, aparecen acá.</div>
        ) : (
          <div className="tabla-caja">
            <table>
              <thead><tr><th>Puesto</th><th>Fecha</th><th>Vía</th><th>Estado</th><th>Próximo paso</th><th><span className="oculto">Acciones</span></th></tr></thead>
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
                    <td>{p.via}</td>
                    <td>
                      <select aria-label={`Estado de ${p.empresa}`} className={`sel-estado e-${p.estado}`} value={p.estado}
                        onChange={(e) => actualizar(p.n, { estado: e.target.value })}>
                        {ESTADOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </select>
                    </td>
                    <td style={{ minWidth: 260 }}>
                      <textarea rows={1} className="paso-input" aria-label={`Próximo paso con ${p.empresa}`} defaultValue={p.paso}
                        placeholder={p.estado === 'sin' ? 'Mandá un seguimiento' : 'Anotá el próximo paso'}
                        onBlur={(e) => e.target.value !== p.paso && actualizar(p.n, { paso: e.target.value })} />
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {p.estado === 'sin' && <button type="button" className="btn enlace chico" onClick={() => escribirSeguimiento(p)}>Seguimiento</button>}
                      {p.url && <button type="button" className="btn enlace chico" style={{ marginLeft: 10 }} onClick={() => abrir(p.url)}>Ver</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <span className="chico sub">
          {consultoras.length
            ? `Consultoras este mes: ${consultoras.map(([e, n]) => `${e} ${n} de ${datos.limites.consultora}`).join(' · ')} postulaciones permitidas.`
            : `Tope por consultora: ${estado.config.limites.consultora} postulaciones cada 30 días.`}
        </span>
      </main>

      {registrar && <Registrar id={busquedaId} onCerrar={() => setRegistrar(false)} onListo={(d) => { setDatos(d); setRegistrar(false); avisar('Postulación registrada.'); }} avisar={avisar} />}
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
    try { onListo(await api('registrarPostulacion', { id, ...f })); } catch (err) { avisar(err.message, true); setOcupado(false); }
  }
  return (
    <Modal titulo="Registrar una postulación" onCerrar={onCerrar}>
      <form className="col" style={{ gap: 12 }} onSubmit={guardar}>
        <span className="ayuda">Para las que hiciste por fuera de la app. Cuentan para el tope por consultora y para el aviso de repetidas.</span>
        <label className="campo">Empresa<input required value={f.empresa} onChange={(e) => setF({ ...f, empresa: e.target.value })} /></label>
        <label className="campo">Puesto<input required value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} /></label>
        <label className="campo">Vía<select value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })}>{VIAS.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label className="campo">Link (opcional)<input type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></label>
        <div className="fila" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
          <button type="submit" className="btn prim" disabled={ocupado}>Registrar</button>
        </div>
      </form>
    </Modal>
  );
}

function Seguimiento({ s, onCerrar, avisar }) {
  const [texto, setTexto] = useState(s.texto);
  if (s.texto !== null && texto === null) setTexto(s.texto);
  return (
    <Modal titulo={`Seguimiento para ${s.p.empresa}`} onCerrar={onCerrar}>
      {s.texto === null ? <span className="sub">Escribiendo…</span> : (
        <>
          <textarea className="entrada" style={{ minHeight: 180, padding: 12 }} aria-label="Mensaje de seguimiento"
            value={texto ?? ''} onChange={(e) => setTexto(e.target.value)} />
          <span className="ayuda">Copialo y mandalo por el mismo medio en que te postulaste.</span>
          <div className="fila" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onCerrar}>Cerrar</button>
            <button type="button" className="btn prim" onClick={() => navigator.clipboard.writeText(texto).then(() => avisar('Mensaje copiado.'))}>Copiar</button>
          </div>
        </>
      )}
    </Modal>
  );
}
