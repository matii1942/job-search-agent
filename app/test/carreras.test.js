// Motor general: carreras nuevas y "otra carrera".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rubro } from '../motor/agente.js';
import { CARRERAS } from '../motor/rubros/carreras.js';
import { extraerLlamados } from '../motor/fuentes/concursos.js';
import { htmlATexto, oferta } from '../motor/util.js';

const of = (titulo, { ubicacion = 'Buenos Aires', desc = '', fuente = 'getonbrd', remoto = null } = {}) =>
  oferta(fuente, 'acme', titulo, titulo, ubicacion, 'https://x', desc, { remoto });
const pf = (motor, busqueda = null, perfil = {}) => rubro(motor, busqueda).crearPrefiltro(perfil);
const dmy = (dias) => new Date(Date.now() + dias * 86400000).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

test('todas las carreras tienen nombre, puestos, regex válidas y al menos una fuente', () => {
  for (const [id, c] of Object.entries(CARRERAS)) {
    assert.ok(c.nombre && c.puestos.length && c.fuentes, id);
    assert.doesNotThrow(() => new RegExp(c.roles, 'i'), id);
    const r = rubro(id);
    assert.ok(r.fuentes().length > 0 || r.EMPRESAS.alertas_mail.activo, id);
    // cada puesto sugerido pasa su propio filtro
    for (const p of c.puestos) assert.ok(pf(id)(of(p))[0], `${id}: ${p}`);
  }
});

test('análisis de datos: pasa lo suyo, descarta lo ajeno', () => {
  const p = pf('datos');
  assert.ok(p(of('Data Analyst Jr', { ubicacion: 'Remote', remoto: true }))[0]);
  assert.ok(p(of('Analista de BI - Power BI', { ubicacion: 'Lomas de Zamora, Buenos Aires', fuente: 'mail-linkedin' }))[0]);
  assert.ok(!p(of('Vendedor de salón'))[0]);
  assert.ok(!p(of('Head of Data Analytics'))[0]);
  assert.ok(!p(of('Data Analyst', { ubicacion: 'Santiago, Chile' }))[0]);
  assert.ok(!p(of('Data Analyst', { ubicacion: 'Córdoba, Córdoba' }))[0]);
  assert.ok(!p(of('Data Analyst', { ubicacion: 'Remote', remoto: true, desc: 'You must be eligible to work in the United States.' }))[0]);
});

test('criminalística: concursos abiertos sí, cerrados no', () => {
  const p = pf('criminalistica');
  const abierto = of('Concurso para peritos en criminalística', { fuente: 'pagina', desc: `Inscripción hasta el ${dmy(5)}` });
  const cerrado = of('Concurso para peritos en criminalística', { fuente: 'pagina', desc: `Inscripción hasta el ${dmy(-3)}` });
  assert.ok(p(abierto)[0]);
  assert.match(p(cerrado)[1], /cerrada/);
  assert.ok(p(of('Técnico en Papiloscopía', { fuente: 'mail-bumeran' }))[0]);
});

test('el monitor de páginas encuentra llamados de peritos', () => {
  const { texto, links } = htmlATexto(`<p>Novedades</p><p>Convocatoria a concurso para cubrir 78 cargos de peritos de la Policía Judicial</p>
    <p>Inscripción del 10/12/2026 al 23/12/2026</p><p>Jornada de capacitación en derecho penal</p>`);
  const ls = extraerLlamados(texto, links, 'https://www.mpba.gov.ar/', true, new RegExp(CARRERAS.criminalistica.palabras, 'i'));
  assert.equal(ls.length, 1);
  assert.match(ls[0].descripcion, /23\/12\/2026/);
});

test('otra carrera: usa los puestos que escribió la persona', () => {
  const b = { motor: 'otro', nombre: 'Trabajo social', puestos: ['Trabajador social', 'Acompañante terapéutico'] };
  const p = pf('otro', b);
  assert.ok(p(of('Trabajadora Social para hogar de día'))[0]);
  assert.ok(p(of('Acompañante terapéutico - zona sur', { fuente: 'mail-zonajobs' }))[0]);
  assert.ok(!p(of('Desarrollador React'))[0]);
  assert.deepEqual(rubro('otro', b).fuentes().map(([n]) => n), ['getonbrd/Trabajador social', 'getonbrd/Acompañante terapéutico']);
});

test('siempre_incluir del perfil también funciona en carreras nuevas', () => {
  const p = pf('rrhh', null, { prefiltro: { siempre_incluir: ['people partner'] } });
  assert.ok(p(of('People Partner Lead'))[0]);
});
