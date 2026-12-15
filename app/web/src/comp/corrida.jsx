import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { t } from '../i18n.js';

// Estado de la búsqueda compartido por todas las pantallas. Consulta seguido mientras busca y,
// cada tanto, aunque no esté buscando, para enterarse de la búsqueda automática.
const Ctx = createContext({ corrida: null, iniciar: async () => {} });
export const useBusqueda = () => useContext(Ctx);

export function ProveedorBusqueda({ children, alTerminar }) {
  const [corrida, setCorrida] = useState(null);
  const timer = useRef();
  const previa = useRef(null);

  const consultar = useCallback(async () => {
    clearTimeout(timer.current);
    let c = null;
    try { c = await api('corrida'); } catch { /* reintenta en el próximo ciclo */ }
    if (c) {
      if (previa.current?.activa && !c.activa) alTerminar?.(c);
      previa.current = c;
      setCorrida(c);
    }
    timer.current = setTimeout(consultar, c?.activa ? 1500 : 15000);
  }, [alTerminar]);

  useEffect(() => { consultar(); return () => clearTimeout(timer.current); }, [consultar]);

  const iniciar = useCallback(async (id) => {
    const c = await api('buscar', id ? { id } : {});
    previa.current = c;
    setCorrida(c);
    consultar();
  }, [consultar]);

  return <Ctx.Provider value={{ corrida, iniciar }}>{children}</Ctx.Provider>;
}

export const Ruedita = ({ blanca }) => <span className={`ruedita ${blanca ? 'blanca' : ''}`} aria-hidden="true" />;

// Texto de la etapa: qué está haciendo ahora
export function etapa(c) {
  const p = c?.progreso;
  if (!p) return t('Preparando la búsqueda…');
  const cual = p.total > 1 && p.busqueda ? `${t(p.busqueda)} (${p.n}/${p.total}) · ` : p.busqueda ? `${t(p.busqueda)} · ` : '';
  if (p.fase === 'puntaje' && p.deTotal) return cual + t('Comparando ofertas con tu CV: {0} de {1}', [p.actual, p.deTotal]);
  if (p.fase === 'filtro') return cual + t('Filtrando las ofertas nuevas…');
  return cual + t('Revisando portales, concursos y alertas de mail…');
}

export function PildoraBusqueda({ ir }) {
  const { corrida } = useBusqueda();
  if (!corrida?.activa) return null;
  return (
    <button type="button" className="pildora" onClick={() => ir?.('ofertas')} title={etapa(corrida)}>
      <Ruedita /> {corrida.externa ? t('Búsqueda automática en curso') : t('Buscando ofertas…')}
    </button>
  );
}
