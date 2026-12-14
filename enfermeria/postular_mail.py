"""
Etapa 2: postulacion por mail.

Para cada oferta elegida:
  1. busca un mail de contacto en la descripcion,
  2. Claude escribe la carta en el idioma que corresponde, solo con datos reales del perfil,
  3. muestra el mail completo en la terminal,
  4. lo envia desde tu Gmail con el CV adjunto SOLO si confirmas con "s",
  5. lo registra como postulada (cuenta para el tope por consultora y el aviso de repetidas).

Usa las mismas variables que la lectura de alertas: GMAIL_USER y GMAIL_APP_PASSWORD.
"""
import json
import os
import re
import smtplib
import ssl
import datetime as dt
from email.message import EmailMessage
from pathlib import Path

MAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
MAIL_NO = re.compile(r"no-?reply|example\.|sentry|wixpress|\.(png|jpe?g|gif|svg|webp)$|@(?:2x|3x)", re.I)


def mails_de_contacto(texto):
    vistos = []
    for m in MAIL_RE.findall(texto or ""):
        m = m.strip(".").lower()
        if not MAIL_NO.search(m) and m not in vistos:
            vistos.append(m)
    return vistos


REGLAS_DEV = ("Describi la experiencia exactamente como figura en el perfil, sin exagerar anos ni cargos. "
              "No inventes nada que no este en el perfil.")

PROMPT_CARTA = """Escribi un mail de postulacion para esta oferta, en {idioma}.

PERFIL DEL CANDIDATO (JSON, es la UNICA fuente de datos sobre el):
{perfil}

OFERTA:
Empresa: {empresa}
Puesto: {titulo}
Descripcion:
{descripcion}

ANALISIS PREVIO (motivos, faltantes, proyecto a destacar):
{analisis}

Reglas:
- 120 a 180 palabras en el cuerpo. Tono profesional y directo, sin frases de relleno ni adulacion.
- Primer parrafo: el puesto y por que encaja, conectado con 1 o 2 requisitos concretos de la oferta.
- Segundo parrafo: lo que conviene destacar (ver analisis) con 1 o 2 datos concretos y reales del perfil.
- {reglas_experiencia}
- No menciones los requisitos que le faltan.
- {extra_consultora}
- Cierre: disponibilidad para una entrevista, y que adjunta el CV.
- Firma: nombre completo, telefono, LinkedIn, GitHub y portfolio del perfil.
- Sin placeholders del tipo [Nombre] ni corchetes.

Responde SOLO un JSON valido: {{"asunto": str, "cuerpo": str}}"""


def escribir_carta(cliente, modelo, perfil, oferta, analisis, es_consultora):
    idioma = "ingles" if analisis.get("idioma_cv", "en") == "en" else "castellano profesional y neutro"
    extra = ("Es una consultora: agrega una linea diciendo que esta abierto a otras busquedas suyas que encajen con su perfil."
             if es_consultora else "No hace falta mencionar otras busquedas.")
    perfil_corto = {k: perfil[k] for k in ("identity", "skills", "evidence", "experience", "education", "differentiators") if k in perfil}
    msg = cliente.messages.create(
        model=modelo, max_tokens=6000,
        messages=[{"role": "user", "content": PROMPT_CARTA.format(
            idioma=idioma, perfil=json.dumps(perfil_corto, ensure_ascii=False),
            empresa=oferta["empresa"], titulo=oferta["titulo"], descripcion=oferta["descripcion"][:6000],
            analisis=json.dumps(analisis, ensure_ascii=False), extra_consultora=extra,
            reglas_experiencia=perfil.get("carta_reglas", REGLAS_DEV))}])
    texto = "".join(getattr(b, "text", "") for b in msg.content if getattr(b, "type", "") == "text")
    m = re.search(r"\{.*\}", texto, re.S)
    if not m:
        raise ValueError(f"respuesta sin JSON (stop_reason={getattr(msg, 'stop_reason', '?')})")
    return json.loads(m.group(0))


def armar_mail(remitente, destino, asunto, cuerpo, cv_path):
    em = EmailMessage()
    em["From"] = remitente
    em["To"] = destino
    em["Subject"] = asunto
    em.set_content(cuerpo)
    em.add_attachment(Path(cv_path).read_bytes(), maintype="application", subtype="pdf",
                      filename=Path(cv_path).name)
    return em


def enviar(em):
    usuario = os.environ.get("GMAIL_USER")
    clave = (os.environ.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
    if not usuario or not clave:
        raise RuntimeError("faltan GMAIL_USER y/o GMAIL_APP_PASSWORD")
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context()) as s:
        s.login(usuario, clave)
        s.send_message(em)


def confirmar(pregunta):
    return input(pregunta).strip().lower() in ("s", "si", "sí", "y", "yes")
