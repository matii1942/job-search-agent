// Boletines municipales y panel de Fuentes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { idsDeBoletines, LLAMADO_BOLETIN } from '../motor/fuentes/boletines.js';
import { extraerLlamados, ENF } from '../motor/fuentes/concursos.js';
import { crearServicio } from '../motor/servicio.js';
import { PERFIL_EJEMPLO } from '../motor/rubros/enfermeria.js';
import { oferta } from '../motor/util.js';

test('lista de boletines de un municipio: los más nuevos primero', () => {
  const html = '<a href="/bulletins/15720">571º de Quilmes</a><a href="/bulletins/15801">579º</a><a href="/bulletins/15801/contents/1">x</a><a href="/cities/101?page=2">2</a>';
  assert.deepEqual(idsDeBoletines(html), [15801, 15720]);
  // formato real de SIBOM: cada boletín es un botón dentro de un formulario
  const real = '<li><a href="/bulletins">BOLETINES</a></li><div class="row bulletin"><p class="bulletin-title">579º de Quilmes</p><form class="button_to" method="get" action="/bulletins/16302"><input type="submit" value="Ver Boletín" /></form></div><div class="row bulletin"><form class="button_to" method="get" action="/bulletins/16286"></form></div>';
  assert.deepEqual(idsDeBoletines(real), [16302, 16286]);
});

test('en el boletín encuentra llamados de enfermería y no designaciones', () => {
  const texto = [
    'Decreto Nº 2208/2026',
    'ARTÍCULO 1°: Desígnase a PÉREZ, Ana como Enfermera Profesional en el Hospital Municipal, cargo de planta temporaria.',
    'Decreto Nº 2301/2026',
    'ARTÍCULO 1°: Llámase a concurso abierto de antecedentes para cubrir seis (6) cargos de Enfermero/a Profesional en el Hospital Municipal Oller.',
    'Inscripción del 10/12/2026 al 30/12/2026 en la Secretaría de Salud.',
  ].join('\n');
  const ls = extraerLlamados(texto, [], 'https://sibom.slyt.gba.gob.ar/bulletins/1', true, ENF, LLAMADO_BOLETIN);
  assert.equal(ls.length, 1);
  assert.match(ls[0].titulo, /Llámase a concurso/);
  assert.match(ls[0].descripcion, /30\/12\/2026/);
});

test('panel de fuentes: estado de cada una, páginas propias y lo que no cubre', async () => {
  const datos = mkdtempSync(join(tmpdir(), 'jsa-fuentes-'));
  const fuentesFn = () => [
    ['Hospitales de la Ciudad de Buenos Aires (CAPE)', async () => [oferta('concurso-gcaba', 'Hospital X', 1, 'Llamado para Enfermero/a Profesional', 'CABA', 'u', 'x')]],
    ['Boletines oficiales municipales (Quilmes, Lanús, Avellaneda, Berazategui, Florencio Varela)', async () => { throw new Error('no se pudo conectar'); }],
  ];
  const s = crearServicio({ datos, secretos: { leer: () => null, guardar() {} }, fuentesFn });
  const { id } = await s.llamar('agregarBusqueda', { motor: 'enfermeria' });
  writeFileSync(join(datos, 'busquedas', id, 'perfil.json'), JSON.stringify(PERFIL_EJEMPLO));
  let f = await s.llamar('fuentes', { id });
  assert.equal(f.fecha, null);
  assert.ok(f.fuentes.some((x) => /Boletines oficiales municipales/.test(x.nombre)));
  assert.ok(f.fuentes.some((x) => x.nombre === 'alertas de Gmail'));
  assert.match(f.noCubre, /Almirante Brown/);

  await assert.rejects(s.llamar('agregarPagina', { id, nombre: 'x', url: 'no es una url' }), /no es válida/);
  f = await s.llamar('agregarPagina', { id, nombre: 'Hospital Municipal de Burzaco', url: 'https://example.com/trabaja-con-nosotros' });
  assert.ok(f.fuentes.find((x) => x.propia && x.url === 'https://example.com/trabaja-con-nosotros'));

  await s.buscar();
  f = await s.llamar('fuentes', { id });
  assert.ok(f.fecha);
  const cape = f.fuentes.find((x) => x.nombre.startsWith('Hospitales de la Ciudad'));
  assert.equal(cape.cantidad, 1);
  assert.equal(f.fuentes.find((x) => x.nombre.startsWith('Boletines')).error, 'no se pudo conectar');
  assert.equal(f.fuentes.find((x) => x.nombre === 'alertas de Gmail').error, 'Gmail no está conectado');

  f = await s.llamar('quitarPagina', { id, url: 'https://example.com/trabaja-con-nosotros' });
  assert.ok(!f.fuentes.some((x) => x.propia));
});
