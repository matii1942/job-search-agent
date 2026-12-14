"""
Lee las alertas de empleo que llegan por mail a una casilla de Gmail
(LinkedIn, ZonaJobs, Bumeran, Computrabajo, Indeed, Torre) y las convierte en ofertas para el agente.

No entra a LinkedIn ni a ningun sitio: solo lee tus mails.
Credenciales por variables de entorno (nunca en el codigo):
  GMAIL_USER          tu direccion de Gmail
  GMAIL_APP_PASSWORD  contrasena de aplicacion de 16 letras
"""
import email
import imaplib
import os
import re
from datetime import date, timedelta
from email.header import decode_header, make_header
from html.parser import HTMLParser

# remitente -> (nombre de fuente, patron del link a la oferta, como armar el id/url canonica)
PORTALES = {
    "linkedin": ("linkedin", re.compile(r"linkedin\.com/(?:comm/)?jobs/view/(\d+)"),
                 lambda m: (m.group(1), f"https://www.linkedin.com/jobs/view/{m.group(1)}")),
    "zonajobs": ("zonajobs", re.compile(r"(zonajobs\.com\.ar/empleos/[\w\-]+?-(\d+)\.html)"),
                 lambda m: (m.group(2), "https://www." + m.group(1))),
    "bumeran": ("bumeran", re.compile(r"(bumeran\.com\.ar/empleos/[\w\-]+?-(\d+)\.html)"),
                lambda m: (m.group(2), "https://www." + m.group(1))),
    "indeed": ("indeed", re.compile(r"indeed\.com/[^\s\"'<>]*?[?&](?:jk|vjk)=([0-9a-f]{16})", re.I),
               lambda m: (m.group(1), f"https://ar.indeed.com/viewjob?jk={m.group(1)}")),
    "torre": ("torre", re.compile(r"torre\.(?:ai|co)/(?:[a-z]{2}/)?post/([A-Za-z0-9]{6,12})(?:-[\w-]*)?", re.I),
              lambda m: (m.group(1), f"https://torre.ai/post/{m.group(1)}")),
    "computrabajo": ("computrabajo", re.compile(r"(computrabajo\.com[^\s\"'<>?#]*?oferta-de-trabajo-de-[\w\-]+?-([0-9A-F]{20,}))", re.I),
                     lambda m: (m.group(2), "https://" + m.group(1).split("//")[-1])),
}


class _Texto(HTMLParser):
    """Convierte el HTML del mail a texto y recuerda donde aparece cada link."""
    def __init__(self):
        super().__init__()
        self.partes, self.links, self._href, self._ini = [], [], None, 0
        self._skip = 0

    def _largo(self):
        return sum(len(p) for p in self.partes)

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "script", "head"):
            self._skip += 1
        if tag in ("br", "p", "div", "tr", "td", "li", "table", "h1", "h2", "h3"):
            self.partes.append("\n")
        if tag == "a":
            self._href, self._ini = dict(attrs).get("href", ""), self._largo()

    def handle_endtag(self, tag):
        if tag in ("style", "script", "head"):
            self._skip = max(0, self._skip - 1)
        if tag == "a" and self._href is not None:
            texto = "".join(self.partes)[self._ini:].strip()
            self.links.append((self._href, texto, self._ini))
            self._href = None

    def handle_data(self, data):
        if not self._skip:
            self.partes.append(data)

    def texto(self):
        return "".join(self.partes)


def _cuerpo_html(msg):
    for parte in msg.walk():
        if parte.get_content_type() == "text/html":
            return parte.get_payload(decode=True).decode(parte.get_content_charset() or "utf-8", "replace")
    for parte in msg.walk():
        if parte.get_content_type() == "text/plain":
            txt = parte.get_payload(decode=True).decode(parte.get_content_charset() or "utf-8", "replace")
            # convierte URLs sueltas en links para reutilizar el mismo parser
            return re.sub(r"(https?://\S+)", r'<a href="\1">\1</a>', txt.replace("\n", "<br>"))
    return ""


def ofertas_de_mail(msg, crear_oferta, debug=False):
    remitente = str(make_header(decode_header(msg.get("From", "")))).lower()
    asunto = str(make_header(decode_header(msg.get("Subject", ""))))
    clave = next((k for k in PORTALES if k in remitente), None)
    if not clave:
        return []
    fuente, patron, canon = PORTALES[clave]
    p = _Texto()
    p.feed(_cuerpo_html(msg))
    texto = p.texto()
    vistas, salida = set(), []
    for href, ancla, pos in p.links:
        m = patron.search(href) or patron.search(ancla)
        if not m:
            continue
        id_, url = canon(m)
        if id_ in vistas:
            continue
        vistas.add(id_)
        contexto = re.sub(r"[ \t]+", " ", texto[pos:pos + 400])
        lineas = [l.strip() for l in contexto.split("\n") if l.strip()]
        titulo = ancla if 4 < len(ancla) < 140 else (lineas[0] if lineas else asunto)
        resto = [l for l in lineas if l != titulo]
        empresa = resto[0] if resto else ""
        ubicacion = resto[1] if len(resto) > 1 else ""
        salida.append(crear_oferta(
            f"mail-{fuente}", empresa[:80] or fuente, id_, titulo, ubicacion, url,
            f"[Descripcion parcial tomada del mail de alerta: {asunto}] " + " | ".join(lineas[:8]),
            remoto=True if re.search(r"remot", contexto, re.I) else None,
            extra={"origen": "alerta por mail", "descripcion_parcial": True}))
    if debug:
        print(f"    [{fuente}] '{asunto[:60]}': {len(p.links)} links, {len(salida)} ofertas")
    return salida


def leer_alertas(crear_oferta, dias=3, debug=False):
    usuario = os.environ.get("GMAIL_USER")
    clave = os.environ.get("GMAIL_APP_PASSWORD")
    if not usuario or not clave:
        raise RuntimeError("faltan GMAIL_USER y/o GMAIL_APP_PASSWORD")
    desde = (date.today() - timedelta(days=dias)).strftime("%d-%b-%Y")
    imap = imaplib.IMAP4_SSL("imap.gmail.com")
    try:
        imap.login(usuario, clave.replace(" ", ""))
        imap.select("INBOX", readonly=True)   # solo lectura: no marca nada como leido
        ofertas = []
        for remitente in PORTALES:
            _, data = imap.search(None, "SINCE", desde, "FROM", remitente)
            ids = data[0].split()
            if debug:
                print(f"  mails de {remitente}: {len(ids)}")
            for i in ids:
                _, partes = imap.fetch(i, "(RFC822)")
                msg = email.message_from_bytes(partes[0][1])
                ofertas += ofertas_de_mail(msg, crear_oferta, debug)
        return ofertas
    finally:
        try:
            imap.logout()
        except Exception:
            pass
