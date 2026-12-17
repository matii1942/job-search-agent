// Recorrido completo del servicio que usa la ventana, sin red: fuentes e IA simuladas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearServicio } from '../motor/servicio.js';
import { PERFIL_EJEMPLO } from '../motor/rubros/programacion.js';
import { oferta } from '../motor/util.js';
import * as DB from '../motor/db.js';

const STACK = 'React TypeScript Node.js PostgreSQL. Envianos tu CV a talento@acme.com';

function armar() {
  const datos = mkdtempSync(join(tmpdir(), 'jsa-srv-'));
  const guardados = {};
  const secretos = { leer: (n) => guardados[n] || null, guardar: (n, v) => { if (v) guardados[n] = v; else delete guardados[n]; } };
  const pedidos = [];
  const crearIAFn = () => ({
    async preguntar(prompt) {
      pedidos.push(prompt);
      if (prompt.includes('mail de postulacion')) return '{"asunto": "Postulación Full Stack", "cuerpo": "Hola, ..."}';
      if (prompt.includes('seguimiento')) return 'Hola, quería saber cómo sigue el proceso.';
      return prompt.includes('BC Tecnolog') ? '{"puntaje": 81, "motivos": ["a"], "es_intermediario": true}'
        : '{"puntaje": 88, "motivos": ["stack"], "faltantes": [], "idioma_cv": "es"}';
    },
  });
  const fuentesFn = () => [['simulada', async () => [
    oferta('greenhouse', 'acme', 1, 'Full Stack Developer', 'Remote, LATAM', 'https://acme/1', STACK, { remoto: true }),
    oferta('greenhouse', 'BC Tecnología', 2, 'React Developer', 'Remote, LATAM', 'https://bc/2', STACK, { remoto: true }),
    oferta('greenhouse', 'acme', 3, 'Sales Manager', 'Remote', 'https://acme/3', STACK, { remoto: true }),
  ]]];
  const s = crearServicio({ datos, secretos, crearIAFn, fuentesFn });
  return { s, datos, pedidos, guardados };
}

test('configuración, claves y búsquedas', async () => {
  const { s, guardados } = armar();
  let e = await s.llamar('estado');
  assert.equal(e.config.limites.consultora, 3);
  assert.equal(e.claves.claude, false);
  e = await s.llamar('guardarSecretos', { api_groq: ' gsk_x ', gmail: 'abcd efgh ijkl mnop', otro: 'no' });
  assert.equal(guardados.api_groq, 'gsk_x');
  assert.equal(guardados.gmail, 'abcdefghijklmnop');
  assert.ok(!('otro' in guardados));
  e = await s.llamar('guardarConfig', { proveedor: 'groq', limites: { puntaje: 75 } });
  assert.equal(e.config.limites.puntaje, 75);
  assert.equal(e.config.limites.consultora, 3);
  await assert.rejects(s.llamar('guardarConfig', { proveedor: 'nada' }), /desconocido/);
  e = await s.llamar('agregarBusqueda', { motor: 'programacion' });
  assert.equal(e.busquedas.length, 1);
  assert.equal(e.busquedas[0].tienePerfil, false);
  await assert.rejects(s.llamar('agregarBusqueda', { motor: 'astrologia' }), /todavía no/);
  await assert.rejects(s.llamar('agregarBusqueda', { motor: 'programacion' }), /Ya tenés/);
  await assert.rejects(s.llamar('agregarBusqueda', { motor: 'otro', nombre: 'Trabajo social' }), /al menos un puesto/);
  const crim = await s.llamar('agregarBusqueda', { motor: 'criminalistica' });
  assert.equal(crim.busquedas.find((b) => b.id === crim.id).info.nombre, 'Criminalística');
  const otra = await s.llamar('agregarBusqueda', { motor: 'otro', nombre: 'Trabajo social', puestos: ['Trabajador social'] });
  assert.equal(otra.busquedas.find((b) => b.id === otra.id).nombre, 'Trabajo social');
  const prog = e.busquedas[0].id;
  e = await s.llamar('editarBusqueda', { id: prog, activa: false });
  assert.equal(e.busquedas[0].activa, false);
});

