// Proveedores de IA intercambiables. Todos devuelven solo el texto de la respuesta.
export const PROVEEDORES = {
  claude: { nombre: 'Claude', modelo: 'claude-haiku-5-5', url: 'https://api.anthropic.com/v1/messages' },
  gemini: { nombre: 'Gemini', modelo: 'gemini-flash-latest',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' },
  groq: { nombre: 'Groq', modelo: 'openai/gpt-oss-120b', url: 'https://api.groq.com/openai/v1/chat/completions' },
  openrouter: { nombre: 'OpenRouter', modelo: 'openrouter/free', url: 'https://openrouter.ai/api/v1/chat/completions' },
};

export class ErrorIA extends Error {}

// crearIA({proveedor, clave, modelo}) -> { preguntar(prompt, maxTokens) => Promise<string>, proveedor, modelo }
export function crearIA({ proveedor = 'claude', clave, modelo, fetchFn = fetch, timeout = 120000 } = {}) {
  const cfg = PROVEEDORES[proveedor];
  if (!cfg) throw new ErrorIA(`proveedor de IA desconocido: ${proveedor}`);
  if (!clave) throw new ErrorIA(`falta la API key de ${cfg.nombre}`);
  const mod = modelo || cfg.modelo;

  async function pedir(body, headers) {
    const r = await fetchFn(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    if (r.status === 429) throw new ErrorIA(`${cfg.nombre} dice que llegaste al límite de pedidos por ahora (429); probá más tarde`);
    if (r.status === 401 || r.status === 403) throw new ErrorIA(`${cfg.nombre} rechazó la API key (${r.status})`);
    if (!r.ok) throw new ErrorIA(`error de ${cfg.nombre} (${r.status}): ${(await r.text()).slice(0, 300)}`);
    return r.json();
  }

  async function preguntar(prompt, maxTokens = 6000) {
    const messages = [{ role: 'user', content: prompt }];
    if (proveedor === 'claude') {
      const d = await pedir({ model: mod, max_tokens: maxTokens, messages },
        { 'x-api-key': clave, 'anthropic-version': '2023-06-01' });
      // puede traer bloques de razonamiento: tomamos solo los de texto
      return (d.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    }
    const extra = proveedor === 'openrouter'
      ? { 'HTTP-Referer': 'https://github.com/matii1942/job-search-agent', 'X-Title': 'Job Search Agent' } : {};
    const d = await pedir({ model: mod, max_tokens: maxTokens, messages }, { Authorization: `Bearer ${clave}`, ...extra });
    return d.choices?.[0]?.message?.content || '';
  }

  return { preguntar, proveedor, modelo: mod };
}
