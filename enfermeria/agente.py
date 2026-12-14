#!/usr/bin/env python3
"""
Agente de busqueda de empleo - ENFERMERIA.

Flujo:
  1. Trae ofertas de Greenhouse, Lever y Ashby (empresas en empresas.json) y de GetOnBoard.
  2. Prefiltro barato por reglas (seniority, modalidad, stack) -> sin gastar tokens.
  3. Las que pasan se puntuan con Claude contra perfil.json.
  4. Guarda todo en SQLite (no repite ofertas ya vistas) y genera reporte.html.

Uso:
  pip install anthropic requests
  export ANTHROPIC_API_KEY=...      # o JSA_PROVEEDOR=gemini|groq|openrouter con su key (ver llm.py)
  python agente.py                 # corrida normal
  python agente.py --sin-llm       # solo busca y prefiltra (gratis, para probar)
  python agente.py --max-llm 20    # tope de ofertas a puntuar por corrida
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

import requests

from llm import crear_cliente, modelo_por_defecto

BASE = Path(__file__).parent
# JSA_DATOS: carpeta de datos del usuario (perfil, CVs, base, cartas, reporte). La usa la app de escritorio.
DATOS = Path(os.environ.get("JSA_DATOS") or BASE)
_PERFIL_PATH = DATOS / "perfil.json"
if not _PERFIL_PATH.exists():
    print("No encontre perfil.json: uso perfil.example.json. Copialo como perfil.json y completalo con tus datos.")
    _PERFIL_PATH = BASE / "perfil.example.json"
PERFIL = json.loads(_PERFIL_PATH.read_text(encoding="utf-8"))
REGLAS_PERFIL = "\n".join(f"- {r}" for r in PERFIL.get("reglas_puntaje", [])) or "- (sin reglas extra)"
EMPRESAS = json.loads((BASE / "empresas.json").read_text(encoding="utf-8"))
CONSULTORAS = json.loads((BASE / "consultoras.json").read_text(encoding="utf-8"))
# La app de escritorio puede cambiar los topes sin tocar consultoras.json
for _k, _env in (("por_consultora", "JSA_TOPE_CONSULTORA"), ("por_empresa_directa", "JSA_TOPE_EMPRESA")):
    if os.environ.get(_env, "").isdigit():
        CONSULTORAS.setdefault("limites", {})[_k] = int(os.environ[_env])
DB = DATOS / "ofertas.db"
AREA = "Enfermería" if "enfermer" in BASE.name.lower() else "Programación"
MODELO = modelo_por_defecto()   # se cambia con JSA_PROVEEDOR / JSA_MODELO (ver llm.py)
UMBRAL_REPORTE = 60
DEBUG_MAIL = False
HEADERS = {"User-Agent": "job-search-agent/0.1 (personal use)"}


# ---------------------------------------------------------------- utilidades
def limpiar_html(texto: str) -> str:
    texto = html.unescape(texto or "")
    texto = re.sub(r"<[^>]+>", " ", texto)
    return re.sub(r"\s+", " ", texto).strip()


def oferta(fuente, empresa, id_, titulo, ubicacion, url, descripcion, remoto=None, extra=None):
    return {
        "id": f"{fuente}:{empresa}:{id_}",
        "fuente": fuente,
        "empresa": empresa,
        "titulo": titulo or "",
        "ubicacion": ubicacion or "",
        "url": url or "",
        "descripcion": limpiar_html(descripcion)[:8000],
        "remoto": remoto,
        "extra": extra or {},
    }


def get_json(url, **kw):
    r = requests.get(url, headers=HEADERS, timeout=20, **kw)
    r.raise_for_status()
    return r.json()


# ---------------------------------------------------------------- fuentes
def de_greenhouse(token):
    data = get_json(f"https://boards-api.greenhouse.io/v1/boards/{token}/jobs", params={"content": "true"})
    for j in data.get("jobs", []):
        yield oferta("greenhouse", token, j.get("id"), j.get("title"),
                     (j.get("location") or {}).get("name"), j.get("absolute_url"), j.get("content"))


def de_lever(token):
    data = get_json(f"https://api.lever.co/v0/postings/{token}", params={"mode": "json"})
    for j in data:
        cat = j.get("categories") or {}
        desc = (j.get("descriptionPlain") or "") + " " + " ".join(
            limpiar_html(l.get("content", "")) for l in j.get("lists", []))
        yield oferta("lever", token, j.get("id"), j.get("text"), cat.get("location"),
                     j.get("hostedUrl"), desc,
                     remoto=(j.get("workplaceType") == "remote") or None,
                     extra={"commitment": cat.get("commitment"), "workplace": j.get("workplaceType")})


def de_ashby(token):
    data = get_json(f"https://api.ashbyhq.com/posting-api/job-board/{token}",
                    params={"includeCompensation": "true"})
    for j in data.get("jobs", []):
        comp = (j.get("compensation") or {}).get("compensationTierSummary")
        yield oferta("ashby", token, j.get("id") or j.get("jobUrl"), j.get("title"), j.get("location"),
                     j.get("jobUrl"), j.get("descriptionPlain") or j.get("descriptionHtml"),
                     remoto=j.get("isRemote"),
                     extra={"workplace": j.get("workplaceType"), "salario": comp})


def de_getonbrd(query):
    data = get_json("https://www.getonbrd.com/api/v0/search/jobs",
                    params={"query": query, "per_page": 50, "expand": '["company"]'})
    for j in data.get("data", []):
        a = j.get("attributes", {})
        comp = (((a.get("company") or {}).get("data") or {}).get("attributes") or {}).get("name", "")
        desc = " ".join(str(a.get(k) or "") for k in ("description", "projects", "functions", "desirable", "benefits"))
        salario = None
        if a.get("min_salary") or a.get("max_salary"):
            salario = f"USD {a.get('min_salary') or '?'} - {a.get('max_salary') or '?'}"
        url = (j.get("links") or {}).get("public_url") or f"https://www.getonbrd.com/jobs/{j.get('id')}"
        yield oferta("getonbrd", comp or "getonbrd", j.get("id"), a.get("title"),
                     a.get("remote_zone") or ", ".join(a.get("countries") or []), url, desc,
                     remoto=a.get("remote"),
                     extra={"modalidad": a.get("remote_modality"), "salario": salario})


def de_wwr(categoria):
    """We Work Remotely: feed RSS publico por categoria."""
    import xml.etree.ElementTree as ET
    r = requests.get(f"https://weworkremotely.com/categories/{categoria}.rss", headers=HEADERS, timeout=20)
    r.raise_for_status()
    for item in ET.fromstring(r.content).iter("item"):
        g = lambda tag: (item.findtext(tag) or "").strip()
        titulo = g("title")
        empresa, _, puesto = titulo.partition(": ")
        if not puesto:
            empresa, puesto = "wwr", titulo
        yield oferta("wwr", empresa, g("guid") or g("link"), puesto, g("region") or "Remote", g("link"),
                     g("description"), remoto=True, extra={"tipo": g("type")})


def de_remoteok(tag):
    """RemoteOK: API publica (el primer elemento es un aviso legal, se saltea)."""
    data = get_json("https://remoteok.com/api", params={"tag": tag})
    for j in data[1:] if isinstance(data, list) else []:
        if not isinstance(j, dict) or not j.get("position"):
            continue
        sal = None
        if j.get("salary_min") or j.get("salary_max"):
            sal = f"USD {j.get('salary_min') or '?'} - {j.get('salary_max') or '?'} /ano"
        yield oferta("remoteok", j.get("company") or "remoteok", j.get("id"), j.get("position"),
                     j.get("location") or "Remote", j.get("url"),
                     (j.get("description") or "") + " " + " ".join(j.get("tags") or []),
                     remoto=True, extra={"salario": sal})


def recolectar():
    """Devuelve la lista de ofertas de todas las fuentes configuradas."""
    fuentes = []
    for t in EMPRESAS.get("greenhouse", []):
        fuentes.append((f"greenhouse/{t}", de_greenhouse, t))
    for t in EMPRESAS.get("lever", []):
        fuentes.append((f"lever/{t}", de_lever, t))
    for t in EMPRESAS.get("ashby", []):
        fuentes.append((f"ashby/{t}", de_ashby, t))
    for q in EMPRESAS.get("getonbrd_queries", []):
        fuentes.append((f"getonbrd/{q}", de_getonbrd, q))
    for c in EMPRESAS.get("weworkremotely_categorias", []):
        fuentes.append((f"weworkremotely/{c}", de_wwr, c))
    for t in EMPRESAS.get("remoteok_tags", []):
        fuentes.append((f"remoteok/{t}", de_remoteok, t))

    cg = EMPRESAS.get("concursos_gcaba", {})
    if cg.get("activo"):
        from concursos import concursos_gcaba
        fuentes.append(("concursos GCBA (hospitales de la Ciudad)", lambda u: concursos_gcaba(u, oferta, DEBUG_MAIL), cg["indice"]))
    if EMPRESAS.get("paginas_extra"):
        from concursos import paginas_extra
        fuentes.append(("paginas monitoreadas", lambda p: paginas_extra(p, oferta, DEBUG_MAIL), EMPRESAS["paginas_extra"]))
    mail_cfg = EMPRESAS.get("alertas_mail", {})
    if mail_cfg.get("activo"):
        from alertas_mail import leer_alertas
        fuentes.append(("alertas de Gmail", lambda d: leer_alertas(oferta, d, DEBUG_MAIL), mail_cfg.get("dias", 3)))

    vistas = {}
    for nombre, fn, arg in fuentes:
        try:
            n = 0
            for o in fn(arg):
                vistas[o["id"]] = o
                n += 1
            print(f"  {nombre}: {n}")
        except Exception as e:  # una fuente caida no frena el resto
            print(f"  {nombre}: ERROR {e}", file=sys.stderr)
    return list(vistas.values())


# ---------------------------------------------------------------- prefiltro (sin LLM)
ROLES_OK = re.compile(
    r"full[\s-]?stack|front[\s-]?end|back[\s-]?end|software (engineer|developer)|web developer|"
    r"react|node|typescript|javascript|django|python developer|nestjs|"
    r"\bqa\b|quality assurance|test automation|automation engineer|sdet|desarrollador|programador|"
    r"analista qa|developer|engineer|ingenier|database|base de datos|\bsql\b|\bdba\b|data analyst|analista de datos", re.I)
ROLES_NO = re.compile(
    r"\b(lead|l[ií]der|principal|staff|head of|director|manager|vp|architect|intern|internship|pasant|"
    r"developer advocate|developer relations|devrel|sales|account executive|account manager|marketing)", re.I)


ENF_RE = re.compile(r"enfermer|nurse|nursing|terapia intensiva|\buti\b|\buci\b|unidad coronaria|"
                    r"cuidados cr[ií]ticos|areas? cerradas?", re.I)
AUXILIAR = re.compile(r"ayudante|auxiliar|asistente geri|cuidador|acompa[nñ]ante", re.I)
LIC_EXCLUYENTE = re.compile(r"licenciad[oa]s?\s+en\s+enfermer[ií]a[^.\n]{0,120}excluyente|"
                            r"licenciatura[^.\n]{0,120}excluyente|excluyente[^.\n]{0,40}licenciatura", re.I)
ACEPTA_PROFESIONAL = re.compile(r"enfermer[oa]s?(?:/as?)?\s+profesional", re.I)
PROVINCIAS_LEJOS = re.compile(
    r"\b(c[oó]rdoba|rosario|santa fe|mendoza|tucum[aá]n|neuqu[eé]n|salta|jujuy|chubut|mar del plata|bah[ií]a blanca|"
    r"r[ií]o negro|misiones|corrientes|entre r[ií]os|san juan|san luis|santa cruz|tierra del fuego|la pampa|"
    r"catamarca|la rioja|santiago del estero|formosa|chaco|bariloche|ushuaia)\b", re.I)


MESES = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7, "agosto": 8,
         "septiembre": 9, "setiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12}


def ultima_fecha(texto):
    """La fecha mas tardia escrita en el texto (dd/mm/aaaa o '16 de diciembre de 2026'), o None."""
    fechas = []
    for d, m, y in re.findall(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", texto):
        try:
            fechas.append(dt.date(int(y), int(m), int(d)))
        except ValueError:
            pass
    for d, mes, y in re.findall(r"\b(\d{1,2})\s+de\s+([a-zA-ZáéíóúÁÉÍÓÚ]+)\s+(?:de|del|al)\s+(\d{4})", texto):
        m = MESES.get(_norm(mes))
        if m:
            try:
                fechas.append(dt.date(int(y), m, int(d)))
            except ValueError:
                pass
    return max(fechas) if fechas else None


TIENE_LIC = bool(PERFIL.get("identity", {}).get("tiene_licenciatura"))


def prefiltro(o):
    """Devuelve (pasa: bool, motivo: str). Reglas baratas, sin gastar tokens."""
    t, d, u = o["titulo"], o["descripcion"], o["ubicacion"] or ""
    es_concurso = o["fuente"] in ("concurso-gcaba", "pagina")
    if not (ENF_RE.search(t) or (es_concurso and ENF_RE.search(d))):
        return False, "no es de enfermeria"
    if AUXILIAR.search(t) and not re.search(r"enfermer[oa]s?\s+profesional|licenciad", t, re.I):
        return False, "puesto de auxiliar/ayudante/cuidador"
    if not TIENE_LIC and LIC_EXCLUYENTE.search(d) and not ACEPTA_PROFESIONAL.search(t + " " + d):
        return False, "exige Licenciatura en Enfermeria (excluyente)"
    if PROVINCIAS_LEJOS.search(u + " " + t):
        return False, f"fuera de AMBA ({u[:40]})"
    if not TIENE_LIC and es_concurso and re.search(r"licenciad", t, re.I) and not re.search(
            r"enfermer[oa](?:/[oa])?s?(?:/as)?\s+(?:profesional|o\s|y/o)", t, re.I):
        return False, "concurso solo para Licenciados en Enfermeria"
    if es_concurso:
        f = ultima_fecha(d)
        if f and f < dt.date.today():
            return False, f"inscripcion cerrada ({f:%d/%m/%Y})"
    if o["fuente"].startswith("mail-"):
        return True, "alerta por mail (descripcion parcial)"
    return True, "concurso publico" if es_concurso else "enfermeria"


# ---------------------------------------------------------------- scoring con Claude
PROMPT_SCORING = """Sos un jefe de enfermeria evaluando si a este enfermero le conviene postularse a esta oferta.
Hoy es {hoy}.

