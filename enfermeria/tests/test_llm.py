import pytest

import llm


class _Resp:
    def __init__(self, status, data=None, text=""):
        self.status_code, self._data, self.text = status, data or {}, text

    def json(self):
        return self._data


def test_proveedor_por_defecto_es_claude(monkeypatch):
    monkeypatch.delenv("JSA_PROVEEDOR", raising=False)
    monkeypatch.delenv("JSA_MODELO", raising=False)
    assert llm.proveedor() == "claude"
    assert llm.modelo_por_defecto() == "claude-haiku-5-5"


def test_proveedor_desconocido(monkeypatch):
    monkeypatch.setenv("JSA_PROVEEDOR", "otro")
    with pytest.raises(ValueError):
        llm.proveedor()


def test_falta_key(monkeypatch):
    monkeypatch.setenv("JSA_PROVEEDOR", "groq")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GROQ_API_KEY"):
        llm.crear_cliente()


@pytest.mark.parametrize("prov,env", [("gemini", "GEMINI_API_KEY"), ("groq", "GROQ_API_KEY"), ("openrouter", "OPENROUTER_API_KEY")])
def test_compatible_devuelve_bloques_de_texto(monkeypatch, prov, env):
    monkeypatch.setenv("JSA_PROVEEDOR", prov)
    monkeypatch.setenv(env, "clave-de-prueba")
    visto = {}

    def falso_post(url, headers, json, timeout):
        visto.update(url=url, auth=headers["Authorization"], modelo=json["model"])
        return _Resp(200, {"choices": [{"message": {"content": '{"puntaje": 80}'}, "finish_reason": "stop"}]})

    monkeypatch.setattr(llm.requests, "post", falso_post)
    msg = llm.crear_cliente().messages.create(model=llm.modelo_por_defecto(), max_tokens=10,
                                              messages=[{"role": "user", "content": "hola"}])
    assert msg.content[0].type == "text" and msg.content[0].text == '{"puntaje": 80}'
    assert visto["url"] == llm.PROVEEDORES[prov]["url"]
    assert visto["auth"] == "Bearer clave-de-prueba"


def test_limite_diario_429(monkeypatch):
    monkeypatch.setenv("JSA_PROVEEDOR", "groq")
    monkeypatch.setenv("GROQ_API_KEY", "x")
    monkeypatch.setattr(llm.requests, "post", lambda *a, **k: _Resp(429, text="rate limit"))
    with pytest.raises(RuntimeError, match="limite"):
        llm.crear_cliente().messages.create(model="m", max_tokens=5, messages=[])
