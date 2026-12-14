// Portados de programacion/tests/test_programacion.py: sin red y sin API key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearPrefiltro, PERFIL_EJEMPLO } from '../motor/rubros/programacion.js';
import { esIntermediario, puntuar } from '../motor/agente.js';
import { ofertasDeMail } from '../motor/fuentes/mail.js';
import { parsearWwr } from '../motor/fuentes/ats.js';
import { mailsDeContacto } from '../motor/postular.js';
import { oferta } from '../motor/util.js';
import * as DB from '../motor/db.js';

const STACK = 'React TypeScript Node.js PostgreSQL Docker AWS.';
const pf = crearPrefiltro(PERFIL_EJEMPLO);
const of = (titulo, ubicacion = 'Remote', desc = STACK, remoto = true, fuente = 'greenhouse') =>
  oferta(fuente, 'acme', 1, titulo, ubicacion, 'https://x', desc, { remoto });

test('pasa oferta remota con stack', () => assert.ok(pf(of('Full Stack Developer', 'Remote, LATAM'))[0]));

test('descarta ubicacion fuera de zona', () => {
  const [ok, motivo] = pf(of('Software Engineer', 'Remote, Canada'));
  assert.ok(!ok && motivo.includes('ubicacion'));
});

test('descarta residencia en otro pais', () => {
  assert.ok(!pf(of('Full Stack Developer', 'Remote', `${STACK} Requisito: residir en Chile.`))[0]);
  assert.ok(!pf(of('Full Stack Developer', 'Remote', `${STACK} Candidates must be based in the US.`))[0]);
  assert.ok(!pf(of('Full Stack Developer', 'Remote', `${STACK} Es necesario estar radicado también en España.`))[0]);
});

test('no descarta si tambien acepta Argentina', () => {
  assert.ok(pf(of('Full Stack Developer', 'Remote', `${STACK} Residir en Chile o Argentina.`))[0]);
});

test('descarta solo EE. UU.', () => {
  assert.ok(!pf(of('Software Engineer', 'Remote', `${STACK} You must be eligible to work in the United States.`))[0]);
  assert.ok(pf(of('Software Engineer', 'Remote', `${STACK} Company based in the US, hiring globally.`))[0]);
});

test('senior pasa pero lead y ventas no', () => {
  assert.ok(pf(of('Senior Full Stack Engineer'))[0]);
  assert.ok(!pf(of('Staff Engineer'))[0]);
  assert.ok(!pf(of('Sales Engineer'))[0]);
});

test('stack fuera del perfil', () => {
  assert.ok(!pf(of('Software Engineer, iOS'))[0]);
  assert.ok(!pf(of('Full-Stack C#/.NET + React'))[0]);
});

test('siempre_incluir deja pasar roles de datos de salud aunque digan Lead', () => {
  const p = crearPrefiltro({ ...PERFIL_EJEMPLO, prefiltro: { siempre_incluir: ['clinical data', 'healthcare data'] } });
  assert.ok(p(of('Lead Clinical Data Engineer'))[0]);
  assert.ok(!p(of('Director of Clinical Data'))[0]);
});

test('alerta por mail pasa sin descripcion completa', () => {
  assert.ok(pf(of('Full Stack Developer', 'Remote', '', true, 'mail-linkedin'))[0]);
});

test('detecta consultoras', () => {
  assert.ok(esIntermediario('programacion', 'BC Tecnología'));
  assert.ok(esIntermediario('programacion', 'Acme Talent Solutions'));
  assert.ok(esIntermediario('programacion', 'Empresa X', { es_intermediario: true }));
  assert.ok(!esIntermediario('programacion', 'GitLab'));
});

test('lee alerta de LinkedIn y deduplica', () => {
  const html = `<table><tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?t=1">Full Stack Developer</a></td></tr>
    <tr><td>Acme</td></tr><tr><td>Buenos Aires (En remoto)</td></tr>
    <tr><td><a href="https://www.linkedin.com/comm/jobs/view/4123456789/?t=2"><img src="x.png"></a></td></tr></table>`;
  const ofs = ofertasDeMail({ from: 'LinkedIn <jobalerts-noreply@linkedin.com>', subject: 'alerta', html });
  assert.equal(ofs.length, 1);
  assert.equal(ofs[0].url, 'https://www.linkedin.com/jobs/view/4123456789');
  assert.equal(ofs[0].empresa, 'Acme');
  assert.equal(ofs[0].remoto, true);
});

test('lee alertas de Indeed y Torre', () => {
  const indeed = '<a href="https://ar.indeed.com/rc/clk?jk=0a1b2c3d4e5f6789&amp;from=ja">React Dev</a>';
  const torre = '<a href="https://torre.ai/post/JWOqkPGd-javascript-developer?utm=1">JavaScript Developer</a>';
  assert.ok(ofertasDeMail({ from: 'Indeed <alert@indeed.com>', html: indeed })[0].url.endsWith('jk=0a1b2c3d4e5f6789'));
  assert.equal(ofertasDeMail({ from: 'Torre <n@torre.ai>', html: torre })[0].url, 'https://torre.ai/post/JWOqkPGd');
});

test('mail en texto plano tambien se lee', () => {
  const ofs = ofertasDeMail({ from: 'Bumeran <avisos@bumeran.com.ar>', subject: 'x',
    text: 'Desarrollador React\nhttps://www.bumeran.com.ar/empleos/desarrollador-react-1117123456.html' });
  assert.equal(ofs[0].url, 'https://www.bumeran.com.ar/empleos/desarrollador-react-1117123456.html');
});

test('mails de contacto descarta falsos', () => {
  const texto = 'Envia tu CV a seleccion@empresa.com o a info@empresa.com. logo@2x.png noreply@empresa.com';
  assert.deepEqual(mailsDeContacto(texto), ['seleccion@empresa.com', 'info@empresa.com']);
});

test('RSS de We Work Remotely', () => {
  const xml = `<rss><channel><item><title><![CDATA[Acme: Senior React Developer]]></title><region>Anywhere in the World</region>
    <link>https://weworkremotely.com/x</link><guid>g1</guid><description><![CDATA[<p>React &amp; Node</p>]]></description></item></channel></rss>`;
  const [o] = parsearWwr(xml);
  assert.equal(o.empresa, 'Acme');
  assert.equal(o.titulo, 'Senior React Developer');
  assert.equal(o.descripcion, 'React & Node');
});

test('puntuar usa el JSON de la respuesta', async () => {
  const ia = { preguntar: async () => 'Acá va: {"puntaje": 77, "motivos": []}' };
  assert.equal((await puntuar(ia, 'programacion', PERFIL_EJEMPLO, of('Full Stack Developer'))).puntaje, 77);
});

test('aviso de postulacion repetida', () => {
  const db = DB.abrir(join(mkdtempSync(join(tmpdir(), 'jsa-')), 'ofertas.db'));
  db.prepare("INSERT INTO ofertas (id, empresa, titulo, visto_en) VALUES ('1', 'HedgeApple', 'Back-end Developer (Python/Django)', '2026-12-13')").run();
  DB.marcar(db, 1, 'postulada');
  const previas = DB.postulacionesPrevias(db, 'HedgeApple', 'Back-end Developer Python Django - Remote');
  assert.ok(previas.length && previas[0].titulo.startsWith('Back-end Developer'));
  assert.equal(DB.postulacionesPrevias(db, 'Otra', 'Back-end Developer (Python/Django)').length, 0);
  assert.equal(DB.postulacionesAEmpresa(db, 'HedgeApple'), 1);
});