PERFIL DEL CANDIDATO (JSON):
{perfil}

OFERTA:
Institucion: {empresa}
Puesto: {titulo}
Ubicacion: {ubicacion}
Datos extra: {extra}
Descripcion:
{descripcion}

Reglas generales:
- Puntua de 0 a 100 que tan buena oportunidad es PARA ESTE candidato.
- Titulo: comparalo con "identity.titulo" y "target.titulo_requerido_ok". Si la oferta exige un titulo que no tiene
  (por ejemplo Licenciatura excluyente): puntaje maximo 10 y "requiere_licenciatura": true.
- Area: las de "target.roles" y "skills.areas" suman mucho; otras areas suman menos, pero no las descartes.
- Zona: usa "target.zona" (preferida / aceptable / lejos).
- Contrato: usa "target.contrato" (preferido / aceptable).
- Concursos publicos: son muy buenos (estabilidad). Si la fecha de cierre de inscripcion ya paso respecto de hoy: puntaje 0
  y "alertas": ["inscripcion cerrada"]. Si cierra en 3 dias o menos, avisalo en alertas.
- Si la descripcion es parcial (alerta por mail), puntua con lo que hay sin castigar la falta de datos.
- No inventes experiencia.

Reglas propias de este candidato (de su perfil):
{reglas_perfil}

