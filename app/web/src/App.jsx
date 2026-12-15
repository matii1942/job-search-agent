import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { alCambiarIdioma, setIdioma, t } from './i18n.js';
import { Toast } from './comp/comunes.jsx';
import { ProveedorBusqueda } from './comp/corrida.jsx';
import Configuracion from './pantallas/Configuracion.jsx';
import { AyudaApi, AyudaGmail } from './pantallas/Ayudas.jsx';
import Ofertas from './pantallas/Ofertas.jsx';
import Postulaciones from './pantallas/Postulaciones.jsx';
import Ajustes from './pantallas/Ajustes.jsx';

export default function App() {
  const [estado, setEstado] = useState(null);
  const [pantalla, setPantalla] = useState(null);
  const [volverA, setVolverA] = useState('config');
  const [busquedaId, setBusquedaId] = useState(null);
  const [toast, setToast] = useState(null);
  const timer = useRef();

  const avisar = useCallback((texto, error = false) => {
    setToast({ texto, error });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), error ? 7000 : 3500);
  }, []);

  const recargar = useCallback(async () => {
    const e = await api('estado');
    setIdioma(e.config.idioma);
    setEstado(e);
    return e;
  }, []);

  // cambio de idioma desde la cabecera: se guarda en la configuración y se vuelve a dibujar todo
  alCambiarIdioma(async (i) => {
    setIdioma(i);
    try { setEstado(await api('guardarConfig', { idioma: i })); } catch (err) { avisar(err.message, true); }
  });

  useEffect(() => {
    recargar().then((e) => {
      const listo = e.busquedas.some((b) => b.tienePerfil);
      setPantalla(listo ? 'ofertas' : 'config');
      setBusquedaId(e.busquedas[0]?.id || null);
    }).catch((err) => { setPantalla('config'); avisar(err.message, true); });
  }, [recargar, avisar]);

  // si la búsqueda elegida desapareció, elegir otra
  useEffect(() => {
    if (estado && !estado.busquedas.some((b) => b.id === busquedaId)) setBusquedaId(estado.busquedas[0]?.id || null);
  }, [estado, busquedaId]);

  const ir = (p) => {
    if (p === 'ayuda-api' || p === 'ayuda-gmail') setVolverA(pantalla);
    setPantalla(p);
    window.scrollTo(0, 0);
  };

  const alTerminar = useCallback((c) => {
    recargar();
    avisar(c.resumen ? t('Búsqueda terminada: {0} ofertas nuevas pasaron el filtro.', [c.resumen.nuevas]) : t('Búsqueda terminada.'));
  }, [recargar, avisar]);

  if (!estado || !pantalla) return <div className="vacio">Cargando…</div>;
  const comun = { estado, setEstado, recargar, ir, avisar, pantalla, busquedaId, setBusquedaId };
  return (
    <ProveedorBusqueda alTerminar={alTerminar}>
      {pantalla === 'config' && <Configuracion {...comun} />}
      {pantalla === 'ayuda-api' && <AyudaApi volver={() => ir(volverA)} proveedor={estado.config.proveedor} />}
      {pantalla === 'ayuda-gmail' && <AyudaGmail volver={() => ir(volverA)} />}
      {pantalla === 'ofertas' && <Ofertas {...comun} />}
      {pantalla === 'postulaciones' && <Postulaciones {...comun} />}
      {pantalla === 'ajustes' && <Ajustes {...comun} />}
      <Toast toast={toast} />
    </ProveedorBusqueda>
  );
}
