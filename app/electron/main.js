// Proceso principal de Electron: ventana, puente con el motor y busqueda sin ventana (--buscar).
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearServicio, ErrorUsuario } from '../motor/servicio.js';
import { hoyISO } from '../motor/util.js';
import * as agenda from './agenda.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
app.setName('Job Search Agent');
if (process.env.JSA_DATOS) app.setPath('userData', process.env.JSA_DATOS); // carpeta de datos alternativa (pruebas)

// Claves (API keys y contraseña de Gmail) cifradas con el almacen del sistema (DPAPI en Windows)
function crearSecretos(datos) {
  const archivo = join(datos, 'secretos.json');
  const leerTodo = () => (existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) : {});
  const cifrar = safeStorage.isEncryptionAvailable();
  return {
    leer(nombre) {
      const v = leerTodo()[nombre];
      if (!v) return null;
      try {
        return v.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v.slice(6);
      } catch {
        return null;
      }
    },
    guardar(nombre, valor) {
      const todo = leerTodo();
      if (!valor) delete todo[nombre];
      else todo[nombre] = cifrar ? `enc:${safeStorage.encryptString(valor).toString('base64')}` : `plain:${valor}`;
      writeFileSync(archivo, JSON.stringify(todo), { mode: 0o600 });
    },
  };
}

let servicio;

function iniciarServicio() {
  const datos = app.getPath('userData');
  // JSA_IA_FALSA: solo para probar la interfaz sin gastar consultas
  const crearIAFn = process.env.JSA_IA_FALSA ? () => ({ preguntar: async (p) => (p.includes('mail de postulacion')
    ? '{"asunto": "Postulación: Full-Stack IA / React / Node.js", "cuerpo": "Hola, equipo de BC Tecnología:\\n\\nMe interesa el puesto de Full-Stack con React y Node.js. Trabajo con TypeScript, React y Node.js...\\n\\nSaludos,\\nMatías Ariel Acosta"}'
    : 'Hola, quería saber cómo sigue el proceso. ¡Gracias!') }) : undefined;
  servicio = crearServicio({ datos, secretos: crearSecretos(datos), agenda, ...(crearIAFn ? { crearIAFn } : {}) });
  return datos;
}

async function buscarSinVentana() {
  const datos = iniciarServicio();
  const cfg = servicio.leerCfg();
  if (process.argv.includes('--si-no-corrio') && cfg.ultimaCorrida === hoyISO()) return;
  const log = join(datos, 'ultima-busqueda.log');
  writeFileSync(log, `Búsqueda automática ${new Date().toLocaleString('es-AR')}\n`);
  await servicio.buscar(null, (t) => appendFileSync(log, `${t}\n`));
}

function crearVentana() {
  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 900, minHeight: 640, backgroundColor: '#F6F7F9', title: 'Job Search Agent',
    autoHideMenuBar: true,
    icon: join(AQUI, '..', 'build', 'icon.png'),
    webPreferences: { preload: join(AQUI, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // los links externos se abren en el navegador, nunca dentro de la app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !url.startsWith(process.env.VITE_DEV_SERVER_URL || '\u0000')) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(join(AQUI, '..', 'web', 'dist', 'index.html'));
  return win;
}

ipcMain.handle('jsa', async (_e, nombre, body) => {
  try {
    return { ok: true, datos: await servicio.llamar(nombre, body) };
  } catch (e) {
    return { ok: false, error: e instanceof ErrorUsuario ? e.message : `Error inesperado: ${e.message}` };
  }
});
ipcMain.handle('abrir', (_e, url) => {
  if (/^https?:\/\//.test(String(url))) shell.openExternal(url);
});
ipcMain.handle('abrirDatos', () => shell.openPath(app.getPath('userData')));
ipcMain.handle('elegirCarpeta', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Carpeta del agente (la que tiene perfil.json)' });
  return r.canceled ? null : r.filePaths[0];
});

if (process.argv.includes('--buscar')) {
  app.whenReady().then(buscarSinVentana).finally(() => app.quit());
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
  });
  app.whenReady().then(async () => {
    iniciarServicio();
    const win = crearVentana();
    if (process.env.JSA_CAPTURAS) (await import('./capturas.js')).capturar(win, process.env.JSA_CAPTURAS);
  });
  app.on('window-all-closed', () => app.quit());
}