Responde SOLO un JSON valido, sin texto extra:
{{"puntaje": int, "zona": str, "contrato": "dependencia"|"concurso publico"|"monotributo"|"eventual"|"desconocido",
 "turno": str, "area": str, "requiere_licenciatura": bool,
 "fecha_limite": "AAAA-MM-DD"|null, "como_postular": str,
 "motivos": [str, str, str], "faltantes": [str], "alertas": [str],
 "proyecto_a_destacar": str, "idioma_cv": "es",
 "es_intermediario": bool, "cliente_final": str|null}}

"fecha_limite" = ultimo dia de inscripcion o de recepcion de CV si la oferta lo dice.
"como_postular" = como y donde inscribirse (por ej. "presencial en RRHH, Pi y Margal 750, 8 a 10:30 hs" o "por el portal").
"proyecto_a_destacar" = la experiencia o certificacion del perfil que mas conviene resaltar para esta oferta.
"es_intermediario" = true si es una agencia o consultora que busca para un tercero."""


def puntuar(cliente, o):
    perfil_corto = {k: PERFIL[k] for k in ("identity", "target", "skills", "experience", "differentiators") if k in PERFIL}
    msg = cliente.messages.create(
        model=MODELO,
        max_tokens=6000,
        messages=[{"role": "user", "content": PROMPT_SCORING.format(
            hoy=dt.date.today().isoformat(), reglas_perfil=REGLAS_PERFIL, perfil=json.dumps(perfil_corto, ensure_ascii=False),
            empresa=o["empresa"], titulo=o["titulo"], ubicacion=o["ubicacion"],
            extra=json.dumps(o["extra"], ensure_ascii=False), descripcion=o["descripcion"][:6000])}],
    )
    # la respuesta puede traer bloques de razonamiento antes del texto: tomamos solo los de texto
    texto = "".join(getattr(b, "text", "") for b in msg.content if getattr(b, "type", "") == "text")
    m = re.search(r"\{.*\}", texto, re.S)
    if not m:
        raise ValueError(f"respuesta sin JSON (stop_reason={getattr(msg, 'stop_reason', '?')})")
    return json.loads(m.group(0))


# ---------------------------------------------------------------- consultoras / intermediarios
import unicodedata


def _norm(t):
    t = unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9.]+", " ", t).strip()


_NOMBRES = {_norm(n) for k in ("reclutadoras_y_staffing", "staff_augmentation_y_nearshore", "plataformas_de_talento")
            for n in CONSULTORAS.get(k, [])}
_CLAVES = [_norm(p) for p in CONSULTORAS.get("palabras_clave", [])]


def es_intermediario(empresa, analisis=None):
    """True si la empresa es consultora/staffing/plataforma (por lista, por nombre o porque Claude lo detecto)."""
    e = _norm(empresa)
    if any(e == n or e.startswith(n + " ") for n in _NOMBRES):
        return True
    if any(c in e for c in _CLAVES):
        return True
    return bool((analisis or {}).get("es_intermediario"))


# ---------------------------------------------------------------- persistencia
def db():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS ofertas (
        id TEXT PRIMARY KEY, fuente TEXT, empresa TEXT, titulo TEXT, ubicacion TEXT, url TEXT,
        prefiltro TEXT, puntaje INTEGER, analisis TEXT,
        estado TEXT DEFAULT 'nueva', visto_en TEXT,
        descripcion TEXT, extra TEXT, remoto INTEGER)""")
    cols = {r[1] for r in con.execute("PRAGMA table_info(ofertas)")}
    if "fecha_postulacion" not in cols:
        con.execute("ALTER TABLE ofertas ADD COLUMN fecha_postulacion TEXT")
    if "carta" not in cols:
        con.execute("ALTER TABLE ofertas ADD COLUMN carta TEXT")
    con.commit()
    return con