test('búsqueda, ofertas, carta, postulaciones', async () => {
  const { s, datos, pedidos } = armar();
  await s.llamar('guardarSecretos', { api_claude: 'k' });
  const { id } = await s.llamar('agregarBusqueda', { motor: 'programacion' });
  // sin perfil: la corrida lo avisa y no busca
  let c = await s.buscar();
  assert.ok(c.lineas.some((l) => l.includes('no tiene perfil')));
  writeFileSync(join(datos, 'busquedas', id, 'perfil.json'), JSON.stringify({ ...PERFIL_EJEMPLO, identity: { ...PERFIL_EJEMPLO.identity, cv_files: { es: 'cv.pdf', en: 'cv.pdf' } } }));
  c = await s.buscar();
  assert.ok(c.lineas.some((l) => l.includes('3 ofertas, 3 nuevas')), c.lineas.join('\n'));
  assert.ok(c.lineas.some((l) => l.includes('2 nuevas pasan el filtro')));
  assert.equal(s.leerCfg().ultimaCorrida.length, 10);

  const { ofertas } = await s.llamar('ofertas', { id });
  assert.deepEqual(ofertas.map((o) => o.puntaje), [88, 81]);
  const [acme, bc] = ofertas;
  assert.deepEqual(acme.mails, ['talento@acme.com']);
  assert.equal(acme.consultora, false);
  assert.equal(bc.consultora, true);
  assert.equal(bc.tope.maximo, 3);

  const { carta } = await s.llamar('escribirCarta', { id, n: acme.n });
  assert.equal(carta.asunto, 'Postulación Full Stack');
  assert.ok(pedidos.at(-1).includes('castellano'));

  await assert.rejects(s.llamar('enviarMail', { id, n: acme.n, destino: 'no-es-mail', asunto: 'a', cuerpo: 'b' }), /no es válido/);
  await assert.rejects(s.llamar('enviarMail', { id, n: acme.n, destino: 'talento@acme.com', asunto: 'a', cuerpo: 'b' }), /Gmail/);

  await s.llamar('marcar', { id, n: acme.n, estado: 'postulada', via: 'Formulario' });
  await s.llamar('marcar', { id, n: bc.n, estado: 'descartada' });
  assert.equal((await s.llamar('ofertas', { id })).ofertas.length, 0);

  let p = await s.llamar('registrarPostulacion', { id, empresa: 'Yooli', titulo: 'Software Engineer', via: 'Formulario' });
  assert.equal(p.postulaciones.length, 2);
  const yooli = p.postulaciones.find((x) => x.empresa === 'Yooli');
  p = await s.llamar('actualizarPostulacion', { id, n: yooli.n, estado: 'entrevista', paso: 'Entrevista el 18/12' });
  assert.equal(p.postulaciones.find((x) => x.n === yooli.n).estado, 'entrevista');
  await assert.rejects(s.llamar('actualizarPostulacion', { id, n: yooli.n, estado: 'cualquiera' }), /desconocido/);
  const { mensaje } = await s.llamar('seguimiento', { id, n: yooli.n });
  assert.ok(mensaje.includes('proceso'));

  // la corrida siguiente no repite ofertas ya vistas
  c = await s.buscar();
  assert.ok(c.lineas.some((l) => l.includes('3 ofertas, 0 nuevas')));
});

test('importar una carpeta del agente de Python', async () => {
  const { s, datos } = armar();
  const { id } = await s.llamar('agregarBusqueda', { motor: 'enfermeria' });
  const viejo = join(datos, 'viejo');
  mkdirSync(join(viejo, 'cartas'), { recursive: true });
  writeFileSync(join(viejo, 'perfil.json'), '{"identity": {"name": "X", "cv_files": {"es": "CV.pdf"}}}');
  writeFileSync(join(viejo, 'CV.pdf'), '%PDF-1.4');
  writeFileSync(join(viejo, 'cartas', '1.txt'), 'hola');
  const db = DB.abrir(join(viejo, 'ofertas.db'));
  db.prepare("INSERT INTO ofertas (id, empresa, titulo, estado, fecha_postulacion) VALUES ('a', 'Argerich', 'Concurso', 'postulada', '2026-12-10T10:00:00')").run();
  db.close();
  const r = await s.llamar('importarCarpeta', { id, carpeta: viejo });
  assert.deepEqual(r.traidos.sort(), ['CV.pdf', 'cartas/', 'ofertas.db', 'perfil.json']);
  assert.ok(existsSync(join(datos, 'busquedas', id, 'cartas', '1.txt')));
  assert.equal((await s.llamar('postulaciones', { id })).postulaciones[0].empresa, 'Argerich');
  await assert.rejects(s.llamar('importarCarpeta', { id, carpeta: datos }), /perfil.json/);
  await assert.rejects(s.llamar('ofertas', { id: '../../etc' }), /inválida|No existe/);
});

