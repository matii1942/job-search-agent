// Busqueda automatica con el Programador de tareas de Windows: una tarea principal y una de respaldo
// (la de respaldo solo busca si ese dia todavia no se busco, por ejemplo si la compu estaba apagada).
import { execFileSync } from 'node:child_process';
import { app } from 'electron';

export const TAREAS = ['Job Search Agent - principal', 'Job Search Agent - respaldo'];
const DIAS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function comando(respaldo) {
  const extra = respaldo ? ' --si-no-corrio' : '';
  // empaquetada: el .exe de la app; en desarrollo: electron.exe + la carpeta del proyecto
  return app.isPackaged
    ? `"${process.execPath}" --buscar${extra}`
    : `"${process.execPath}" "${app.getAppPath()}" --buscar${extra}`;
}

function schtasks(args) {
  try {
    execFileSync('schtasks', args, { windowsHide: true, stdio: 'pipe' });
    return null;
  } catch (e) {
    return String(e.stderr || e.message).trim();
  }
}

export function aplicar(auto) {
  if (process.platform !== 'win32') return 'La búsqueda automática se programa solo en Windows; acá buscá con el botón "Buscar ahora".';
  for (const t of TAREAS) schtasks(['/Delete', '/TN', t, '/F']);
  const dias = DIAS.filter((_, i) => (auto.dias || [])[i]);
  if (!auto.activa || !dias.length) return 'Búsqueda automática desactivada.';
  for (const [tarea, hora, respaldo] of [[TAREAS[0], auto.hora1, false], [TAREAS[1], auto.hora2, true]]) {
    const err = schtasks(['/Create', '/TN', tarea, '/TR', comando(respaldo), '/SC', 'WEEKLY', '/D', dias.join(','), '/ST', hora, '/F']);
    if (err) return `No pude programar la búsqueda automática: ${err}`;
  }
  return `Listo: busca a las ${auto.hora1}, y si la compu estaba apagada, a las ${auto.hora2}.`;
}
