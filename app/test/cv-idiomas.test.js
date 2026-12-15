// CV en castellano y en inglés por búsqueda: detección de idioma, carta y adjunto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearServicio } from '../motor/servicio.js';
import { detectarIdioma } from '../motor/perfil.js';
import { oferta } from '../motor/util.js';

// PDF mínimo con una línea de texto (Helvetica), con la tabla xref bien calculada
function pdf(texto) {
  const contenido = `BT /F1 12 Tf 50 750 Td (${texto.replace(/[()\\]/g, '')}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const pos = [];
  objs.forEach((o, i) => { pos.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
const ES = 'Matias Acosta. Experiencia de desarrollo con React y Node para la empresa, con conocimientos de SQL en los proyectos de la clinica.';
const EN = 'Matias Acosta. Experience in development with React and Node for the company, with skills in SQL and years of work in the clinic.';

test('detecta el idioma del CV', () => {
  assert.equal(detectarIdioma(ES), 'es');
  assert.equal(detectarIdioma(EN), 'en');
});

test('un CV por idioma: carta y adjunto siguen al CV disponible', async () => {
  const datos = mkdtempSync(join(tmpdir(), 'jsa-cv-'));
  const prompts = [];
  const crearIAFn = () => ({ async preguntar(p) {
    prompts.push(p);
    if (p.includes('mail de postulacion')) return '{"asunto": "A", "cuerpo": "B"}';
    if (p.includes('perfil de búsqueda laboral')) return '{"identity": {"name": "M"}, "target": {}}';
    return '{"puntaje": 90, "idioma_cv": "en"}';
  } });
  const fuentesFn = () => [['simulada', async () => [oferta('greenhouse', 'acme', 1, 'Full Stack Developer', 'Remote, LATAM', 'u', 'React TypeScript Node.js PostgreSQL', { remoto: true })]]];
  const s = crearServicio({ datos, secretos: { leer: () => 'k', guardar() {} }, crearIAFn, fuentesFn });
  const { id } = await s.llamar('agregarBusqueda', { motor: 'programacion' });

  // solo CV en castellano: se detecta, el perfil se arma con él y la carta sale en castellano aunque la oferta sea en inglés
  let r = await s.llamar('cvDeBusqueda', { id, archivo: 'CV-ES.pdf', datos: pdf(ES) });
  assert.equal(r.idioma, 'es');
  assert.deepEqual(r.busquedas[0].cvs, { es: 'CV-ES.pdf' });
  await s.llamar('armarPerfil', { id });
  assert.ok(prompts.at(-1).includes('conocimientos de SQL'));
  let perfil = JSON.parse(readFileSync(join(datos, 'busquedas', id, 'perfil.json'), 'utf8'));
  assert.deepEqual(perfil.identity.cv_files, { es: 'CV-ES.pdf', en: 'CV-ES.pdf' });
  await s.buscar();
  const [o] = (await s.llamar('ofertas', { id })).ofertas;
  await s.llamar('escribirCarta', { id, n: o.n });
  assert.ok(prompts.at(-1).includes('en castellano'));

  // se suma el CV en inglés: ahora la carta va en el idioma de la oferta
  r = await s.llamar('cvDeBusqueda', { id, archivo: 'CV-EN.pdf', datos: pdf(EN) });
  assert.equal(r.idioma, 'en');
  assert.deepEqual(r.busquedas[0].cvs, { es: 'CV-ES.pdf', en: 'CV-EN.pdf' });
  perfil = JSON.parse(readFileSync(join(datos, 'busquedas', id, 'perfil.json'), 'utf8'));
  assert.deepEqual(perfil.identity.cv_files, { es: 'CV-ES.pdf', en: 'CV-EN.pdf' });
  await s.llamar('escribirCarta', { id, n: o.n });
  assert.ok(prompts.at(-1).includes('en ingles'));

  // si la detección se equivocó, se puede pasar al otro idioma; y quitar uno deja el otro
  r = await s.llamar('cambiarCv', { id, idioma: 'en', accion: 'mover' });
  assert.deepEqual(r.busquedas[0].cvs, { es: 'CV-EN.pdf', en: 'CV-ES.pdf' });
  r = await s.llamar('cambiarCv', { id, idioma: 'es', accion: 'quitar' });
  assert.deepEqual(r.busquedas[0].cvs, { en: 'CV-ES.pdf' });
  await s.llamar('escribirCarta', { id, n: o.n });
  assert.ok(prompts.at(-1).includes('en ingles'));
  writeFileSync(join(datos, 'x'), '');
});