test('estado de la búsqueda: progreso, resumen y búsqueda automática en otro proceso', async () => {
  const { s, datos } = armar();
  await s.llamar('guardarSecretos', { api_claude: 'k' });
  const { id } = await s.llamar('agregarBusqueda', { motor: 'programacion' });
  writeFileSync(join(datos, 'busquedas', id, 'perfil.json'), JSON.stringify(PERFIL_EJEMPLO));
  const fin = await s.buscar();
  assert.equal(fin.activa, false);
  assert.equal(fin.progreso.fase, 'puntaje');
  assert.equal(fin.progreso.deTotal, 2);
  assert.equal(fin.resumen.nuevas, 2);
  assert.ok(Array.isArray(fin.resumen.puntajes)); // el aviso final cuenta cuántas llegaron al mínimo
  assert.ok(!existsSync(join(datos, 'buscando.json')));

  // otro proceso vivo (la tarea programada) está buscando: la ventana lo ve y no arranca otra
  writeFileSync(join(datos, 'buscando.json'), JSON.stringify({ pid: process.ppid, inicio: new Date().toISOString(),
    progreso: { busqueda: 'Programación y datos', fase: 'fuentes' }, lineas: ['== Programación y datos =='] }));
  const ext = await s.llamar('corrida');
  assert.equal(ext.activa, true);
  assert.equal(ext.externa, true);
  await assert.rejects(s.llamar('buscar', {}), /automática/);
  // si ese proceso ya no existe, el aviso se borra solo
  writeFileSync(join(datos, 'buscando.json'), JSON.stringify({ pid: 999999, inicio: new Date().toISOString() }));
  assert.equal((await s.llamar('corrida')).activa, false);
  assert.ok(!existsSync(join(datos, 'buscando.json')));
});

test('descartadas: motivos, resumen y recuperar', async () => {
  const { s, datos } = armar();
  await s.llamar('guardarSecretos', { api_claude: 'k' });
  const { id } = await s.llamar('agregarBusqueda', { motor: 'programacion' });
  writeFileSync(join(datos, 'busquedas', id, 'perfil.json'), JSON.stringify(PERFIL_EJEMPLO));
  await s.buscar();
  await s.llamar('guardarConfig', { limites: { puntaje: 85 } }); // BC (81) queda debajo del mínimo
  let d = await s.llamar('descartadas', { id });
  const porTitulo = Object.fromEntries(d.descartadas.map((o) => [o.titulo, o]));
  assert.match(porTitulo['Sales Manager'].motivo, /seniority|rol/);
  assert.equal(porTitulo['React Developer'].tipo, 'puntaje');
  assert.ok(Array.isArray(porTitulo['React Developer'].porque)); // lo que falta según la IA
  assert.deepEqual(d.resumen.map(([c]) => c).sort(), ['puntaje bajo', 'rol no relacionado']);
  // la que filtró el prefiltro: se recupera y la IA la puntúa en el momento
  let r = await s.llamar('recuperar', { id, n: porTitulo['Sales Manager'].n });
  assert.equal(r.puntuada, true);
  // la de puntaje bajo: vuelve a Ofertas aunque no llegue al mínimo
  await s.llamar('recuperar', { id, n: porTitulo['React Developer'].n });
  const ofs = (await s.llamar('ofertas', { id })).ofertas;
  assert.deepEqual(ofs.map((o) => o.titulo).sort(), ['Full Stack Developer', 'React Developer', 'Sales Manager']);
  assert.ok(ofs.find((o) => o.titulo === 'React Developer').recuperada);
  d = await s.llamar('descartadas', { id });
  assert.equal(d.descartadas.length, 0);
  // una que descartaste vos también aparece y se puede recuperar
  await s.llamar('marcar', { id, n: ofs[0].n, estado: 'descartada' });
  d = await s.llamar('descartadas', { id });
  assert.equal(d.descartadas[0].motivo, 'la descartaste vos');
});
