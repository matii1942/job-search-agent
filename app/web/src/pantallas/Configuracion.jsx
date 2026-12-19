import { useRef, useState } from 'react';
import { api, leerArchivo } from '../api.js';
import { Cabecera } from '../comp/comunes.jsx';
import { PROVEEDORES } from '../proveedores.js';
import { t } from '../i18n.js';
import { useBusqueda } from '../comp/corrida.jsx';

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
    const ya = buscarExistente(motor, carreraOtra)?.puestos;
    return conExtras(ya || infoMotor.puestos, infoMotor.puestosExtra);
  });
  const [nuevoPuesto, setNuevoPuesto] = useState('');
  const [proveedor, setProveedor] = useState(cfg.proveedor);
  const [clave, setClave] = useState('');
  const [gmailUser, setGmailUser] = useState(cfg.gmailUser);
  const [gmailClave, setGmailClave] = useState('');
  const [cv, setCv] = useState(cfg.cv);
  const [arrastrando, setArrastrando] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [cambios, setCambios] = useState(false); // carrera o puestos tocados y sin guardar
  const inputCv = useRef();
  const yaUsa = estado.busquedas.some((b) => b.tienePerfil);
  const { iniciar } = useBusqueda();
  const prov = PROVEEDORES.find((p) => p.id === proveedor);
  const tieneClave = estado.claves[proveedor];

  function cambiarMotor(m, puestosSugeridos = null) {
    setMotor(m);
    setCambios(true);
    const info = estado.motores.find((x) => x.motor === m);
    const base = puestosSugeridos || buscarExistente(m, carreraOtra)?.puestos || info.puestos;
    setPuestos(conExtras(base, info.puestosExtra));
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
    if (!file.name.toLowerCase().endsWith('.pdf')) return avisar(t('El CV tiene que ser un PDF.'), true);
    setOcupado('cv');
    try {
      await guardarClaves();
      const r = await api('cargarCv', { archivo: file.name, datos: await leerArchivo(file) });
      setCv(r.archivo);
      if (!r.leido) avisar(t('Guardé el CV, pero no pude leer su texto (¿es un PDF escaneado?).'), true);
      const s = r.sugerencia;
      if (s && !s.error) {
        if (s.nombre && !nombre) setNombre(s.nombre);
        const m = estado.motores.some((x) => x.motor === s.carrera) ? s.carrera : motor;
        if (m === 'otro' && s.carrera_otra) setCarreraOtra(s.carrera_otra);
        cambiarMotor(m, s.puestos?.length ? s.puestos : null);
        avisar(t('Leí tu CV y te sugerí puestos.'));
      } else if (s?.error) {
        avisar(t('Guardé el CV. La IA no pudo leerlo: {0}', [s.error]), true);
      } else if (r.leido) {
        avisar(t('CV guardado. Con la API key cargada, la app te sugiere puestos.'));
      }
    } catch (e) {
      avisar(t(e.message), true);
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
        avisar(t('La API key de {0} funciona.', [prov.nombre]));
      } else {
        await api('probarGmail');
        avisar(t('Gmail conectado.'));
      }
    } catch (e) {
      avisar(t(e.message), true);
    } finally {
      setOcupado('');
    }
  }

  // Guarda tus datos, la carrera y los puestos. Con buscar=true además arranca la búsqueda.
  async function guardarTodo(buscar) {
    if (motor === 'otro' && !carreraOtra.trim()) return avisar(t('Escribí el nombre de tu carrera.'), true);
    const elegidos = puestos.filter((p) => p.on).map((p) => p.label);
    if (!elegidos.length) return avisar(t('Elegí al menos un puesto.'), true);
    setOcupado(buscar ? 'empezar' : 'guardar');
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
        const falta = !cv ? t('Cargá tu CV para que la app sepa qué buscar.')
          : !e.claves[proveedor] ? t('Falta la API key de {0}.', [prov.nombre]) : '';
        if (falta && buscar) throw new Error(falta);
        if (!falta) {
          setOcupado('perfil');
          await api('armarPerfil', { id: b.id });
        }
      }
      e = await recargar();
      setCambios(false);
      setBusquedaId(b.id);
      if (buscar) await iniciar(b.id);
      // primera vez y sin perfil todavía (falta el CV o la API key): se queda acá para completar lo que falta
      if (!buscar && !e.busquedas.some((x) => x.tienePerfil)) {
        return avisar(t('Guardado. Cuando cargues tu CV y la API key, tocá «Empezar a buscar».'));
      }
      if (!buscar) avisar(t('Cambios guardados.'));
      ir('ofertas');
    } catch (err) {
      avisar(t(err.message), true);
    } finally {
      setOcupado('');
    }
  }
  const empezar = () => guardarTodo(true);

  const agregarPuesto = () => {
    const txt = nuevoPuesto.trim();
    if (txt && !puestos.some((p) => p.label.toLowerCase() === txt.toLowerCase())) { setPuestos([...puestos, { label: txt, on: true }]); setCambios(true); }
    setNuevoPuesto('');
  };

  return (
    <>
      <Cabecera pantalla="config" ir={ir} sinNav={!yaUsa} />
      <main className="contenido angosto">
        {yaUsa && (
          <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { if (cambios) avisar(t('Saliste sin guardar: la carrera y los puestos quedaron como estaban.'), true); ir('ofertas'); }}>{t('← Volver a Ofertas')}</button>
        )}
        <div className="col">
          <h1>{t('Configurá tu búsqueda')}</h1>
          <span className="sub">{t('Tus datos quedan guardados solo en tu compu. Podés cambiar todo después.')}</span>
        </div>

        <section className="tarjeta" aria-labelledby="t-datos">
          <div className="fila"><span className="paso-num">1</span><h2 id="t-datos">{t('Tus datos')}</h2></div>
          <div
            className={`zona-cv ${arrastrando ? 'arrastrando' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastrando(false); subirCv(e.dataTransfer.files[0]); }}
          >
            <div className="col" style={{ flex: 1 }}>
              <h3>{cv ? t('CV cargado: {0}', [cv]) : t('Cargá tu CV')}</h3>
              <span className="chico sub">
                {ocupado === 'cv' ? t('Leyendo tu CV…') : <>{t('Arrastralo acá o')} <button type="button" className="btn enlace" onClick={() => inputCv.current.click()}>{t('elegí un archivo')}</button> {t('· PDF')}</>}
              </span>
              <span className="ayuda">{t('La app lo lee para completar tus datos y sugerirte puestos.')}</span>
            </div>
            <input ref={inputCv} type="file" accept="application/pdf,.pdf" className="oculto" aria-label={t('Elegir CV')}
              onChange={(e) => { subirCv(e.target.files[0]); e.target.value = ''; }} />
          </div>

          <label className="campo">{t('Nombre')}
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t('Tu nombre y apellido')} />
          </label>

          <div className="col">
            <span className="campo">{t('Carrera')}</span>
            <div className="fila" role="group" aria-label={t('Carrera')} style={{ gap: 8 }}>
              {estado.motores.map((m) => (
                <button key={m.motor} type="button" className="chip solido" aria-pressed={motor === m.motor} onClick={() => cambiarMotor(m.motor)}>{t(m.nombre)}</button>
              ))}
            </div>
            {motor === 'otro' && (
              <label className="campo">{t('¿Cuál es tu carrera?')}
                <input value={carreraOtra} onChange={(e) => setCarreraOtra(e.target.value)} placeholder={t('Por ejemplo: Trabajo social')} />
              </label>
            )}
            {infoMotor?.nota && <div className="aviso azul">{t(infoMotor.nota)}</div>}
          </div>

          {(
            <div className="col">
              <span className="campo">{t('Puestos que buscás')}</span>
              <span className="ayuda">{t('Sugeridos a partir de tu CV. Tocá para elegir o quitar.')}</span>
              <div className="fila">
                {puestos.map((p, i) => (
                  <button key={p.label} type="button" className="chip" aria-pressed={p.on}
                    onClick={() => { setPuestos(puestos.map((x, j) => (j === i ? { ...x, on: !x.on } : x))); setCambios(true); }}>
                    {p.on ? '✓' : '+'} {t(p.label)}
                  </button>
                ))}
                <span className="fila" style={{ gap: 6 }}>
                  <input className="entrada" style={{ minHeight: 36, width: 180 }} value={nuevoPuesto} placeholder={t('Agregar puesto')}
                    aria-label={t('Agregar puesto')} onChange={(e) => setNuevoPuesto(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && agregarPuesto()} />
                  <button type="button" className="btn chico" onClick={agregarPuesto} disabled={!nuevoPuesto.trim()}>{t('Agregar')}</button>
                </span>
              </div>
            </div>
          )}
        </section>

        <section className="tarjeta" aria-labelledby="t-con">
          <div className="fila"><span className="paso-num">2</span><h2 id="t-con">{t('Conexiones')}</h2></div>

          <div className="col">
            <div className="fila entre">
              <h3>{t('Gmail')} <span className="sub chico" style={{ fontWeight: 400 }}>{t('(opcional)')}</span></h3>
              <button type="button" className="btn enlace" onClick={() => ir('ayuda-gmail')}>{t('¿Cómo conectarlo?')}</button>
            </div>
            <span className="ayuda">{t('Para leer tus alertas de LinkedIn, Indeed o Bumeran y enviar postulaciones por mail. Sin Gmail, la app igual funciona.')}</span>
            <div className="fila" style={{ alignItems: 'flex-end' }}>
              <label className="campo" style={{ flex: '1 1 240px' }}>{t('Tu Gmail')}
                <input type="email" value={gmailUser} onChange={(e) => setGmailUser(e.target.value)} placeholder="tunombre@gmail.com" autoComplete="off" />
              </label>
              <label className="campo" style={{ flex: '1 1 240px' }}>{t('Contraseña de aplicación de Gmail')}
                <input type="password" value={gmailClave} onChange={(e) => setGmailClave(e.target.value)}
                  placeholder={estado.gmail ? t('Guardada ✓ (escribí otra para cambiarla)') : t('16 letras')} autoComplete="new-password" />
              </label>
              <button type="button" className="btn" onClick={() => probar('gmail')} disabled={!!ocupado || !gmailUser || (!gmailClave && !estado.gmail)}>
                {ocupado === 'gmail' ? t('Probando…') : t('Probar')}
              </button>
            </div>
          </div>

          <div className="col">
            <h3>{t('Inteligencia artificial')}</h3>
            <span className="ayuda">{t('Elegí con qué IA la app lee las ofertas. Podés cambiarla cuando quieras.')}</span>
            <div className="provs" role="group" aria-label={t('Proveedor de IA')}>
              {PROVEEDORES.map((p) => (
                <button key={p.id} type="button" className="prov" aria-pressed={proveedor === p.id} onClick={() => setProveedor(p.id)}>
                  <b>{p.nombre}</b>
                  <span><span className={`etiqueta ${p.tagClase}`}>{t(p.tag)}</span></span>
                  {estado.claves[p.id] && <span className="chico" style={{ color: 'var(--verde)' }}>{t('Key guardada ✓')}</span>}
                </button>
              ))}
            </div>
            <div className="fila" style={{ alignItems: 'flex-end' }}>
              <label className="campo" style={{ flex: 1 }}>{t('API key de {0}', [prov.nombre])}
                <input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password"
                  placeholder={tieneClave ? t('Guardada ✓ (pegá otra para cambiarla)') : prov.placeholder} />
              </label>
              <button type="button" className="btn" onClick={() => probar('ia')} disabled={!!ocupado || (!clave && !tieneClave)}>
                {ocupado === 'ia' ? t('Probando…') : t('Probar')}
              </button>
            </div>
            <div className="fila entre">
              <span className="ayuda">{t(prov.nota)}</span>
              <button type="button" className="btn enlace" onClick={() => ir('ayuda-api')}>{t('¿Cómo consigo mi API key?')}</button>
            </div>
            {prov.aviso && <div className="aviso ambar">{t(prov.aviso)}</div>}
          </div>
        </section>

        <div className="fila entre">
          <span className="sub">{t('Nada se envía sin tu confirmación.')}</span>
          <div className="fila">
          {cambios && <span className="aviso-chico ambar">{t('Tenés cambios sin guardar')}</span>}
          <button type="button" className="btn" disabled={!!ocupado} onClick={() => guardarTodo(false)}>
            {ocupado === 'guardar' ? t('Guardando…') : t('Guardar sin buscar')}
          </button>
          <button type="button" className="btn prim" onClick={empezar} disabled={!!ocupado}>
            {ocupado === 'perfil' ? t('Armando tu perfil con la IA…') : ocupado === 'empezar' ? t('Guardando…') : estado.busquedas.some((x) => x.tienePerfil) ? t('Guardar y buscar') : t('Empezar a buscar')}
          </button>
          </div>
        </div>
      </main>
    </>
  );
}

// Los puestos elegidos van marcados; las otras opciones de la carrera (por ejemplo, otras profesiones de Salud), sin marcar
function conExtras(elegidos, extras = []) {
  const ya = new Set(elegidos.map((p) => p.toLowerCase()));
  return [...elegidos.map((p) => ({ label: p, on: true })),
    ...(extras || []).filter((p) => !ya.has(p.toLowerCase())).map((p) => ({ label: p, on: false }))];
}
