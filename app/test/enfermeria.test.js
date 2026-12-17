// Portados de enfermeria/tests/test_enfermeria.py: sin red y sin API key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearPrefiltro, PERFIL_EJEMPLO } from '../motor/rubros/enfermeria.js';
import { extraerLlamados } from '../motor/fuentes/concursos.js';
import { rubro } from '../motor/agente.js';
import { htmlATexto, oferta, ultimaFecha } from '../motor/util.js';

const pf = crearPrefiltro(PERFIL_EJEMPLO);
const of = (titulo, ubicacion = 'CABA', desc = '', fuente = 'indeed') => oferta(fuente, 'inst', 1, titulo, ubicacion, 'https://x', desc);
const llamados = (html) => {
  const { texto, links } = htmlATexto(html);
  return extraerLlamados(texto, links, 'https://buenosaires.gob.ar/node/1');
};
const dmy = (dias) => new Date(Date.now() + dias * 86400000).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

test('titulo y subtitulo son un solo llamado', () => {
  const html = `<h2>Concurso Público y abierto para Enfermería para el Hospital General de Agudos</h2>
    <p>Llámese a Concurso Público y Abierto para la cobertura de un cargo de enfermeria</p>
    <p>PERÍODO DE INSCRIPCIÓN: 09, 10 y 11 de septiembre de 2026 (inclusive).</p>`;
  assert.equal(llamados(html).length, 1);
});

test('dos llamados seguidos quedan separados y comparten fecha', () => {
  const html = `<p>Período de inscripción: 28, 29 y 30 de abril de 2026 inclusive.</p>
    <p>Llámese a concurso para dieciseis (16) vacantes de Enfermero Profesional y/o Licenciado en Enfermería, 18 horas</p>
    <p>Descargar</p>
    <p>Llámese a concurso para dieciseis (16) vacantes de Enfermero Profesional y/o Licenciado en Enfermería, 35 horas</p>`;
  const ls = llamados(html);
  assert.equal(ls.length, 2);
  assert.ok(ls.every((l) => l.descripcion.includes('abril de 2026')));
});

test('usa numero de disposicion como id y junta pdfs', () => {
  const html = `<p>Llamado a concurso por Disposición N° 2026-265-GCABA-HGACA</p>
    <p>Llamado a Selección para la cobertura de cuatro (4) cargos de Enfermería (Enfermera/o Profesional y/o Licenciada/o)</p>
    <p><a href="/files/DI-2026-265.pdf">Descargar</a></p>`;
  const [l] = llamados(html);
  assert.equal(l.clave, '2026-265-GCABA-HGACA');
  assert.deepEqual(l.pdfs, ['https://buenosaires.gob.ar/files/DI-2026-265.pdf']);
});

test('ultima fecha en todos los formatos', () => {
  assert.equal(ultimaFecha('Inscripción: 14 de Diciembre de 2026. Cierre: 16 de Diciembre de 2026'), '2026-12-16');
  assert.equal(ultimaFecha('PERÍODO: 15/07/2026 hasta el 17/07/2026'), '2026-07-17');
  assert.equal(ultimaFecha('28, 29 y 30 de abril de 2026 inclusive'), '2026-04-30');
  assert.equal(ultimaFecha('31/02/2026 no existe'), null);
  assert.equal(ultimaFecha('sin fecha'), null);
});

test('descarta concurso cerrado y deja el abierto', () => {
  const t = 'Llamado para Enfermero Profesional y/o Licenciado, 3 cargos';
  assert.ok(!pf(of(t, 'CABA', `Inscripción hasta ${dmy(-10)}`, 'concurso-gcaba'))[0]);
  assert.ok(pf(of(t, 'CABA', `Inscripción hasta ${dmy(2)}`, 'concurso-gcaba'))[0]);
});

test('licenciatura excluyente', () => {
  assert.ok(!pf(of('Licenciado/a en Enfermería - Neonatología', 'CABA', 'Licenciatura en Enfermería con matrícula vigente (excluyente).'))[0]);
  assert.ok(pf(of('Licenciados/as y/o Enfermeros/as Profesionales', 'CABA', 'Licenciatura en Enfermería excluyente o Enfermero profesional'))[0]);
});

test('concurso solo para licenciados', () => {
  assert.ok(!pf(of('Llámese a concurso para tres (3) cargos para el puesto de Licenciado/a en Enfermería', 'CABA', '', 'concurso-gcaba'))[0]);
  assert.ok(pf(of('Llamado para Enfermero o Licenciado/a en Enfermería, 3 cargos', 'CABA', '', 'concurso-gcaba'))[0]);
});

test('otros descartes', () => {
  assert.ok(!pf(of('Ayudante de Enfermería'))[0]);
  assert.ok(!pf(of('Enfermero/a', 'Córdoba, Córdoba'))[0]);
  assert.ok(!pf(of('Médico clínico'))[0]);
  assert.ok(pf(of('Enfermero/a para Terapia Intensiva', 'Lomas de Zamora'))[0]);
});

test('Salud: los puestos elegidos deciden qué profesiones busca', () => {
  const pfB = (puestos) => rubro('enfermeria', { puestos }).crearPrefiltro({});
  const medico = pfB(['Médico/a clínico/a', 'Guardia']);
  assert.ok(medico(of('Médico clínico para guardia', 'CABA'))[0]);
  assert.ok(!medico(of('Técnico radiólogo', 'CABA'))[0]);
  const rx = pfB(['Técnico/a radiólogo/a']);
  assert.ok(rx(of('Técnico en Diagnóstico por Imágenes - tomografía', 'Lanús'))[0]);
  assert.ok(!rx(of('Enfermero/a profesional', 'Lanús'))[0]);
  const ambos = pfB(['Enfermero/a profesional', 'Kinesiólogo/a']);
  assert.ok(ambos(of('Kinesiólogo para UTI', 'CABA'))[0]);
  assert.ok(ambos(of('Enfermero/a para Terapia Intensiva', 'CABA'))[0]);
  // la Licenciatura en Enfermería excluyente no le importa a un médico
  assert.ok(medico(of('Médico de planta', 'CABA', 'Requisitos: Licenciatura excluyente en Medicina... '))[0]);
  // la palabra clave de las fuentes también sigue a los puestos
  assert.ok(rubro('enfermeria', { puestos: ['Bioquímico/a'] }).CLAVE.test('Llamado a concurso: Bioquímico de guardia'));
});
