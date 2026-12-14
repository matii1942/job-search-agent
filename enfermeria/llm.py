"""
Proveedores de IA intercambiables.

El agente usa una sola interfaz (la del SDK de Anthropic): cliente.messages.create(model=..., max_tokens=..., messages=[...])
y lee los bloques de texto de msg.content. Este modulo da esa misma interfaz para:

  claude      -> SDK oficial de Anthropic          (ANTHROPIC_API_KEY)
  gemini      -> Google AI Studio, compatible OpenAI (GEMINI_API_KEY)
  groq        -> Groq, compatible OpenAI            (GROQ_API_KEY)
  openrouter  -> OpenRouter, compatible OpenAI      (OPENROUTER_API_KEY)

Se elige con la variable JSA_PROVEEDOR (por defecto "claude") y, si queres otro modelo, JSA_MODELO.
"""
import os
from types import SimpleNamespace

import requests

PROVEEDORES = {
    "claude": {"env": "ANTHROPIC_API_KEY", "modelo": "claude-haiku-5-5"},
    "gemini": {"env": "GEMINI_API_KEY", "modelo": "gemini-flash-latest",
               "url": "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"},
    "groq": {"env": "GROQ_API_KEY", "modelo": "openai/gpt-oss-120b",
             "url": "https://api.groq.com/openai/v1/chat/completions"},
    "openrouter": {"env": "OPENROUTER_API_KEY", "modelo": "openrouter/free",
                   "url": "https://openrouter.ai/api/v1/chat/completions"},
}


def proveedor():
    p = (os.environ.get("JSA_PROVEEDOR") or "claude").strip().lower()
    if p not in PROVEEDORES:
        raise ValueError(f"proveedor de IA desconocido: {p} (opciones: {', '.join(PROVEEDORES)})")
    return p


def modelo_por_defecto():
    return os.environ.get("JSA_MODELO") or PROVEEDORES[proveedor()]["modelo"]


class _Mensajes:
    def __init__(self, url, clave, extra_headers=None, timeout=120):
        self.url, self.clave, self.extra, self.timeout = url, clave, extra_headers or {}, timeout

    def create(self, model, max_tokens, messages, **_):
        r = requests.post(self.url, timeout=self.timeout,
                          headers={"Authorization": f"Bearer {self.clave}", "Content-Type": "application/json", **self.extra},
                          json={"model": model, "max_tokens": max_tokens, "messages": messages})
        if r.status_code == 429:
            raise RuntimeError("el proveedor de IA dice que llegaste al limite de pedidos por hoy (429); proba mas tarde")
        if r.status_code >= 400:
            raise RuntimeError(f"error del proveedor de IA ({r.status_code}): {r.text[:300]}")
        data = r.json()
        eleccion = (data.get("choices") or [{}])[0]
        texto = (eleccion.get("message") or {}).get("content") or ""
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=texto)],
                               stop_reason=eleccion.get("finish_reason"))


class _ClienteCompatible:
    def __init__(self, url, clave, extra_headers=None):
        self.messages = _Mensajes(url, clave, extra_headers)


def crear_cliente():
    p = proveedor()
    cfg = PROVEEDORES[p]
    clave = os.environ.get(cfg["env"])
    if not clave:
        raise RuntimeError(f"falta la API key de {p}: defini la variable {cfg['env']}")
    if p == "claude":
        import anthropic
        return anthropic.Anthropic(api_key=clave)
    extra = {"HTTP-Referer": "https://github.com/matii1942/job-search-agent", "X-Title": "Job Search Agent"} if p == "openrouter" else None
    return _ClienteCompatible(cfg["url"], clave, extra)


def probar():
    """Hace un pedido minimo para verificar la key. Devuelve el texto o lanza la excepcion."""
    msg = crear_cliente().messages.create(model=modelo_por_defecto(), max_tokens=50,
                                          messages=[{"role": "user", "content": "Responde solo: OK"}])
    return "".join(getattr(b, "text", "") for b in msg.content if getattr(b, "type", "") == "text").strip()
