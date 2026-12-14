// Llama al motor a traves del puente de Electron (window.jsa, ver electron/preload.cjs).
export async function api(nombre, datos = {}) {
  if (!window.jsa) throw new Error('Abrí la app con Electron (npm start).');
  const r = await window.jsa.llamar(nombre, datos);
  if (!r.ok) throw new Error(r.error);
  return r.datos;
}

export const abrir = (url) => window.jsa?.abrir(url);
export const abrirDatos = () => window.jsa?.abrirDatos();
export const elegirCarpeta = () => window.jsa?.elegirCarpeta();

export async function leerArchivo(file) {
  return new Uint8Array(await file.arrayBuffer());
}