# ---------------------------------------------------------------- postulaciones y aviso de repetidas
from difflib import SequenceMatcher


def _titulo_base(t):
    t = _norm(t)
    t = re.sub(r"\b(remote|remoto|hibrido|hybrid|latam|argentina|sr|ssr|jr|semi|senior|junior|ii|iii)\b", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def postulaciones_previas(con, empresa, titulo, excluir_id=None):
    """Postulaciones anteriores a la misma empresa con un puesto igual o muy parecido (reposteos)."""
    previas = []
    for id_, emp, tit, fecha in con.execute(
            "SELECT id, empresa, titulo, fecha_postulacion FROM ofertas WHERE estado='postulada'"):
        if id_ == excluir_id or _norm(emp) != _norm(empresa):
            continue
        if SequenceMatcher(None, _titulo_base(tit), _titulo_base(titulo)).ratio() >= 0.85:
            previas.append((tit, (fecha or "")[:10]))
    return previas


def postulaciones_a_empresa(con, empresa, dias):
    desde = (dt.datetime.now() - dt.timedelta(days=dias)).isoformat()
    return [r[0] for r in con.execute(
        "SELECT empresa FROM ofertas WHERE estado='postulada' AND fecha_postulacion >= ?", (desde,))
        if _norm(r[0]) == _norm(empresa)]


def marcar_postuladas(con, numeros):
    ahora = dt.datetime.now().isoformat(timespec="seconds")
    for n in numeros:
        f = con.execute("SELECT id, empresa, titulo, estado FROM ofertas WHERE rowid=?", (n,)).fetchone()
        if not f:
            print(f"  #{n}: no existe")
            continue
        if f[3] == "postulada":
            print(f"  #{n}: ya estaba marcada como postulada ({f[1]}: {f[2]})")
            continue
        for tit, fecha in postulaciones_previas(con, f[1], f[2], f[0]):
            print(f"  AVISO #{n}: ya te postulaste a '{tit}' en {f[1]} el {fecha}")
        con.execute("UPDATE ofertas SET estado='postulada', fecha_postulacion=? WHERE rowid=?", (ahora, n))
        print(f"  #{n}: marcada como postulada ({f[1]}: {f[2]})")
    con.commit()


def registrar_externa(con, empresa, titulo):
    """Para postulaciones que hiciste por fuera del agente (LinkedIn, mail, etc.)."""
    ahora = dt.datetime.now().isoformat(timespec="seconds")
    for tit, fecha in postulaciones_previas(con, empresa, titulo):
        print(f"  AVISO: ya te postulaste a '{tit}' en {empresa} el {fecha}")
    con.execute("INSERT INTO ofertas (id, fuente, empresa, titulo, prefiltro, estado, fecha_postulacion, visto_en) "
                "VALUES (?, 'manual', ?, ?, 'manual', 'postulada', ?, ?)",
                (f"manual:{_norm(empresa)}:{ahora}:{os.urandom(3).hex()}", empresa, titulo, ahora, ahora))
    con.commit()
    print(f"  Registrada: {empresa}: {titulo}")


def _fila_oferta(con, n):
    f = con.execute("""SELECT id, fuente, empresa, titulo, ubicacion, url, descripcion, analisis, estado, puntaje
                       FROM ofertas WHERE rowid=?""", (n,)).fetchone()
    if not f:
        return None, None
    o = dict(id=f[0], fuente=f[1], empresa=f[2], titulo=f[3], ubicacion=f[4], url=f[5] or "",
             descripcion=f[6] or "", estado=f[8], puntaje=f[9])
    return o, json.loads(f[7] or "{}")


def marcar_por_texto(con, texto):
    filas = con.execute("""SELECT rowid, empresa, titulo, puntaje FROM ofertas
                           WHERE (empresa || ' ' || titulo) LIKE ? AND (estado IS NULL OR estado != 'postulada')
                           ORDER BY puntaje DESC""", (f"%{texto}%",)).fetchall()
    if not filas:
        print(f"  No encontre ofertas sin postular que digan '{texto}'.")
        return
    for n, emp, tit, pts in filas[:20]:
        print(f"  #{n}  ({pts if pts is not None else '-'})  {emp}: {tit}")
    if len(filas) == 1:
        from postular_mail import confirmar
        if confirmar("  ¿Marcar esta como postulada? (s/n): "):
            marcar_postuladas(con, [filas[0][0]])
    else:
        print("  Hay varias: marca la correcta con  python agente.py --postule NUMERO")


def etapa2(con, numeros, enviar_mail):
    """Genera la carta de cada oferta; si enviar_mail, la manda por mail tras confirmar con 's'."""
    from postular_mail import mails_de_contacto, escribir_carta, armar_mail, enviar, confirmar
    cliente = crear_cliente()
    lim = CONSULTORAS.get("limites", {})
    carpeta = DATOS / "cartas"
    carpeta.mkdir(exist_ok=True)
    for n in numeros:
        o, a = _fila_oferta(con, n)
        print("\n" + "=" * 70)
        if not o:
            print(f"#{n}: no existe")
            continue
        print(f"#{n}  {o['empresa']}: {o['titulo']}  (puntaje {o['puntaje']})")
        if o["estado"] == "postulada":
            print("  Ya figura como postulada: la salteo.")
            continue
        for tit, fch in postulaciones_previas(con, o["empresa"], o["titulo"], o["id"]):
            print(f"  ⚠ AVISO: ya te postulaste a '{tit}' en {o['empresa']} el {fch}")
        inter = es_intermediario(o["empresa"], a)
        tope = lim.get("por_consultora", 2) if inter else lim.get("por_empresa_directa", 3)
        usadas = len(postulaciones_a_empresa(con, o["empresa"], lim.get("ventana_dias", 30)))
        if usadas >= tope:
            print(f"  ⚠ AVISO: ya llegaste al tope de {tope} postulaciones a {o['empresa']} en {lim.get('ventana_dias', 30)} dias.")
        destino = None
        if enviar_mail:
            mails = mails_de_contacto(o["descripcion"])
            if not mails:
                print(f"  Esta oferta no tiene mail de contacto: postulate desde el link\n  {o['url']}")
                print("  (Si queres la carta para pegarla en el formulario: python agente.py --carta", n, ")")
                continue
            destino = mails[0]
            if len(mails) > 1:
                for i, m in enumerate(mails, 1):
                    print(f"   {i}. {m}")
                r = input(f"  ¿A cual lo mando? (1-{len(mails)}, Enter = 1): ").strip()
                if r.isdigit() and 1 <= int(r) <= len(mails):
                    destino = mails[int(r) - 1]
        idioma = a.get("idioma_cv", "en") if a.get("idioma_cv") in ("en", "es") else "en"
        cv = DATOS / PERFIL["identity"]["cv_files"][idioma]
        if enviar_mail and not cv.exists():
            print(f"  Falta el CV: copia {cv.name} en la carpeta del agente.")
            continue
        print("  Escribiendo la carta con Claude...")
        try:
            c = escribir_carta(cliente, MODELO, PERFIL, o, a, inter)
        except Exception as e:
            print(f"  ERROR escribiendo la carta: {e}")
            continue
        archivo = carpeta / f"{n}_{_norm(o['empresa']).replace(' ', '-')[:30]}.txt"
        archivo.write_text(f"Asunto: {c['asunto']}\n\n{c['cuerpo']}\n", encoding="utf-8")
        con.execute("UPDATE ofertas SET carta=? WHERE rowid=?", (json.dumps(c, ensure_ascii=False), n))
        con.commit()
        print("-" * 70)
        if destino:
            print(f"Para:     {destino}")
        print(f"Asunto:   {c['asunto']}")
        if enviar_mail:
            print(f"Adjunto:  {cv.name}")
        print("-" * 70)
        print(c["cuerpo"])
        print("-" * 70)
        print(f"  Carta guardada en {archivo}")
        if not enviar_mail:
            continue
        if confirmar("  ¿Enviar este mail? (s/n): "):
            try:
                enviar(armar_mail(os.environ.get("GMAIL_USER"), destino, c["asunto"], c["cuerpo"], cv))
            except Exception as e:
                print(f"  ERROR enviando: {e}")
                continue
            marcar_postuladas(con, [n])
            print(f"  ✔ Enviado a {destino}")
        else:
            print("  No enviado.")


def ofertas_con_mail(con):
    filas = con.execute("""SELECT rowid, empresa, titulo, puntaje, descripcion FROM ofertas
                           WHERE puntaje >= ? AND (estado IS NULL OR estado != 'postulada')
                           ORDER BY puntaje DESC""", (UMBRAL_REPORTE,)).fetchall()
    from postular_mail import mails_de_contacto
    salida = [(n, e, t, p, mails_de_contacto(d)) for n, e, t, p, d in filas]
    salida = [x for x in salida if x[4]]
    print(f"{len(salida)} ofertas recomendadas aceptan postulacion por mail:")
    for n, e, t, p, m in salida:
        print(f"  #{n}  ({p})  {e}: {t}  -> {', '.join(m)}")
    if salida:
        print("Para enviar:  python agente.py --enviar " + " ".join(str(x[0]) for x in salida[:5]))


def listar_postulaciones(con):
    filas = con.execute("""SELECT rowid, fecha_postulacion, empresa, titulo, url FROM ofertas
                           WHERE estado='postulada' ORDER BY fecha_postulacion DESC""").fetchall()
    print(f"{len(filas)} postulaciones registradas:")
    for n, fecha, emp, tit, url in filas:
        print(f"  #{n}  {(fecha or '')[:10]}  {emp}: {tit}  {url or ''}")


def pendientes(con):
    """Ofertas que pasaron el prefiltro pero todavia no tienen puntaje (incluye corridas anteriores)."""
    filas = con.execute("""SELECT id,fuente,empresa,titulo,ubicacion,url,descripcion,extra,remoto
                           FROM ofertas WHERE prefiltro LIKE 'OK%' AND puntaje IS NULL
                           ORDER BY visto_en DESC""").fetchall()
    return [dict(id=f[0], fuente=f[1], empresa=f[2], titulo=f[3], ubicacion=f[4], url=f[5],
                 descripcion=f[6] or "", extra=json.loads(f[7] or "{}"),
                 remoto=None if f[8] is None else bool(f[8])) for f in filas]


# ---------------------------------------------------------------- reporte
def reporte(con):
    filas = con.execute("""SELECT empresa, titulo, ubicacion, url, puntaje, analisis, estado, visto_en, rowid, id
                           FROM ofertas WHERE puntaje >= ? ORDER BY puntaje DESC, visto_en DESC""",
                        (UMBRAL_REPORTE,)).fetchall()
    lim = CONSULTORAS.get("limites", {})
    desde = (dt.datetime.now() - dt.timedelta(days=lim.get("ventana_dias", 30))).isoformat()
    usados = {}   # postulaciones ya hechas en la ventana, por empresa
    for (emp,) in con.execute("SELECT empresa FROM ofertas WHERE estado='postulada' AND fecha_postulacion >= ?", (desde,)):
        usados[_norm(emp)] = usados.get(_norm(emp), 0) + 1
    principales, extras = [], []
    for f in filas:
        if f[6] == "postulada":
            continue
        a = json.loads(f[5] or "{}")
        inter = es_intermediario(f[0], a)
        tope = lim.get("por_consultora", 2) if inter else lim.get("por_empresa_directa", 3)
        k = _norm(f[0])
        if usados.get(k, 0) < tope:
            usados[k] = usados.get(k, 0) + 1
            principales.append((f, inter))
        else:
            extras.append((f, inter))

    def tarjeta(f, inter):
        emp, tit, ubi, url, pts, an, estado, visto, num, id_ = f
        previas = postulaciones_previas(con, emp, tit, id_)
        aviso = "".join(f'<p class="aviso">⚠ Ya te postulaste a «{html.escape(t)}» en esta empresa el {fch}. '
                        f'Puede ser la misma oferta publicada de nuevo.</p>' for t, fch in previas)
        from postular_mail import mails_de_contacto
        desc = (con.execute("SELECT descripcion FROM ofertas WHERE id=?", (id_,)).fetchone() or [""])[0]
        mails = mails_de_contacto(desc)
        tag_mail = f' <span class="tag mail">📧 acepta mail · --enviar {num}</span>' if mails else ""
        n_emp = len(postulaciones_a_empresa(con, emp, lim.get("ventana_dias", 30)))
        if n_emp and not previas:
            aviso += (f'<p class="aviso suave">Ya te postulaste {n_emp} vez/veces a {html.escape(emp)} '
                      f'en los ultimos {lim.get("ventana_dias", 30)} dias.</p>')
        a = json.loads(an or "{}")
        datos = " · ".join(html.escape(str(a[k])) for k in ("area", "turno", "contrato", "zona") if a.get(k))
        tag_fecha = ""
        try:
            fl = dt.date.fromisoformat(str(a.get("fecha_limite")))
            dias = (fl - dt.date.today()).days
            if dias < 0:
                tag_fecha = f' <span class="tag cerrado">cerró {fl:%d/%m}</span>'
            else:
                txt = "cierra HOY" if dias == 0 else f"cierra en {dias} día{'s' if dias != 1 else ''}"
                tag_fecha = f' <span class="tag {"urgente" if dias <= 2 else "fecha"}">⏰ {txt} ({fl:%d/%m})</span>'
        except (TypeError, ValueError):
            pass
        como = (f'<p class="destacar">Cómo postularse: <b>{html.escape(str(a["como_postular"]))}</b></p>'
                if a.get("como_postular") else "")
        lista = lambda xs: "".join(f"<li>{html.escape(str(x))}</li>" for x in xs or [])
        color = "#1a7f37" if pts >= 80 else "#9a6700"
        etiqueta = ""
        if inter:
            cli = a.get("cliente_final")
            etiqueta = '<span class="tag">Consultora' + (f" · cliente: {html.escape(str(cli))}" if cli else "") + "</span>"
        etiqueta += tag_mail + tag_fecha
        return f"""
<article>
  <header><span class="pts" style="background:{color}">{pts}</span><span class="num">#{num}</span>
    <div><h2><a href="{html.escape(url)}" target="_blank">{html.escape(tit)}</a> {etiqueta}</h2>
    <p class="meta">{html.escape(emp)} · {html.escape(ubi)} · {datos} · {visto[:10]}</p></div>
  </header>
  <div class="cols">
    <div><h3>Por que</h3><ul>{lista(a.get('motivos'))}</ul></div>
    <div><h3>Te falta</h3><ul>{lista(a.get('faltantes'))}</ul></div>
    <div><h3>Alertas</h3><ul>{lista(a.get('alertas'))}</ul></div>
  </div>
  {como}
  <p class="destacar">Para destacar: <b>{html.escape(a.get('proyecto_a_destacar',''))}</b></p>
  {aviso}
</article>"""

    tarjetas = [tarjeta(f, i) for f, i in principales]
    if extras:
        resumen = "".join(
            f'<li><b>{f[4]}</b> · #{f[8]} · {html.escape(f[0])}: <a href="{html.escape(f[3])}" target="_blank">{html.escape(f[1])}</a></li>'
            for f, _ in extras)
        tarjetas.append(f"""<details class="extras"><summary>{len(extras)} ofertas mas de empresas que ya llegaron al tope
(maximo {lim.get('por_consultora', 2)} por consultora y {lim.get('por_empresa_directa', 3)} por empresa directa en {lim.get('ventana_dias', 30)} dias)</summary>
<p>No conviene postularse a todas: en la carta a la consultora podes decir que estas abierto a otras busquedas suyas.</p><ul>{resumen}</ul></details>""")
    pagina = f"""<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<title>{AREA} - {dt.date.today()}</title>
<style>
body{{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#1f2328;background:#f6f8fa}}
article{{background:#fff;border:1px solid #d0d7de;border-radius:10px;padding:1rem 1.2rem;margin:1rem 0}}
header{{display:flex;gap:1rem;align-items:center}} h2{{margin:0;font-size:1.1rem}} a{{color:#0969da}}
.pts{{color:#fff;font-weight:700;border-radius:8px;padding:.5rem .7rem;font-size:1.2rem}}
.meta{{margin:.2rem 0 0;color:#59636e;font-size:.85rem}}
.cols{{display:grid;grid-template-columns:repeat(3,1fr);gap:1rem;font-size:.9rem}}
h3{{font-size:.8rem;text-transform:uppercase;color:#59636e;margin:.8rem 0 .2rem}} ul{{margin:0;padding-left:1.1rem}}
.destacar{{font-size:.9rem;margin:.6rem 0 0}}
.num{{color:#59636e;font-size:.8rem;font-family:monospace}}
.aviso{{background:#fff8c5;border:1px solid #d4a72c;border-radius:6px;padding:.4rem .6rem;font-size:.85rem;margin:.6rem 0 0}}
.tag.urgente{{background:#ffebe9;color:#cf222e;font-weight:700}}
.tag.fecha{{background:#fff8c5;color:#7d4e00}}
.tag.cerrado{{background:#eaeef2;color:#59636e}}
.tag.mail{{background:#dafbe1;color:#116329}}
.aviso.suave{{background:#f6f8fa;border-color:#d0d7de}}
.tag{{font-size:.7rem;background:#ddf4ff;color:#0550ae;border-radius:20px;padding:.1rem .5rem;vertical-align:middle;font-weight:500}}
.extras{{background:#fff;border:1px dashed #d0d7de;border-radius:10px;padding:.8rem 1.2rem;margin:1rem 0;font-size:.9rem}}
</style></head><body>
<h1>{AREA}: ofertas recomendadas</h1>
<p class="meta">Cuando te postules a una, marcala con <code>python agente.py --postule NUMERO</code> (el #numero de cada tarjeta).</p><p>{len(principales)} recomendadas ({len(filas)} con puntaje ≥ {UMBRAL_REPORTE}, limitadas por empresa). Generado {dt.datetime.now():%d/%m/%Y %H:%M}.</p>
{''.join(tarjetas) or '<p>Sin ofertas nuevas sobre el umbral.</p>'}
</body></html>"""
    (DATOS / "reporte.html").write_text(pagina, encoding="utf-8")
    return len(principales)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sin-llm", action="store_true", help="no llama a Claude (solo prefiltro)")
    ap.add_argument("--debug-mail", action="store_true", help="muestra que encontro en cada mail de alerta")
    ap.add_argument("--repuntuar", action="store_true",
                    help="vuelve a aplicar el prefiltro y borra los puntajes guardados para recalcularlos con el criterio nuevo")
    ap.add_argument("--postule", nargs="+", type=int, metavar="NUMERO",
                    help="marca ofertas del reporte como postuladas (usa el #numero de cada tarjeta)")
    ap.add_argument("--registrar", nargs=2, metavar=("EMPRESA", "PUESTO"),
                    help='registra una postulacion hecha por fuera del agente, ej: --registrar "Globant" "React Developer"')
    ap.add_argument("--postulaciones", action="store_true", help="lista tus postulaciones")
    ap.add_argument("--ya-postule", metavar="TEXTO",
                    help='marca como postulada una oferta buscandola por empresa o puesto, ej: --ya-postule "Acme"')
    ap.add_argument("--mail", action="store_true", help="lista las ofertas recomendadas que aceptan postulacion por mail")
    ap.add_argument("--enviar", nargs="+", type=int, metavar="NUMERO",
                    help="escribe la carta y la envia por mail con el CV, pidiendo confirmacion (s/n) en cada una")
    ap.add_argument("--carta", nargs="+", type=int, metavar="NUMERO",
                    help="solo escribe la carta (para pegar en formularios web); queda en la carpeta cartas/")
    ap.add_argument("--max-llm", type=int, default=40, help="tope de ofertas a puntuar por corrida")
    args = ap.parse_args()

    global DEBUG_MAIL
    DEBUG_MAIL = args.debug_mail
    con = db()
    if args.ya_postule:
        marcar_por_texto(con, args.ya_postule)
        reporte(con)
        return
    if args.mail:
        ofertas_con_mail(con)
        return
    if args.enviar or args.carta:
        etapa2(con, args.enviar or args.carta, enviar_mail=bool(args.enviar))
        reporte(con)
        print("\nReporte actualizado.")
        return
    if args.postule or args.registrar or args.postulaciones:
        if args.postule:
            marcar_postuladas(con, args.postule)
        if args.registrar:
            registrar_externa(con, *args.registrar)
        if args.postulaciones:
            listar_postulaciones(con)
        if args.postule or args.registrar:
            reporte(con)
            print("Reporte actualizado.")
        return
    ahora = dt.datetime.now().isoformat(timespec="seconds")

    if args.repuntuar:
        n_ok = n_no = 0
        for f in con.execute("SELECT id,fuente,empresa,titulo,ubicacion,url,descripcion,extra,remoto FROM ofertas").fetchall():
            o = dict(id=f[0], fuente=f[1], empresa=f[2], titulo=f[3], ubicacion=f[4], url=f[5], descripcion=f[6] or "",
                     extra=json.loads(f[7] or "{}"), remoto=None if f[8] is None else bool(f[8]))
            ok, motivo = prefiltro(o)
            n_ok += ok; n_no += not ok
            con.execute("UPDATE ofertas SET prefiltro=?, puntaje=NULL, analisis=NULL WHERE id=?",
                        (("OK: " if ok else "NO: ") + motivo, o["id"]))
        con.commit()
        print(f"Repuntuar: {n_ok} vuelven a pasar el prefiltro, {n_no} descartadas. Puntajes anteriores borrados.")

    print("Buscando ofertas...")
    ofertas = recolectar()
    ya = {r[0] for r in con.execute("SELECT id FROM ofertas")}
    nuevas = [o for o in ofertas if o["id"] not in ya]
    print(f"{len(ofertas)} ofertas, {len(nuevas)} nuevas")

    n_ok = 0
    for o in nuevas:
        ok, motivo = prefiltro(o)
        n_ok += ok
        con.execute("INSERT OR IGNORE INTO ofertas (id,fuente,empresa,titulo,ubicacion,url,prefiltro,visto_en,"
                    "descripcion,extra,remoto) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (o["id"], o["fuente"], o["empresa"], o["titulo"], o["ubicacion"], o["url"],
                     ("OK: " if ok else "NO: ") + motivo, ahora, o["descripcion"],
                     json.dumps(o["extra"], ensure_ascii=False),
                     None if o["remoto"] is None else int(bool(o["remoto"]))))
    con.commit()
    candidatas = pendientes(con)
    print(f"{n_ok} nuevas pasan el prefiltro; {len(candidatas)} pendientes de puntaje en total")

    if args.sin_llm:
        for o in candidatas:
            print(f"  - {o['empresa']}: {o['titulo']} ({o['ubicacion']})")
        return

    cliente = crear_cliente()
    errores = 0
    for i, o in enumerate(candidatas[: args.max_llm], 1):
        try:
            a = puntuar(cliente, o)
            con.execute("UPDATE ofertas SET puntaje=?, analisis=? WHERE id=?",
                        (int(a.get("puntaje", 0)), json.dumps(a, ensure_ascii=False), o["id"]))
            con.commit()
            fl = f"  ⏰ cierra {a['fecha_limite']}" if a.get("fecha_limite") else ""
            print(f"  [{i}] {a.get('puntaje'):>3}  {o['empresa']}: {o['titulo'][:90]}{fl}")
            for tit, fch in postulaciones_previas(con, o["empresa"], o["titulo"], o["id"]):
                print(f"        AVISO: ya te postulaste a '{tit}' en {o['empresa']} el {fch}")
        except Exception as e:
            print(f"  [{i}] ERROR puntuando {o['titulo']}: {e}", file=sys.stderr)
            errores += 1
            if errores >= 3 and errores == i:
                print("Las primeras 3 fallaron: corto para no gastar credito. Pasale el error a Claude.", file=sys.stderr)
                return
    if len(candidatas) > args.max_llm:
        print(f"{len(candidatas) - args.max_llm} ofertas no entraron en esta corrida (tope --max-llm={args.max_llm}); "
              "se puntuan en la proxima.")

    n = reporte(con)
    print(f"Reporte: {DATOS / 'reporte.html'} ({n} ofertas recomendadas)")


if __name__ == "__main__":
    main()
