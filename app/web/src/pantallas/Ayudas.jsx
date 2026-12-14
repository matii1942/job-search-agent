import { useState } from 'react';
import { abrir } from '../api.js';
import { Cabecera, Pestanas } from '../comp/comunes.jsx';
import { PROVEEDORES } from '../proveedores.js';

function Marco({ volver, titulo, intro, children }) {
  return (
    <>
      <Cabecera sinNav derecha={<button type="button" className="btn" onClick={volver}>← Volver</button>} />
      <main className="contenido angosto">
        <div className="col">
          <span className="mini">Ayuda</span>
          <h1>{titulo}</h1>
          <span className="sub">{intro}</span>
        </div>
        {children}
        <div><button type="button" className="btn prim" onClick={volver}>Listo, ya la tengo</button></div>
      </main>
    </>
  );
}

function Pasos({ pasos }) {
  return (
    <ol className="pasos">
      {pasos.map(([t, txt], i) => (
        <li key={t}><span className="paso-num">{i + 1}</span><div className="col" style={{ gap: 2 }}><h3>{t}</h3><span className="sub">{txt}</span></div></li>
      ))}
    </ol>
  );
}

export function AyudaApi({ volver, proveedor }) {
  const [sel, setSel] = useState(proveedor);
  const p = PROVEEDORES.find((x) => x.id === sel);
  return (
    <Marco volver={volver} titulo="Cómo conseguir tu API key"
      intro="La API key es la llave que le permite a la app usar una inteligencia artificial para leer las ofertas. Elegí la misma IA que seleccionaste en la configuración.">
      <Pestanas etiqueta="Proveedor" valor={sel} onChange={setSel} items={PROVEEDORES.map((x) => ({ id: x.id, label: x.nombre }))} />
      <section className="tarjeta">
        <Pasos pasos={p.pasos} />
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => abrir(p.url)}>Abrir {p.url.replace('https://', '')}</button>
      </section>
      <section className="tarjeta"><h3>¿Cuánto cuesta?</h3><span className="sub">{p.costo}</span></section>
      <div className="aviso ambar"><div><b>Cuidala como una contraseña.</b> No la compartas con nadie ni la pegues en chats. Si se filtra, borrala en la página donde la creaste y hacé otra.</div></div>
    </Marco>
  );
}

const PASOS_GMAIL = [
  ['Elegí la cuenta de Gmail', 'Puede ser la tuya o una nueva solo para la búsqueda de empleo. Las alertas de los portales tienen que llegar a esa cuenta.'],
  ['Activá la verificación en 2 pasos', 'En myaccount.google.com → Seguridad → Verificación en 2 pasos, agregá tu celular y tocá "Activar". Sin esto, Google no te deja crear la contraseña del paso 3.'],
  ['Creá una contraseña de aplicación', 'Entrá a myaccount.google.com/apppasswords, escribí un nombre (por ejemplo "job-search-agent") y tocá "Crear".'],
  ['Copiá las 16 letras', 'Google las muestra una sola vez. Copialas con el botón de copiar, sin comillas; los espacios no importan.'],
  ['Pegala en la app', 'Volvé a la configuración, escribí tu Gmail y pegá la contraseña en "Contraseña de aplicación de Gmail". Queda guardada solo en tu compu.'],
];

export function AyudaGmail({ volver }) {
  return (
    <Marco volver={volver} titulo="Cómo conectar tu Gmail"
      intro="Con Gmail conectado, la app lee tus alertas de empleo y envía las postulaciones que vos confirmes. Para eso usa una contraseña de aplicación, distinta de tu contraseña de Gmail.">
      <section className="tarjeta">
        <Pasos pasos={PASOS_GMAIL} />
        <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => abrir('https://myaccount.google.com/apppasswords')}>Abrir contraseñas de aplicación</button>
      </section>
      <div className="aviso azul"><div><b>¿Tenés varias cuentas de Google?</b> Antes de cada paso, mirá arriba a la derecha que estés en la misma cuenta que vas a poner en la app. Una contraseña creada en otra cuenta no funciona.</div></div>
      <div className="aviso azul"><div><b>¿Dice "no está disponible para tu cuenta"?</b> Falta activar la verificación en 2 pasos (paso 2). Si Google pide esperar unas horas después de activarla, volvé a intentar más tarde.</div></div>
    </Marco>
  );
}
