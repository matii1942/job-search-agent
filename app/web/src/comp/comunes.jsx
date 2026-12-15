import { useEffect } from 'react';
import { idioma, pedirIdioma, t } from '../i18n.js';
import { PildoraBusqueda } from './corrida.jsx';

export const Lupa = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
  </svg>
);

export function Cabecera({ pantalla, ir, derecha, sinNav }) {
  const items = [['ofertas', t('Ofertas')], ['postulaciones', t('Postulaciones')], ['ajustes', t('Ajustes')], ['config', t('Configuración')]];
  return (
    <header className="cabecera">
      <div className="izq">
        <div className="marca"><div className="logo"><Lupa /></div>Job Search Agent</div>
        {!sinNav && (
          <nav className="nav" aria-label={t('Secciones')}>
            {items.map(([id, label]) => (
              <button key={id} type="button" aria-current={pantalla === id ? 'page' : undefined} onClick={() => ir(id)}>{label}</button>
            ))}
          </nav>
        )}
      </div>
      <div className="fila" style={{ gap: 16 }}>
        {pantalla !== 'ofertas' && <PildoraBusqueda ir={sinNav ? null : ir} />}
        {derecha}
        <div className="idiomas" role="group" aria-label={t('Idioma')}>
          {[['es', 'Español'], ['en', 'English']].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={idioma() === id} onClick={() => pedirIdioma(id)}>{label}</button>
          ))}
        </div>
      </div>
    </header>
  );
}

export function Switch({ on, onChange, etiqueta }) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={on} aria-label={etiqueta} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Pestanas({ items, valor, onChange, etiqueta }) {
  return (
    <div role="tablist" aria-label={etiqueta} className="pestanas">
      {items.map((it) => (
        <button key={it.id} type="button" role="tab" aria-selected={it.id === valor} onClick={() => onChange(it.id)}>{it.label}</button>
      ))}
    </div>
  );
}

export function Modal({ titulo, children, onCerrar }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onCerrar]);
  return (
    <div className="fondo-modal" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={titulo}>
        <h2>{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

export function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`toast ${toast.error ? 'error' : ''}`} role="status">{toast.texto}</div>;
}

export const colorPuntaje = (p) => (p >= 80 ? '#15803D' : p >= 70 ? '#2563EB' : '#B45309');
