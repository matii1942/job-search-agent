import { useRef, useState } from 'react';
import { api, leerArchivo } from '../api.js';
import { Cabecera } from '../comp/comunes.jsx';
import { PROVEEDORES } from '../proveedores.js';

export default function Configuracion({ estado, recargar, ir, avisar, setBusquedaId }) {
  const cfg = estado.config;
  const primera = estado.busquedas[0];
  const [nombre, setNombre] = useState(cfg.nombre);
  const [motor, setMotor] = useState(primera?.motor || 'programacion');
  const [carreraOtra, setCarreraOtra] = useState(primera?.motor === 'otro' ? primera.nombre : '');
  const buscarExistente = (m, nombreOtra) => estado.busquedas.find((b) => b.motor === m
    && (m !== 'otro' || b.nombre.toLowerCase() === String(nombreOtra || '').trim().toLowerCase()));
  const infoMotor = estado.motores.find((m) => m.motor === motor);
  const [puestos, setPuestos] = useState(() => {
    const base = buscarExistente(motor, carreraOtra)?.puestos || infoMotor.puestos;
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

  function cambiarMotor(m, puestosSugeridos = null) {
    setMotor(m);
    const base = puestosSugeridos || buscarExistente(m, carreraOtra)?.puestos || estado.motores.find((x) => x.motor === m).puestos;
    setPuestos(base.map((p) => ({ label: p, on: true })));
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
        const m = estado.motores.some((x) => x.motor === s.carrera) ? s.carrera : motor;
        if (m === 'otro' && s.carrera_otra) setCarreraOtra(s.carrera_otra);
        cambiarMotor(m, s.puestos?.length ? s.puestos : null);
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
    if (motor === 'otro' && !carreraOtra.trim()) return avisar('Escribí el nombre de tu carrera.', true);
    const elegidos = puestos.filter((p) => p.on).map((p) => p.label);
    if (!elegidos.length) return avisar('Elegí al menos un puesto.', true);
    setOcupado('empezar');
    try {
      let e = await guardarClaves();
      let b = e.busquedas.find((x) => x.motor === motor && (motor !== 'otro' || x.nombre.toLowerCase() === carreraOtra.trim().toLowerCase()));
      if (!b) {
        const r = await api('agregarBusqueda', { motor, puestos: elegidos, nombre: motor === 'otro' ? carreraOtra.trim() : undefined });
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
            <span className="campo">Carrera</span>
            <div className="fila" role="group" aria-label="Carrera" style={{ gap: 8 }}>
              {estado.motores.map((m) => (
                <button key={m.motor} type="button" className="chip solido" aria-pressed={motor === m.motor} onClick={() => cambiarMotor(m.motor)}>{m.nombre}</button>
              ))}
            </div>
            {motor === 'otro' && (
              <label className="campo">¿Cuál es tu carrera?
                <input value={carreraOtra} onChange={(e) => setCarreraOtra(e.target.value)} placeholder="Por ejemplo: Trabajo social" />
              </label>
            )}
            {infoMotor?.nota && <div className="aviso azul">{infoMotor.nota}</div>}
          </div>

          {(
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
