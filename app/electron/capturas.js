// Solo para desarrollo: recorre las pantallas y guarda capturas (JSA_CAPTURAS=carpeta).
import { app } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const clic = (win, texto) => win.webContents.executeJavaScript(
  `[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(texto)}))?.click()`);

export async function capturar(win, carpeta) {
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  const foto = async (nombre) => {
    await espera(700);
    const alto = await win.webContents.executeJavaScript('document.documentElement.scrollHeight');
    win.setContentSize(1360, Math.min(Math.max(alto, 900), 2400));
    await espera(400);
    writeFileSync(join(carpeta, `${nombre}.png`), (await win.webContents.capturePage()).toPNG());
    win.setContentSize(1360, 900);
  };
  const pasos = (process.env.JSA_PASOS || 'ofertas').split(',');
  for (const p of pasos) {
    const [accion, arg] = p.split(':');
    if (accion === 'clic') await clic(win, arg);
    else if (accion === 'esperar') await espera(Number(arg));
    else await foto(accion);
  }
  const errores = await win.webContents.executeJavaScript('window.__errores || []');
  writeFileSync(join(carpeta, 'errores.json'), JSON.stringify(errores));
  app.quit();
}
