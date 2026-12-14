import { useRef, useState } from 'react';
import { api, leerArchivo } from '../api.js';
import { Cabecera } from '../comp/comunes.jsx';
import { PROVEEDORES } from '../proveedores.js';

const RUBROS = [
  { id: 'tec', label: 'Tecnología', motor: 'programacion' },
  { id: 'sal', label: 'Salud', motor: 'enfermeria' },
  { id: 'adm', label: 'Administración', motor: null },
  { id: 'otr', label: 'Otro', motor: null },
];

export default function Configuracion({ estado, recargar, ir, avisar, setBusquedaId }) {
  const cfg = estado.config;
  const primera = estado.busquedas[0];
  const [nombre, setNombre] = useState(cfg.nombre);
  const [rubro, setRubro] = useState(primera?.motor === 'enfermeria' ? 'sal' : 'tec');
  const motor = RUBROS.find((r) => r.id === rubro).motor;
  const existente = estado.busquedas.find((b) => b.motor === motor);
  const [puestos, setPuestos] = useState(() => {
    const base = existente?.puestos || estado.motores.find((m) => m.motor === (motor || 'programacion')).puestos;
    return base.map((p) => ({ label: p, on: true }));
  });
  const [nuevoPuesto, setNuevoPuesto] = useState('');
  const [proveedor, setProveedor] = useState(cfg.proveedor);
  const [clave, setClave] = useState('');
  const [gmailUser, setGmailUser] = useState(cfg.gmailUser);
  const [gmailClave, setGmailClave] = useState('');
  const [cv, setCv] = useState(cfg.cv);
  const [arrastrando, setArrastrando] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const inputCv = useRef();
  const prov = PROVEEDORES.find((p) => p.id === proveedor);
  const tieneClave = estado.claves[proveedor];

  function cambiarRubro(id) {
    setRubro(id);
    const m = RUBROS.find((r) => r.id === id).motor;
    if (m) {
      const b = estado.busquedas.find((x) => x.motor === m);
      setPuestos((b?.puestos || estado.motores.find((x) => x.motor === m).puestos).map((p) => ({ label: p, on: true })));
    }
  }

  async function guardarClaves() {
    const s = {};
    if (clave.trim()) s[`api_${proveedor}`] = clave;
    if (gmailClave.trim()) s.gmail = gmailClave;
    await api('guardarConfig', { nombre: nombre.trim(), proveedor, gmailUser: gmailUser.trim() });
    if (Object.keys(s).length) await api('guardarSecretos', s);
    setClave('');
    setGmailClave('');
    return recargar();
  }

  async function subirCv(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) return avisar('El CV tiene que ser un PDF.', true);
    setOcupado('cv');
    try {
      await guardarClaves();
      const r = await api('cargarCv', { archivo: file.name, datos: await leerArchivo(file) });
      setCv(r.archivo);
      if (!r.leido) avisar('Guardé el CV, pero no pude leer su texto (¿es un PDF escaneado?).', true);
      const s = r.sugerencia;
      if (s && !s.error) {
        if (s.nombre && !nombre) setNombre(s.nombre);
        if (s.rubro === 'salud') cambiarRubro('sal');
        if (s.rubro === 'tecnologia') cambiarRubro('tec');
        if (s.puestos?.length) setPuestos(s.puestos.map((p) => ({ label: p, on: true })));
        avisar('Leí tu CV y te sugerí puestos.');
      } else if (s?.error) {
        avisar(`Guardé el CV. La IA no pudo leerlo: ${s.error}`, true);
      } else if (r.leido) {
        avisar('CV guardado. Con la API key cargada, la app te sugiere puestos.');
      }
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setOcupado('');
    }
  }

  async function probar(que) {
    setOcupado(que);
    try {
      await guardarClaves();
      if (que === 'ia') {
        await api('probarIA');
        avisar(`La API key de ${prov.nombre} funciona.`);
      } else {
        await api('probarGmail');
        avisar('Gmail conectado.');
      }
    } catch (e) {
      avisar(e.message, true);
    } finally {
      setOcupado('');
    }
  }

  async function empezar() {
    if (!motor) return avisar('Por ahora la app busca en Tecnología y en Salud (enfermería). Pronto se suman más carreras.', true);
    const elegidos = puestos.filter((p) => p.on).map((p) => p.label);
    if (!elegidos.length) return avisar('Elegí al menos un puesto.', true);
    setOcupado('empezar');
    try {
      let e = await guardarClaves();
      let b = e.busquedas.find((x) => x.motor === motor);
      if (!b) {
        const r = await api('agregarBusqueda', { motor, puestos: elegidos });
        b = r.busquedas.find((x) => x.id === r.id);
      } else {
        await api('editarBusqueda', { id: b.id, puestos: elegidos, activa: true });
      }
      if (!b.tienePerfil) {
        if (!cv) throw new Error('Cargá tu CV para que la app sepa qué buscar.');
        if (!e.claves[proveedor]) throw new Error(`Falta la API key de ${prov.nombre}.`);
        setOcupado('perfil');
        await api('armarPerfil', { id: b.id });
      }
      e = await recargar();
      setBusquedaId(b.id);
      await api('buscar', { id: b.id });
      ir('ofertas');
    } catch (err) {
      avisar(err.message, true);
    } finally {
      setOcupado('');
    }
  }

  const agregarPuesto = () => {
    const t = nuevoPuesto.trim();
    if (t && !puestos.some((p) => p.label.toLowerCase() === t.toLowerCase())) setPuestos([...puestos, { label: t, on: true }]);
    setNuevoPuesto('');
  };

  return (
    <>
      <Cabecera pantalla="config" ir={ir} sinNav={!estado.busquedas.some((b) => b.tienePerfil)} />
      <main className="contenido angosto">
        <div className="col">
          <h1>Configurá tu búsqueda</h1>
          <span className="sub">Tus datos quedan guardados solo en tu compu. Podés cambiar todo después.</span>
        </div>

        <section className="tarjeta" aria-labelledby="t-datos">
          <div className="fila"><span className="paso-num">1</span><h2 id="t-datos">Tus datos</h2></div>
          <div
            className={`zona-cv ${arrastrando ? 'arrastrando' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastrando(false); subirCv(e.dataTransfer.files[0]); }}
          >
            <div className="col" style={{ flex: 1 }}>
              <h3>{cv ? `CV cargado: ${cv}` : 'Cargá tu CV'}</h3>
              <span className="chico sub">
                {ocupado === 'cv' ? 'Leyendo tu CV…' : <>Arrastralo acá o <button type="button" className="btn enlace" onClick={() => inputCv.current.click()}>elegí un archivo</button> · PDF</>}
              </span>
              <span className="ayuda">La app lo lee para completar tus datos y sugerirte puestos.</span>
            </div>
            <input ref={inputCv} type="file" accept="application/pdf,.pdf" className="oculto" aria-label="Elegir CV"
              onChange={(e) => { subirCv(e.target.files[0]); e.target.value = ''; }} />
          </div>

          <label className="campo">Nombre
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Tu nombre y apellido" />
          </label>

          <div className="col">
            <span className="campo">Rubro</span>
            <div className="fila" role="group" aria-label="Rubro">
              {RUBROS.map((r) => (
                <button key={r.id} type="button" className="chip solido" aria-pressed={rubro === r.id} onClick={() => cambiarRubro(r.id)}>{r.label}</button>
              ))}
            </div>
            {!motor && <div className="aviso azul">Por ahora la app busca en Tecnología y en Salud (enfermería). Las demás carreras llegan en las próximas versiones.</div>}
          </div>

          {motor && (
            <div className="col">
              <span className="campo">Puestos que buscás</span>
              <span className="ayuda">Sugeridos a partir de tu CV. Tocá para elegir o quitar.</span>
              <div className="fila">
                {puestos.map((p, i) => (
                  <button key={p.label} type="button" className="chip" aria-pressed={p.on}
                    onClick={() => setPuestos(puestos.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}>
                    {p.on ? '✓' : '+'} {p.label}
                  </button>
                ))}
                <span className="fila" style={{ gap: 6 }}>
                  <input className="entrada" style={{ minHeight: 36, width: 180 }} value={nuevoPuesto} placeholder="Agregar puesto"
                    aria-label="Agregar puesto" onChange={(e) => setNuevoPuesto(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && agregarPuesto()} />
                  <button type="button" className="btn chico" onClick={agregarPuesto} disabled={!nuevoPuesto.trim()}>Agregar</button>
                </span>
              </div>
            </div>
          )}
        </section>

        <section className="tarjeta" aria-labelledby="t-con">
          <div className="fila"><span className="paso-num">2</span><h2 id="t-con">Conexiones</h2></div>

          <div className="col">
            <div className="fila entre">
              <h3>Gmail <span className="sub chico" style={{ fontWeight: 400 }}>(opcional)</span></h3>
              <button type="button" className="btn enlace" onClick={() => ir('ayuda-gmail')}>¿Cómo conectarlo?</button>
            </div>
            <span className="ayuda">Para leer tus alertas de LinkedIn, Indeed o Bumeran y enviar postulaciones por mail. Sin Gmail, la app igual funciona.</span>
            <div className="fila" style={{ alignItems: 'flex-end' }}>
              <label className="campo" style={{ flex: '1 1 240px' }}>Tu Gmail
                <input type="email" value={gmailUser} onChange={(e) => setGmailUser(e.target.value)} placeholder="tunombre@gmail.com" autoComplete="off" />
              </label>
              <label className="campo" style={{ flex: '1 1 240px' }}>Contraseña de aplicación de Gmail
                <input type="password" value={gmailClave} onChange={(e) => setGmailClave(e.target.value)}
                  placeholder={estado.gmail ? 'Guardada ✓ (escribí otra para cambiarla)' : '16 letras'} autoComplete="new-password" />
              </label>
              <button type="button" className="btn" onClick={() => probar('gmail')} disabled={!!ocupado || !gmailUser || (!gmailClave && !estado.gmail)}>
                {ocupado === 'gmail' ? 'Probando…' : 'Probar'}
              </button>
            </div>
          </div>

          <div className="col">
            <h3>Inteligencia artificial</h3>
            <span className="ayuda">Elegí con qué IA la app lee las ofertas. Podés cambiarla cuando quieras.</span>
            <div className="provs" role="group" aria-label="Proveedor de IA">
              {PROVEEDORES.map((p) => (
                <button key={p.id} type="button" className="prov" aria-pressed={proveedor === p.id} onClick={() => setProveedor(p.id)}>
                  <b>{p.nombre}</b>
                  <span><span className={`etiqueta ${p.tagClase}`}>{p.tag}</span></span>
                  {estado.claves[p.id] && <span className="chico" style={{ color: 'var(--verde)' }}>Key guardada ✓</span>}
                </button>
              ))}
            </div>
            <div className="fila" style={{ alignItems: 'flex-end' }}>
              <label className="campo" style={{ flex: 1 }}>API key de {prov.nombre}
                <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password"
                  placeholder={tieneClave ? 'Guardada ✓ (pegá otra para cambiarla)' : prov.placeholder} />
              </label>
              <button type="button" className="btn" onClick={() => probar('ia')} disabled={!!ocupado || (!clave && !tieneClave)}>
                {ocupado === 'ia' ? 'Probando…' : 'Probar'}
              </button>
            </div>
            <div className="fila entre">
              <span className="ayuda">{prov.nota}</span>
              <button type="button" className="btn enlace" onClick={() => ir('ayuda-api')}>¿Cómo consigo mi API key?</button>
            </div>
            {prov.aviso && <div className="aviso ambar">{prov.aviso}</div>}
          </div>
        </section>

        <div className="fila entre">
          <span className="sub">Nada se envía sin tu confirmación.</span>
          <button type="button" className="btn prim" onClick={empezar} disabled={!!ocupado}>
            {ocupado === 'perfil' ? 'Armando tu perfil con la IA…' : ocupado === 'empezar' ? 'Guardando…' : estado.busquedas.some((x) => x.tienePerfil) ? 'Guardar y buscar' : 'Empezar a buscar'}
          </button>
        </div>
      </main>
    </>
  );
}
