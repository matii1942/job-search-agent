import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearIA, ErrorIA, PROVEEDORES } from '../motor/ia.js';

const respuesta = (status, data) => ({ status, ok: status < 400, json: async () => data, text: async () => JSON.stringify(data) });

test('falta key o proveedor desconocido', () => {
  assert.throws(() => crearIA({ proveedor: 'groq' }), ErrorIA);
  assert.throws(() => crearIA({ proveedor: 'otro', clave: 'x' }), ErrorIA);
});

test('Claude: toma solo los bloques de texto', async () => {
  let visto;
  const ia = crearIA({ proveedor: 'claude', clave: 'k', fetchFn: async (url, opt) => {
    visto = { url, h: opt.headers, body: JSON.parse(opt.body) };
    return respuesta(200, { content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: '{"puntaje": 5}' }] });
  } });
  assert.equal(await ia.preguntar('hola', 10), '{"puntaje": 5}');
  assert.equal(visto.url, PROVEEDORES.claude.url);
  assert.equal(visto.h['x-api-key'], 'k');
  assert.equal(visto.body.model, 'claude-haiku-5-5');
});

for (const p of ['gemini', 'groq', 'openrouter']) {
  test(`${p}: formato compatible con OpenAI`, async () => {
    let visto;
    const ia = crearIA({ proveedor: p, clave: 'k', fetchFn: async (url, opt) => {
      visto = { url, h: opt.headers };
      return respuesta(200, { choices: [{ message: { content: 'OK' } }] });
    } });
    assert.equal(await ia.preguntar('hola'), 'OK');
    assert.equal(visto.url, PROVEEDORES[p].url);
    assert.equal(visto.h.Authorization, 'Bearer k');
  });
}

test('límite diario (429) da un mensaje claro', async () => {
  const ia = crearIA({ proveedor: 'groq', clave: 'k', fetchFn: async () => respuesta(429, {}) });
  await assert.rejects(ia.preguntar('x'), /límite/);
});
